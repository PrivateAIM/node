/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { InboundFailureOutcome } from './constants.ts';

export class InboundProcessingError extends Error {
    readonly outcome: `${InboundFailureOutcome}`;

    constructor(message: string, options: { outcome: `${InboundFailureOutcome}`, cause?: unknown }) {
        super(message, { cause: options.cause });
        this.name = 'InboundProcessingError';
        this.outcome = options.outcome;
    }
}
