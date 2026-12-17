/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { AnalysisNodeApprovalStatus } from '@privateaim/core-kit';
import type { Message } from '@privateaim/messenger-kit';
import type { AnalysisParticipant } from '../analysis/index.ts';
import { NoSubscriberError, WebhookDeliveryError } from '../delivery/index.ts';
import { InboundFailureOutcome } from './constants.ts';
import { InboundProcessingError } from './errors.ts';
import type {
    InboundBatchOptions,
    InboundBatchState,
    InboundDeliveryDeps,
} from './types.ts';

/** With the backoff below, the last attempt runs about 8.5 minutes after the first. */
const DEFAULT_MAX_ATTEMPTS = 10;

const RETRY_BASE_MS = 1_000;

const RETRY_MAX_MS = 5 * 60_000;

/** A container may subscribe, or server-core return, at any moment, so waiting is checked more often. */
const WAIT_MAX_MS = 30_000;

/** The Hub's message lifetime: an entry this long overdue left the mailbox, even if the Hub was unreachable. */
const HELD_STALE_MS = 24 * 60 * 60_000;

type HeldMessage = {
    /** failed webhook deliveries, counted toward `maxAttempts` */
    attempts: number,
    /** retries for any other reason, never counted toward `maxAttempts` */
    waits: number,
    /** delivered or dropped, only its ack failed: ack it again, never deliver it again */
    done: boolean,
    retryAt: number
};

function backoff(count: number, max: number): number {
    return Math.min(RETRY_BASE_MS * 2 ** (count - 1), max);
}

function reasonOf(error: unknown): string {
    return Error.isError(error) ? error.message : String(error);
}

/**
 * The inbound side of the messenger, one pulled batch at a time: resolve each message's
 * **sender** node key, decrypt it (S1), and fan it out to the analysis's local webhooks (S6).
 * When to pull is decided outside core (the `inbound-delivery` component).
 *
 * Analyses are processed concurrently, so a webhook that hangs holds up its own analysis only.
 * The messages of one analysis are tried in order, one at a time. One that is retried does not
 * hold back later ones: a message its container always refuses would block the analysis.
 *
 * Delivery is delete-on-ack at-least-once. A message that is not acked stays in the Hub, which
 * answers it on every pull; this class remembers when to try it again. The receiving SDK
 * dedupes by its own `meta.id`, so an occasional duplicate is harmless.
 */
export class InboundBatchProcessor {
    protected deps: InboundDeliveryDeps;

    protected maxAttempts: number;

    /** messages left unacked in the Hub, keyed by message id */
    protected readonly held = new Map<string, HeldMessage>();

    /** analyses a batch is working on; a later batch leaves their messages alone */
    protected readonly busy = new Set<string>();

    /**
     * analyses with messages left alone because they were busy. Their later messages are left
     * alone too until the mailbox is read from the start again, which keeps them in order.
     */
    protected readonly behind = new Set<string>();

    /** when the mailbox was last read from the start */
    protected readSince = 0;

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
     * Decrypt and locally deliver a batch, returning the ids of the messages that were acked:
     * delivered ones and dropped ones (see `InboundFailureOutcome`). Dropped messages are
     * logged at `error` and counted ({@link droppedCount}). Never rejects.
     *
     * May be called while an earlier call is still running. Once `signal` aborts, no further
     * message is started.
     */
    async processBatch(messages: Message[], signal?: AbortSignal): Promise<string[]> {
        this.forgetStale();

        const groups = Map.groupBy(messages, (message) => message.metadata?.analysisId ?? '');

        for (const analysisId of groups.keys()) {
            if (this.busy.has(analysisId)) {
                this.behind.add(analysisId);
            }
        }

        const acked = await Promise.all([...groups]
            .filter(([analysisId]) => !this.behind.has(analysisId))
            .map(([analysisId, group]) => this.processAnalysis(analysisId, group, signal)));

        return acked.flat();
    }

    /** Announce that the next batch starts at the oldest message of the mailbox. */
    startReading(): void {
        this.readSince = this.now();
        this.behind.clear();
    }

    /** Whether messages handed over so far are still worked on or left unacked. */
    get hasUnfinished(): boolean {
        return this.held.size > 0 || this.busy.size > 0 || this.behind.size > 0;
    }

    /**
     * Milliseconds until a message left behind should be read again, `Infinity` without one.
     * A retry already due at the last {@link startReading} does not count: its message was
     * tried since then, or it left the mailbox.
     */
    getRereadDelay(): number {
        const now = this.now();
        let dueAt = Infinity;

        if (this.busy.size > 0) {
            // it may fail, or finish and leave later messages to read
            dueAt = now + RETRY_BASE_MS;
        }

        const isBehindFree = [...this.behind].some((analysisId) => !this.busy.has(analysisId));

        if (isBehindFree) {
            dueAt = now;
        }

        for (const { retryAt } of this.held.values()) {
            if (retryAt > this.readSince) {
                dueAt = Math.min(dueAt, retryAt);
            }
        }

        return Math.max(0, dueAt - now);
    }

