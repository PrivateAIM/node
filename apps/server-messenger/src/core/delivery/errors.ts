/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

/**
 * No webhook is registered for the analysis: its container has not subscribed yet, or the
 * analysis stopped. The message stays in the Hub mailbox until a container subscribes or
 * the Hub expires it.
 */
export class NoSubscriberError extends Error {
    constructor(analysisId: string) {
        super(`no webhook is registered for analysis '${analysisId}'`);
        this.name = 'NoSubscriberError';
    }
}
