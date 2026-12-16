/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { IWebhookSender } from '../../../../src/core/delivery/index.ts';

export class FakeWebhookSender implements IWebhookSender {
    sent: string[] = [];

    failures = new Map<string, Error>();

    send = async (webhookUrl: string) => {
        const failure = this.failures.get(webhookUrl);

        if (failure) {
            throw failure;
        }

        this.sent.push(webhookUrl);
    };
}
