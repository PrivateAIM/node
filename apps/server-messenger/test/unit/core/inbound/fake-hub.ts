/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type {
    Message,
    MessageAckRequest,
    MessageParty,
    MessagePullQuery,
    MessagePullResponse,
} from '@privateaim/messenger-kit';
import type { HubPullOptions, IHubClient } from '../../../../src/core/hub/index.ts';

/**
 * In-memory `IHubClient` for the inbound batch processor and component. A pull returns the next
 * seeded batch; with an empty mailbox a pull with `wait` parks until {@link emitWakeup}, which
 * releases it with the next seeded batch as the Hub does, or until its `signal` aborts, then it
 * rejects with the signal's reason (an `AbortError`). A queued {@link pullFailures} entry makes
 * the next pull reject with it. Records acks and the signal of every pull, and exposes wakeup
 * emission so tests can drive the wakeup path.
 */
export class FakeInboundHubClient implements IHubClient {
    /** batches handed out by successive pulls; empty once exhausted */
    pullBatches: Message[][] = [];

    /** errors the next pulls reject with, one per pull, before any batch is handed out */
    pullFailures: Error[] = [];

    /** ids passed to every `ack` call */
    acked: string[][] = [];

    /** `signal` passed to every `pull` call (undefined when none was given) */
    pullSignals: (AbortSignal | undefined)[] = [];

    /** errors the next acks reject with, one per ack */
    ackFailures: Error[] = [];

    /** time a pull takes to answer */
    pullLatencyMs = 0;

    private parked = new Set<() => void>();

    private wakeupListeners: ((recipient: MessageParty) => void)[] = [];

    send = async (): Promise<string[]> => [];

    pull = async (query?: MessagePullQuery, options?: HubPullOptions): Promise<MessagePullResponse> => {
        this.pullSignals.push(options?.signal);

        const failure = this.pullFailures.shift();

        if (failure) {
            throw failure;
        }

        if (this.pullLatencyMs > 0) {
            await new Promise((resolve) => {
                setTimeout(resolve, this.pullLatencyMs);
            });
            options?.signal?.throwIfAborted();
        }

        // Hub contract: return pending messages immediately; only a long-poll with an empty
        // mailbox parks until a message arrives.
        const nextBatch = this.pullBatches.shift();

        if (nextBatch) {
            return { messages: nextBatch };
        }

        if (query?.wait != null) {
            return new Promise<MessagePullResponse>((resolve, reject) => {
                const signal = options?.signal;

                if (signal?.aborted) {
                    reject(signal.reason);

                    return;
                }

                const release = () => resolve({ messages: this.pullBatches.shift() ?? [] });

                this.parked.add(release);
                signal?.addEventListener('abort', () => {
                    this.parked.delete(release);
                    reject(signal.reason);
                }, { once: true });
            });
        }

        return { messages: [] };
    };

    ack = async (input: MessageAckRequest): Promise<void> => {
        const failure = this.ackFailures.shift();

        if (failure) {
            throw failure;
        }

        this.acked.push(input.ids);
    };

    onWakeup = (listener: (recipient: MessageParty) => void): (() => void) => {
        this.wakeupListeners.push(listener);

        return () => {
            this.wakeupListeners = this.wakeupListeners.filter((entry) => entry !== listener);
        };
    };

    start = async (): Promise<void> => {};

    stop = async (): Promise<void> => {};

    /** test helper: announce a message to the parked pulls and to every current listener */
    emitWakeup(recipient: MessageParty): void {
        for (const release of this.parked) {
            release();
        }

        this.parked.clear();

        for (const listener of [...this.wakeupListeners]) {
            listener(recipient);
        }
    }

    get wakeupListenerCount(): number {
        return this.wakeupListeners.length;
    }
}
