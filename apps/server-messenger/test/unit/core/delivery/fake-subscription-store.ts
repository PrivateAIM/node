/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { IWebhookSubscriptionStore, WebhookSubscription } from '../../../../src/core/delivery/index.ts';

export class FakeSubscriptionStore implements IWebhookSubscriptionStore {
    entries: WebhookSubscription[] = [];

    /** makes `remove` reject */
    removeError: Error | undefined;

    add = async (entry: WebhookSubscription) => {
        await this.remove(entry.analysisId, entry.webhookUrl);
        this.entries.push(entry);
    };

    remove = async (analysisId: string, webhookUrl: string) => {
        if (this.removeError) {
            throw this.removeError;
        }

        this.entries = this.entries.filter((entry) => entry.analysisId !== analysisId || entry.webhookUrl !== webhookUrl);
    };

    stops = new Map<string, Date>();

    findStoppedAt = async (analysisId: string) => this.stops.get(analysisId);

    removeAll = async (analysisId: string, stoppedAt: Date) => {
        this.stops.set(analysisId, stoppedAt);
        this.entries = this.entries.filter((entry) => entry.analysisId !== analysisId);
    };

    findMany = async (analysisId: string) => this.entries.filter((entry) => entry.analysisId === analysisId);
}
