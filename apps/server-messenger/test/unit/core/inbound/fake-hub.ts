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
 * In-memory `IHubClient` for the inbound loop. A no-wait `pull` (the backlog drain) returns
 * the next seeded batch; a long-poll `pull({ wait })` (the fallback loop) parks until its
 * `signal` aborts, then rejects with the signal's reason (an `AbortError`). A queued
 * {@link pullFailures} entry makes the next pull reject with it. Records acks and the signal of
 * every pull, and exposes wakeup emission so tests can drive the wakeup → drain path.
 */
export class FakeInboundHubClient implements IHubClient {
    /** batches handed out by successive no-wait pulls; empty once exhausted */
    pullBatches: Message[][] = [];

    /** errors the next pulls reject with, one per pull, before any batch is handed out */
    pullFailures: Error[] = [];

    /** ids passed to every `ack` call */
    acked: string[][] = [];

    /** `signal` passed to every `pull` call (undefined when none was given) */
    pullSignals: (AbortSignal | undefined)[] = [];

    private wakeupListeners: ((recipient: MessageParty) => void)[] = [];

    send = async (): Promise<string[]> => [];

    pull = async (query?: MessagePullQuery, options?: HubPullOptions): Promise<MessagePullResponse> => {
        this.pullSignals.push(options?.signal);

        const failure = this.pullFailures.shift();

        if (failure) {
            throw failure;
        }

        // Hub contract: return pending messages immediately; only a long-poll with an empty
        // mailbox parks until a message arrives (here: until aborted).
        const nextBatch = this.pullBatches.shift();

        if (nextBatch) {
            return { messages: nextBatch };
        }

        if (query?.wait != null) {
            return new Promise<MessagePullResponse>((_resolve, reject) => {
                const signal = options?.signal;

                if (signal?.aborted) {
                    reject(signal.reason);

                    return;
                }

                signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
            });
        }

        return { messages: [] };
    };

    ack = async (input: MessageAckRequest): Promise<void> => {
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

    /** test helper: deliver a wakeup to every current listener */
    emitWakeup(recipient: MessageParty): void {
        for (const listener of [...this.wakeupListeners]) {
            listener(recipient);
        }
    }

    get wakeupListenerCount(): number {
        return this.wakeupListeners.length;
    }
}
