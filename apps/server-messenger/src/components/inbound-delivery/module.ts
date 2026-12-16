/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { Message } from '@privateaim/messenger-kit';
import type { IScheduledComponent, IntervalComponentHandlerContext, IntervalResult } from 'hubwire';
import { defineIntervalComponent } from 'hubwire';
import { MailboxReader } from './reader.ts';
import type { InboundDeliveryComponentContext, InboundDeliveryPhase } from './types.ts';

/** The Hub's maximum. */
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
 * How long a pass waits for its batch before pulling again. Analyses still being worked on
 * then (a slow webhook) go on in the background and do not hold up the others.
 */
const BATCH_GRACE_MS = 500;

/**
 * Pulls this node's pending ciphertext from the Hub and hands each batch to the
 * {@link InboundBatchProcessor}. One pass is one long-poll `pull({ wait })`; the next pass
 * follows at once, a failed pull waits `errorBackoffMs`. A payload-free `messagePending`
 * wakeup (SSE) cuts a wait between passes short.
 */
export function createInboundDeliveryComponent(ctx: InboundDeliveryComponentContext): IScheduledComponent {
    const limit = ctx.pullLimit ?? DEFAULT_PULL_LIMIT;
    const waitMs = ctx.waitMs ?? DEFAULT_WAIT_MS;
    const errorBackoffMs = ctx.errorBackoffMs ?? DEFAULT_ERROR_BACKOFF_MS;
    const reader = new MailboxReader(ctx.processor, { limit, waitMs });

    let phase: InboundDeliveryPhase = 'idle';
    let wokenUp = false;
    let unsubscribe: (() => void) | undefined;
    let stopping = new AbortController();

    /** batches still being worked on, including those a pass no longer waits for */
    const batches = new Set<Promise<unknown>>();

    const process = async (messages: Message[]): Promise<void> => {
        const batch = ctx.processor.processBatch(messages, stopping.signal)
            .catch((error) => {
                const reason = Error.isError(error) ? error.message : String(error);

                // nobody may be waiting for it any more
                ctx.logger?.error(`Processing inbound messages failed: ${reason}`);
            })
            .finally(() => batches.delete(batch));

        batches.add(batch);

        const grace = Promise.withResolvers<void>();
        const timer = setTimeout(grace.resolve, BATCH_GRACE_MS);

        await Promise.race([batch, grace.promise]);
        clearTimeout(timer);
    };

    const handler = async (context: IntervalComponentHandlerContext): Promise<IntervalResult> => {
        phase = 'pulling';

        try {
            let messages: Message[];

            try {
                ({ messages } = await ctx.hub.pull(reader.next(), { signal: context.signal }));
            } catch (error) {
                // stop(): the loop ends, nothing to report
                if (context.signal.aborted) {
                    return { done: true };
                }

                throw error;
            }

            phase = 'processing';
            wokenUp = false;

            const isPast = reader.advance(messages);

            if (messages.length === 0) {
                return { delayMs: NEXT_PASS_DELAY_MS };
            }

            await process(messages);

            // The next pull answers messages it could not read past again, without parking. Wait
            // until one of them is due or a wakeup announces a new message.
            const delay = isPast || wokenUp ? 0 : ctx.processor.getRetryDelay(messages);

            return { delayMs: Math.max(NEXT_PASS_DELAY_MS, Math.min(delay, MAX_RETRY_WAIT_MS)) };
        } finally {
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
    // A parked pull is left alone: the Hub ends it itself for the same message. Aborting it
    // would also discard an answer on its way, and wakeups arriving faster than a pull takes
    // would keep every pull from finishing.
    const onWakeup = () => {
        switch (phase) {
            case 'processing': {
                wokenUp = true;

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
            if (stopping.signal.aborted) {
                stopping = new AbortController();
            }

            if (!unsubscribe) {
                unsubscribe = ctx.hub.onWakeup(onWakeup);
            }

            await inner.start();
        },
        async stop() {
            unsubscribe?.();
            unsubscribe = undefined;
            stopping.abort();

            await inner.stop();
        },
        status: () => inner.status(),
        async settled() {
            await inner.settled();
            await Promise.all(batches);
        },
    };
}
