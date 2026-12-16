/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { TypedContainer } from '@privateaim/kit';
import { createValidator } from '@validup/zod';
import zod from 'zod';
import type { WebhookSubscriptionPayload } from '../types.ts';

/** Validates a webhook-subscription body — a single required, absolute http(s) `webhookUrl`. */
export class WebhookSubscriptionValidator extends TypedContainer<WebhookSubscriptionPayload> {
    protected initialize() {
        super.initialize();

        this.mount('webhookUrl', createValidator(zod.url({ protocol: /^https?$/ })));
    }
}
