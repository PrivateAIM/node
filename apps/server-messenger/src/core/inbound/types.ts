/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { Logger } from '@privateaim/server-kit';
import type { IParticipantResolver } from '../analysis/index.ts';
import type { ICryptoService } from '../crypto/index.ts';
import type { IDeliveryService } from '../delivery/index.ts';
import type { IHubClient } from '../hub/index.ts';

/** The ports the inbound batch processor fans in from. */
export type InboundDeliveryDeps = {
    hub: IHubClient,
    crypto: ICryptoService,
    resolver: IParticipantResolver,
    delivery: IDeliveryService,
    logger?: Logger
};

/** Tunables for the inbound batch processor. */
export type InboundBatchOptions = {
    /** webhook failures before a message is dead-lettered (acked to drop) (default 10) */
    maxAttempts?: number,
    /** Clock, in epoch milliseconds (default `Date.now`). */
    now?: () => number
};

/** State of one analysis within one batch. */
export type InboundBatchState = {
    /**
     * When work on it began, on the clock of `performance.now()`. The batch was pulled before, so
     * participants read since then are newer than all of its messages.
     */
    startedAt: number
};
