/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { IMessengerClient } from '@privateaim/messenger-http-kit';
import type { MessagePendingEvent } from '@privateaim/messenger-kit';
import type { Logger } from '@privateaim/server-kit';
import type { IWakeupSource } from '../../core/hub/index.ts';

type SseWakeupSourceContext = {
    /** Authenticated Hub messenger client; its `message.subscribe()` reads `GET /messages/stream`. */
    client: IMessengerClient,
    /** Backoff between reconnect attempts. */
    reconnectDelayMs?: number,
    logger?: Logger
};

const DEFAULT_RECONNECT_DELAY_MS = 3000;

/**
 * Consumes the Hub's `messagePending` SSE stream via `client.message.subscribe()` and
 * forwards each signal to subscribers. `subscribe()` reads one response without
 * reconnecting, so this loop reconnects with backoff until {@link stop}.
 *
 * There is no idle watchdog: the Hub heartbeat is an SSE comment that `subscribe()` does
 * not yield, so a watchdog would abort healthy streams. A dead connection ends through a
 * stream error and is reconnected; the long-poll fallback keeps delivery going meanwhile.
 */
export class SseWakeupSource implements IWakeupSource {
    protected client: IMessengerClient;

    protected reconnectDelayMs: number;

    protected logger: Logger | undefined;

    protected listeners = new Set<(event: MessagePendingEvent) => void>();

    /** Aborted once, by {@link stop}, to tear the whole loop down. */
    protected stopController: AbortController | undefined;

    protected loop: Promise<void> | undefined;

    protected running = false;

    constructor(ctx: SseWakeupSourceContext) {
        this.client = ctx.client;
        this.reconnectDelayMs = ctx.reconnectDelayMs ?? DEFAULT_RECONNECT_DELAY_MS;
        this.logger = ctx.logger;
    }

    subscribe(listener: (event: MessagePendingEvent) => void): () => void {
        this.listeners.add(listener);

        return () => {
            this.listeners.delete(listener);
        };
    }

    async start(): Promise<void> {
        if (this.running) {
            return;
        }

        this.running = true;
        this.stopController = new AbortController();
        this.loop = this.run(this.stopController.signal);
    }

    async stop(): Promise<void> {
        this.running = false;
        this.stopController?.abort();

        if (!this.loop) {
            return;
        }

        await this.loop;
        this.loop = undefined;
    }

    protected async run(signal: AbortSignal): Promise<void> {
        while (this.running) {
            try {
                for await (const event of this.client.message.subscribe({ signal })) {
                    this.dispatch(event.data);
                }
            } catch (error) {
                if (this.running) {
                    this.logger?.warn(`Message wakeup stream disconnected: ${(error as Error).message}`);
                }
            }

            if (this.running) {
                await this.delay(this.reconnectDelayMs, signal);
            }
        }
    }

    protected dispatch(event: MessagePendingEvent): void {
        for (const listener of this.listeners) {
            try {
                listener(event);
            } catch (error) {
                this.logger?.warn(`Message wakeup listener failed: ${(error as Error).message}`);
            }
        }
    }

    protected delay(ms: number, signal: AbortSignal): Promise<void> {
        return new Promise((resolve) => {
            if (signal.aborted) {
                resolve();

                return;
            }

            let timer: ReturnType<typeof setTimeout>;
            const onAbort = () => {
                clearTimeout(timer);
                resolve();
            };

            timer = setTimeout(() => {
                signal.removeEventListener('abort', onAbort);
                resolve();
            }, ms);

            if (typeof timer.unref === 'function') {
                timer.unref();
            }

            signal.addEventListener('abort', onAbort, { once: true });
        });
    }
}
