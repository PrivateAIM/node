/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

/** At least one webhook did not accept the message. Any other rejection is not a webhook's fault. */
export class WebhookDeliveryError extends AggregateError {
    constructor(failures: unknown[], total: number) {
        super(failures, `${failures.length} of ${total} webhooks failed`);
        this.name = 'WebhookDeliveryError';
    }
}
