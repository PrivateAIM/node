/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { Message } from '@privateaim/messenger-kit';
import type { IScheduledComponent, IntervalComponentHandlerContext, IntervalResult } from 'hubwire';
import { defineIntervalComponent } from 'hubwire';
import type { InboundDeliveryComponentContext, InboundDeliveryPhase } from './types.ts';

/**
 * The Hub's maximum. A pull always answers the oldest messages first and has no cursor, so
 * this many messages waiting for a subscriber or a retry hide the ones behind them.
 */
const DEFAULT_PULL_LIMIT = 100;
const DEFAULT_WAIT_MS = 20_000;
const DEFAULT_ERROR_BACKOFF_MS = 1_000;

/** Without a wakeup stream a new message is found by the next pass, so it must not be far off. */
const MAX_RETRY_WAIT_MS = 5_000;

/**
 * The next pass right after a successful one (hubwire needs a positive delay).
 */
const NEXT_PASS_DELAY_MS = 1;

/**
 * Pulls this node's pending ciphertext from the Hub and hands each batch to the
 * {@link InboundBatchProcessor}. One pass is one long-poll `pull({ wait })`; the next pass
 * follows at once, a failed pull waits `errorBackoffMs`. A payload-free `messagePending`
 * wakeup (SSE) runs a pass now instead of waiting out the long-poll or the backoff.
 */
export function createInboundDeliveryComponent(ctx: InboundDeliveryComponentContext): IScheduledComponent {
    const limit = ctx.pullLimit ?? DEFAULT_PULL_LIMIT;
    const waitMs = ctx.waitMs ?? DEFAULT_WAIT_MS;
    const errorBackoffMs = ctx.errorBackoffMs ?? DEFAULT_ERROR_BACKOFF_MS;

    let phase: InboundDeliveryPhase = 'idle';
    let passPull: AbortController | undefined;
    let unsubscribe: (() => void) | undefined;

    const handler = async (context: IntervalComponentHandlerContext): Promise<IntervalResult> => {
        const pullController = new AbortController();

        passPull = pullController;
        phase = 'pulling';

        try {
            let messages: Message[];

            try {
                ({ messages } = await ctx.hub.pull(
                    { limit, wait: waitMs },
                    { signal: AbortSignal.any([context.signal, pullController.signal]) },
                ));
            } catch (error) {
                // stop(): the loop ends, nothing to report
                if (context.signal.aborted) {
                    return { done: true };
                }

                // a wakeup cut the long-poll short: pull again right away
                if (pullController.signal.aborted) {
                    return { delayMs: NEXT_PASS_DELAY_MS };
                }

                throw error;
            }

            phase = 'processing';

            if (messages.length > 0) {
                const acked = await ctx.processor.processBatch(messages);

                // Only held messages are left, and the Hub answers them without parking the
                // pull: wait until one is due. A new message wakes the loop up before that.
                if (acked.length === 0) {
                    const retryDelay = ctx.processor.getRetryDelay(messages);

                    return { delayMs: Math.max(NEXT_PASS_DELAY_MS, Math.min(retryDelay, MAX_RETRY_WAIT_MS)) };
                }
            }

            return { delayMs: NEXT_PASS_DELAY_MS };
        } finally {
            passPull = undefined;
            phase = 'waiting';
        }
    };

    const inner = defineIntervalComponent({
        name: 'inbound-delivery',
        intervalMs: errorBackoffMs,
        runOnStart: true,
        handler,
        hooks: {
            onError: (error) => {
                const reason = Error.isError(error) ? error.message : String(error);

                ctx.logger?.warn(`Inbound long-poll failed: ${reason}`);
            },
        },
    });

    const restart = async () => {
        await inner.stop();
        // a pass that just ended may still be settling; a start() now would join it
        // and follow its wait instead of running a new pass
        await inner.settled();

        if (!unsubscribe || phase !== 'waiting') {
            return;
        }

        // runOnStart: the pass runs at once
        await inner.start();
    };

    // Upstream: tada5hi/hubwire#47 (run an interval pass now)
    // Run a pass now: abort a pass that only waits in its long-poll pull, never one that
    // decrypts, delivers or acks (the next pass follows it right away anyway), and cut the
    // wait between passes short.
    const onWakeup = () => {
        switch (phase) {
            case 'pulling': {
                passPull?.abort();

                break;
            }
            case 'waiting': {
                restart().catch((error) => {
                    const reason = Error.isError(error) ? error.message : String(error);

                    ctx.logger?.warn(`Inbound wakeup drain failed: ${reason}`);
                });

                break;
            }
            default: {
                break;
            }
        }
    };

    return {
        async start() {
            if (!unsubscribe) {
                unsubscribe = ctx.hub.onWakeup(onWakeup);
            }

            await inner.start();
        },
        async stop() {
            unsubscribe?.();
            unsubscribe = undefined;

            await inner.stop();
        },
        status: () => inner.status(),
        settled: () => inner.settled(),
    };
}
