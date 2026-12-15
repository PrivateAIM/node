/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { Message } from '@privateaim/messenger-kit';
import { NoSubscriberError } from '../delivery/index.ts';
import { InboundProcessingError } from './errors.ts';
import type { InboundBatchOptions, InboundDeliveryDeps } from './types.ts';

/** With the backoff below, the last attempt runs about 8.5 minutes after the first. */
const DEFAULT_MAX_ATTEMPTS = 10;

const RETRY_BASE_MS = 1_000;

const RETRY_MAX_MS = 5 * 60_000;

/** A container may subscribe at any moment, so a message waiting for one is retried more often. */
const SUBSCRIBER_RETRY_MAX_MS = 30_000;

/** Longer than any retry delay: an entry this long overdue left the mailbox (expired). */
const HELD_STALE_MS = 60 * 60_000;

type HeldMessage = {
    /** failed delivery attempts, counted toward `maxAttempts` */
    attempts: number,
    /** retries while no container was subscribed, never counted toward `maxAttempts` */
    waits: number,
    retryAt: number
};

function backoff(count: number, max: number): number {
    return Math.min(RETRY_BASE_MS * 2 ** (count - 1), max);
}

/**
 * The inbound side of the messenger, one pulled batch at a time: resolve each message's
 * **sender** node key, decrypt it (S1), and fan it out to the analysis's local webhooks (S6).
 * When to pull is decided outside core (the `inbound-delivery` component).
 *
 * Delivery is delete-on-ack at-least-once: only successfully delivered messages are acked,
 * so a transient failure is retried later. A per-message failure is isolated: it never fails
 * the batch. The receiving SDK dedupes by its own
 * `meta.id`, so an occasional duplicate is harmless.
 */
export class InboundBatchProcessor {
    protected deps: InboundDeliveryDeps;

    protected maxAttempts: number;

    /** messages left unacked in the Hub, keyed by message id */
    protected readonly held = new Map<string, HeldMessage>();

    protected readonly now: () => number;

    /** messages dead-lettered (acked to drop) — exposed for metrics/observability */
    protected dropped = 0;

    private readonly decoder = new TextDecoder();

    constructor(deps: InboundDeliveryDeps, options: InboundBatchOptions = {}) {
        this.deps = deps;
        this.maxAttempts = Math.max(1, options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS);
        this.now = options.now ?? Date.now;
    }

    /** Count of messages dead-lettered (dropped via ack) so far — for metrics/tests. */
    get droppedCount(): number {
        return this.dropped;
    }

    /**
     * Decrypt and locally deliver a batch, returning the ids of the messages that were acked.
     * The ack covers both successfully delivered messages and **dead-lettered** ones —
     * permanent failures (no `analysisId`, unknown sender, decrypt/parse error) are dropped
     * on the first attempt, and transient failures (resolution/webhook outage) are retried
     * with a growing delay up to `maxAttempts` before being dropped. A message whose analysis
     * has no subscriber is never dropped here: it waits until a container subscribes or the
     * Hub expires it. Both stay unacked, so the Hub answers them on every pull; one whose
     * retry is not due yet is skipped. Dropped messages are logged at `error` and
     * counted ({@link droppedCount}); the batch is never aborted by one bad message.
     */
    async processBatch(messages: Message[]): Promise<string[]> {
        const ackIds: string[] = [];

        this.forgetStale();

        for (const message of messages) {
            if ((this.held.get(message.id)?.retryAt ?? 0) > this.now()) {
                continue;
            }

            try {
                await this.deliverMessage(message);
                this.held.delete(message.id);
                ackIds.push(message.id);
            } catch (error) {
                if (error instanceof NoSubscriberError) {
                    this.waitForSubscriber(message, error);
                } else if (this.shouldDeadLetter(message, error)) {
                    ackIds.push(message.id);
                }
            }
        }

        if (ackIds.length > 0) {
            // A failed ack rejects, so the loop backs off: the Hub answers these messages again
            // on the next pull and they are delivered a second time.
            await this.deps.hub.ack({ ids: ackIds });
        }

        return ackIds;
    }

    /** Milliseconds until the first of these messages is due for a retry; 0 when one is due now. */
    getRetryDelay(messages: Message[]): number {
        const retryAt = messages.map((message) => this.held.get(message.id)?.retryAt ?? 0);

        return Math.max(0, Math.min(...retryAt) - this.now());
    }

    protected forgetStale(): void {
        const limit = this.now() - HELD_STALE_MS;

        for (const [id, entry] of this.held) {
            if (entry.retryAt < limit) {
                this.held.delete(id);
            }
        }
    }

