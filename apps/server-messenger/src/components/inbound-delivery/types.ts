/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { Logger } from '@privateaim/server-kit';
import type { IHubClient } from '../../core/hub/index.ts';
import type { InboundBatchProcessor } from '../../core/inbound/index.ts';

export type InboundDeliveryComponentContext = {
    hub: IHubClient,
    processor: InboundBatchProcessor,
    logger?: Logger,
    /** maximum messages requested per pull (default 100) */
    pullLimit?: number,
    /** long-poll budget in ms of each pull (default 20000) */
    waitMs?: number,
    /** backoff in ms after a failed pull before the next one (default 1000) */
    errorBackoffMs?: number
};

/**
 * Where the loop is, as the wakeup hook sees it: parked in the long-poll `pull`,
 * decrypting/delivering/acking a batch, or waiting between passes.
 */
export type InboundDeliveryPhase = 'idle' | 'pulling' | 'processing' | 'waiting';
