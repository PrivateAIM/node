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

/**
 * What becomes of a message that could not be delivered:
 *
 * - `drop`: it can never succeed (no `analysisId`, unknown sender, decrypt or parse error),
 *   or it was meant for a run of the analysis that has stopped.
 * - `retry`: the webhook failed. Tried again up to the attempt limit, then dropped.
 * - `wait`: the cause is not the message and not its webhook (server-core is unreachable, the
 *   subscription store fails). Tried again until the Hub expires it, never dropped here.
 */
export type InboundFailureOutcome = 'drop' | 'retry' | 'wait';