    protected waitForSubscriber(message: Message, error: NoSubscriberError): void {
        const entry = this.held.get(message.id);
        const waits = (entry?.waits ?? 0) + 1;

        if (waits === 1) {
            this.deps.logger?.info(`Holding inbound message ${message.id}: ${error.message}`);
        }

        this.held.set(message.id, {
            attempts: entry?.attempts ?? 0,
            waits,
            retryAt: this.now() + backoff(waits, SUBSCRIBER_RETRY_MAX_MS),
        });
    }

    /**
     * Record a failed attempt and decide whether to dead-letter (ack-to-drop) the message.
     * Returns `true` when the message should be acked away — a permanent failure, or a
     * transient one that has exhausted `maxAttempts`. A transient failure with attempts
     * remaining returns `false` (left unacked for redelivery).
     */
    protected shouldDeadLetter(message: Message, error: unknown): boolean {
        const permanent = error instanceof InboundProcessingError && error.permanent;
        const reason = Error.isError(error) ? error.message : String(error);

        if (permanent) {
            this.held.delete(message.id);
            this.dropped += 1;
            this.deps.logger?.error(`Dropping inbound message ${message.id} (permanent): ${reason}`);

            return true;
        }

        const entry = this.held.get(message.id);
        const attempts = (entry?.attempts ?? 0) + 1;

        if (attempts >= this.maxAttempts) {
            this.held.delete(message.id);
            this.dropped += 1;
            this.deps.logger?.error(`Dropping inbound message ${message.id} after ${attempts} attempts (transient): ${reason}`);

            return true;
        }

        this.held.set(message.id, {
            attempts,
            waits: entry?.waits ?? 0,
            retryAt: this.now() + backoff(attempts, RETRY_MAX_MS),
        });
        this.deps.logger?.warn(`Inbound message ${message.id} attempt ${attempts}/${this.maxAttempts} failed (transient): ${reason}`);

        return false;
    }

    /**
     * Decrypt one inbound message and deliver it to the analysis's webhooks. Throws an
     * {@link InboundProcessingError} tagged `permanent` for failures that cannot succeed on
     * retry (bad envelope, unknown sender, decrypt/parse error) and `transient` for outages
     * (participant resolution, webhook delivery) that warrant a retry.
     */
    protected async deliverMessage(message: Message): Promise<void> {
        const analysisId = message.metadata?.analysisId;

        if (!analysisId) {
            throw new InboundProcessingError('message carries no analysisId metadata', { permanent: true });
        }

        if (typeof message.data !== 'string') {
            throw new InboundProcessingError('message carries no ciphertext payload', { permanent: true });
        }

        // before any remote call: a stopped analysis may leave many messages waiting
        if ((await this.deps.delivery.list(analysisId)).length === 0) {
            throw new NoSubscriberError(analysisId);
        }

        const senderPublicKey = await this.resolveSenderPublicKey(analysisId, message.senderId);

        // `analysisId` is bound into the key derivation (HKDF info, matching the seal path),
        // so a `metadata.analysisId` relabelled in transit by the untrusted Hub fails to
        // decrypt here rather than being mis-routed to another analysis's webhooks.
        let payload: unknown;

        try {
            const plaintext = await this.deps.crypto.open(message.data, senderPublicKey, analysisId);

            payload = JSON.parse(this.decoder.decode(plaintext));
        } catch (error) {
            throw new InboundProcessingError('failed to decrypt or parse message payload', { permanent: true, cause: error });
        }

        try {
            await this.deps.delivery.deliver(analysisId, payload);
        } catch (error) {
            if (error instanceof NoSubscriberError) {
                throw error;
            }

            throw new InboundProcessingError('failed to deliver message to the analysis webhooks', { permanent: false, cause: error });
        }
    }

    /** Map a sender client id to its node public key via the analysis participant set. */
    protected async resolveSenderPublicKey(analysisId: string, senderId: string): Promise<string> {
        let participants;

        try {
            participants = await this.deps.resolver.resolve(analysisId);
        } catch (error) {
            // a resolver/server-core outage is transient — retry rather than drop
            throw new InboundProcessingError('failed to resolve analysis participants', { permanent: false, cause: error });
        }

        const sender = participants.find((participant) => participant.clientId === senderId);

        if (!sender) {
            throw new InboundProcessingError(`sender '${senderId}' is not a participant of analysis '${analysisId}'`, { permanent: true });
        }

        return sender.publicKey;
    }
}