    /** Milliseconds until the first of these messages can be worked on; 0 when one can now. */
    getRetryDelay(messages: Message[]): number {
        const now = this.now();
        const delays = messages.map((message) => {
            const analysisId = message.metadata?.analysisId ?? '';

            return this.busy.has(analysisId) || this.behind.has(analysisId) ?
                RETRY_BASE_MS :
                (this.held.get(message.id)?.retryAt ?? now) - now;
        });

        return Math.max(0, Math.min(...delays));
    }

    protected async processAnalysis(analysisId: string, messages: Message[], signal?: AbortSignal): Promise<string[]> {
        const finished: string[] = [];
        const state: InboundBatchState = { startedAt: performance.now() };

        this.busy.add(analysisId);

        try {
            for (const message of messages) {
                const entry = this.held.get(message.id);

                if (signal?.aborted) {
                    break;
                }

                if (entry && entry.retryAt > this.now()) {
                    continue;
                }

                const outcome = entry?.done ? undefined : await this.attempt(message, state);

                if (!outcome) {
                    finished.push(message.id);
                } else if (outcome !== InboundFailureOutcome.HOLD) {
                    // the next message would most likely fail the same way, after the same timeout
                    this.postpone(messages.slice(messages.indexOf(message) + 1));

                    break;
                }
            }

            return await this.ack(finished);
        } finally {
            this.busy.delete(analysisId);
        }
    }

    /**
     * Try one message. Answers `undefined` when it is finished (delivered or dropped), else why
     * it is tried again.
     */
    protected async attempt(message: Message, state: InboundBatchState): Promise<`${InboundFailureOutcome}` | undefined> {
        try {
            await this.deliverMessage(message, state);

            return undefined;
        } catch (error) {
            let outcome: `${InboundFailureOutcome}` = InboundFailureOutcome.WAIT;

            if (error instanceof NoSubscriberError) {
                outcome = InboundFailureOutcome.HOLD;
            } else if (error instanceof InboundProcessingError) {
                outcome = error.outcome;
            }

            if (outcome === InboundFailureOutcome.DROP) {
                this.drop(message, error);

                return undefined;
            }

            const attempts = (this.held.get(message.id)?.attempts ?? 0) + 1;

            if (outcome === InboundFailureOutcome.RETRY && attempts >= this.maxAttempts) {
                this.drop(message, error, attempts);

                return undefined;
            }

            this.hold(message, error, outcome);

            return outcome;
        }
    }

    protected drop(message: Message, error: unknown, attempts = 1): void {
        this.dropped += 1;
        this.deps.logger?.error(`Dropping inbound message ${message.id} after ${attempts} attempt(s): ${reasonOf(error)}`);
    }

    protected hold(message: Message, error: unknown, outcome: `${InboundFailureOutcome}`): void {
        const isRetry = outcome === InboundFailureOutcome.RETRY;
        const entry = this.held.get(message.id);
        const attempts = (entry?.attempts ?? 0) + (isRetry ? 1 : 0);
        const waits = (entry?.waits ?? 0) + (isRetry ? 0 : 1);

        if (isRetry) {
            this.deps.logger?.warn(`Inbound message ${message.id} attempt ${attempts}/${this.maxAttempts} failed: ${reasonOf(error)}`);
        } else if (waits === 1) {
            this.deps.logger?.warn(`Holding inbound message ${message.id}: ${reasonOf(error)}`);
        }

        this.held.set(message.id, {
            attempts,
            waits,
            done: false,
            retryAt: this.now() + (isRetry ? backoff(attempts, RETRY_MAX_MS) : backoff(waits, WAIT_MAX_MS)),
        });
    }

    /** Leave messages that were not tried for the next pass, without counting anything. */
    protected postpone(messages: Message[]): void {
        const retryAt = this.now() + RETRY_BASE_MS;

        for (const message of messages) {
            const entry = this.held.get(message.id);

            this.held.set(message.id, {
                attempts: entry?.attempts ?? 0,
                waits: entry?.waits ?? 0,
                done: entry?.done ?? false,
                retryAt: Math.max(entry?.retryAt ?? 0, retryAt),
            });
        }
    }

    /** Ack finished messages. When that fails they are remembered, so only the ack is repeated. */
    protected async ack(ids: string[]): Promise<string[]> {
        if (ids.length === 0) {
            return [];
        }

        try {
            await this.deps.hub.ack({ ids });
        } catch (error) {
            this.deps.logger?.error(`Failed to ack inbound messages ${ids.join(', ')}: ${reasonOf(error)}`);

            for (const id of ids) {
                const waits = (this.held.get(id)?.waits ?? 0) + 1;

                this.held.set(id, {
                    attempts: 0,
                    waits,
                    done: true,
                    retryAt: this.now() + backoff(waits, WAIT_MAX_MS),
                });
            }

            return [];
        }

        for (const id of ids) {
            this.held.delete(id);
        }

        return ids;
    }

    protected forgetStale(): void {
        const limit = this.now() - HELD_STALE_MS;

        for (const [id, entry] of this.held) {
            if (entry.retryAt < limit) {
                this.held.delete(id);
            }
        }
    }

