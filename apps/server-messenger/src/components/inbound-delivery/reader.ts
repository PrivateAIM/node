/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { Message, MessagePullQuery } from '@privateaim/messenger-kit';
import type { InboundBatchProcessor } from '../../core/inbound/index.ts';

/**
 * `after` never finds a message the Hub stored late with a smaller id (concurrent sends, clocks
 * of two replicas), so the mailbox is read from the start at least this often.
 */
const MAX_REREAD_INTERVAL_MS = 10_000;

/** Between reading to the end and starting over, however many retries are due. */
const MIN_REREAD_GAP_MS = 500;

const UUID_V7 = /^[\da-f]{8}-[\da-f]{4}-7/i;

/**
 * Decides where in the mailbox the next pull starts. While nothing is left unacked, that is the
 * oldest message. Otherwise pulls read past the messages left there (`after`), so any number of
 * them hides nothing, and start over once one is due again.
 *
 * Only UUIDv7 ids are read past. A Hub before 0.24.1 mints others and ignores `after`, and its
 * messages stay in the mailbox for up to 24 hours after its upgrade.
 */
export class MailboxReader {
    protected processor: InboundBatchProcessor;

    protected limit: number;

    protected waitMs: number;

    protected after: string | undefined;

    /** when the first pull since starting over was answered */
    protected startedAt: number | undefined;

    /** when the end was reached since starting over; undefined while there is more to read */
    protected endedAt: number | undefined;

    constructor(processor: InboundBatchProcessor, options: { limit: number, waitMs: number }) {
        this.processor = processor;
        this.limit = options.limit;
        this.waitMs = options.waitMs;
    }

    /** The query of the next pull. */
    next(): MessagePullQuery {
        const delay = this.getStartOverDelay();

        if (!this.after || delay <= 0) {
            this.after = undefined;
            this.startedAt = undefined;
            this.endedAt = undefined;
            this.processor.startReading();

            return { limit: this.limit, wait: this.waitMs };
        }

        return {
            limit: this.limit,
            // not before the end is reached: starting over earlier would never get there
            wait: this.endedAt ? Math.ceil(Math.min(this.waitMs, delay)) : 0,
            after: this.after,
        };
    }

    /** Take in the answer to the last query. `false` when the next pull would repeat it. */
    advance(messages: Message[]): boolean {
        const now = Date.now();
        const last = messages.findLast((message) => UUID_V7.test(message.id))?.id;
        const isPast = !!last && (!this.after || last > this.after);

        if (isPast) {
            this.after = last;
        }

        this.startedAt ??= now;

        if (!isPast || messages.length < this.limit) {
            this.endedAt ??= now;
        }

        return isPast;
    }

    protected getStartOverDelay(): number {
        if (!this.processor.hasUnfinished) {
            return 0;
        }

        if (!this.startedAt || !this.endedAt) {
            return Infinity;
        }

        const now = Date.now();
        // a long mailbox is not downloaded back to back
        const gap = Math.max(MIN_REREAD_GAP_MS, this.endedAt - this.startedAt);
        const delay = Math.min(this.processor.getRereadDelay(), this.startedAt + MAX_REREAD_INTERVAL_MS - now);

        return Math.max(delay, this.endedAt + gap - now);
    }
}
