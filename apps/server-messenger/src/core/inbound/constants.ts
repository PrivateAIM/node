/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

/** What becomes of a message that could not be delivered. */
export enum InboundFailureOutcome {
    /**
     * It can never succeed (no `analysisId`, decrypt or parse error), its sender takes no part in
     * the analysis or rejected it, or it was meant for a run of the analysis that has stopped.
     */
    DROP = 'drop',
    /**
     * It has no subscriber, or its sender has not approved the analysis yet. Only this message
     * waits, the others of its analysis go on. Tried again until the Hub expires it, never
     * dropped here.
     */
    HOLD = 'hold',
    /** The webhook failed. Tried again up to the attempt limit, then dropped. */
    RETRY = 'retry',
    /**
     * The cause is not the message and not its webhook (server-core is unreachable, the
     * subscription store fails). The rest of its analysis waits too. Tried again until the Hub
     * expires it, never dropped here.
     */
    WAIT = 'wait',
}