    /**
     * Decrypt one inbound message and deliver it to the analysis's webhooks. Rejects with a
     * `NoSubscriberError` or an {@link InboundProcessingError} naming the outcome.
     */
    protected async deliverMessage(message: Message, state: InboundBatchState): Promise<void> {
        const analysisId = message.metadata?.analysisId;

        // set by the sender, so it may be anything
        if (!analysisId || typeof analysisId !== 'string') {
            throw new InboundProcessingError('message carries no analysisId metadata', { outcome: InboundFailureOutcome.DROP });
        }

        if (typeof message.data !== 'string') {
            throw new InboundProcessingError('message carries no ciphertext payload', { outcome: InboundFailureOutcome.DROP });
        }

        await this.assertNotStopped(analysisId, message);

        // before the subscriptions: a message this node must not accept would wait for one otherwise
        const sender = await this.requireSender(analysisId, message.senderId, state);

        const subscriptions = await this.deps.delivery.list(analysisId);

        if (subscriptions.length === 0) {
            throw new NoSubscriberError(analysisId);
        }

        const payload = await this.open(sender, analysisId, message.data, state);

        // again: the analysis may have stopped, and its next run subscribed, during the lookup
        await this.assertNotStopped(analysisId, message);

        try {
            await this.deps.delivery.deliver(analysisId, payload);
        } catch (error) {
            if (error instanceof WebhookDeliveryError) {
                throw new InboundProcessingError('failed to deliver message to the analysis webhooks', { outcome: InboundFailureOutcome.RETRY, cause: error });
            }

            throw error;
        }
    }

    protected async assertNotStopped(analysisId: string, message: Message): Promise<void> {
        const stoppedAt = await this.deps.delivery.getStoppedAt(analysisId);

        if (stoppedAt && new Date(message.createdAt) <= stoppedAt) {
            throw new InboundProcessingError('message was sent before the analysis stopped on this node', { outcome: InboundFailureOutcome.DROP });
        }
    }

    /**
     * Decrypt and parse a payload with the sender's key, looking the sender up once more before
     * giving up.
     */
    protected async open(
        sender: AnalysisParticipant,
        analysisId: string,
        data: string,
        state: InboundBatchState,
    ): Promise<unknown> {
        try {
            return await this.openWith(sender, analysisId, data);
        } catch {
            // the key may be outdated
        }

        const current = this.assertAccepted(
            await this.findSender(analysisId, sender.clientId, state.startedAt),
            analysisId,
            sender.clientId,
        );

        try {
            return await this.openWith(current, analysisId, data);
        } catch (error) {
            throw new InboundProcessingError('failed to decrypt or parse message payload', { outcome: InboundFailureOutcome.DROP, cause: error });
        }
    }

    protected async openWith(sender: AnalysisParticipant, analysisId: string, data: string): Promise<unknown> {
        // `analysisId` is bound into the key derivation (HKDF info, matching the seal path),
        // so a `metadata.analysisId` relabelled in transit by the untrusted Hub fails to
        // decrypt here rather than being mis-routed to another analysis's webhooks.
        const plaintext = await this.deps.crypto.open(data, sender.publicKey, analysisId);

        return JSON.parse(this.decoder.decode(plaintext));
    }

    /**
     * The participant that sent a message. Participants are cached, so a sender that is unknown
     * or has not approved is looked up once more: it may have joined or approved just now.
     */
    protected async requireSender(
        analysisId: string,
        senderId: string,
        state: InboundBatchState,
    ): Promise<AnalysisParticipant> {
        let sender = await this.findSender(analysisId, senderId);

        if (sender?.approvalStatus !== AnalysisNodeApprovalStatus.APPROVED) {
            sender = await this.findSender(analysisId, senderId, state.startedAt);
        }

        return this.assertAccepted(sender, analysisId, senderId);
    }

    protected assertAccepted(
        sender: AnalysisParticipant | undefined,
        analysisId: string,
        senderId: string,
    ): AnalysisParticipant {
        if (!sender) {
            throw new InboundProcessingError(`sender '${senderId}' is not a participant of analysis '${analysisId}'`, { outcome: InboundFailureOutcome.DROP });
        }

        if (sender.approvalStatus === AnalysisNodeApprovalStatus.REJECTED) {
            throw new InboundProcessingError(`sender '${senderId}' rejected analysis '${analysisId}'`, { outcome: InboundFailureOutcome.DROP });
        }

        if (sender.approvalStatus !== AnalysisNodeApprovalStatus.APPROVED) {
            throw new InboundProcessingError(`sender '${senderId}' has not approved analysis '${analysisId}'`, { outcome: InboundFailureOutcome.HOLD });
        }

        return sender;
    }

    /** Map a sender client id to its participant entry via the analysis participant set. */
    protected async findSender(
        analysisId: string,
        senderId: string,
        notBefore?: number,
    ): Promise<AnalysisParticipant | undefined> {
        try {
            const participants = await this.deps.resolver.resolve(analysisId, { notBefore });

            return participants.find((participant) => participant.clientId === senderId);
        } catch (error) {
            throw new InboundProcessingError('failed to resolve analysis participants', { outcome: InboundFailureOutcome.WAIT, cause: error });
        }
    }
}
