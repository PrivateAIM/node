/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { WebhookDeliveryError } from '../../../../src/core/delivery/index.ts';
import type { IDeliveryService, WebhookSubscription } from '../../../../src/core/delivery/index.ts';

/**
 * In-memory `IDeliveryService` recording every decrypted delivery. Analyses in
 * {@link failAnalyses} make `deliver` reject, modelling a downstream webhook failure.
 */
export class FakeDeliveryService implements IDeliveryService {
    delivered: { analysisId: string, message: unknown }[] = [];

    failAnalyses = new Set<string>();

    /** makes every `deliver` reject as a failing subscription store does */
    storeError: Error | undefined;

    /** the analysis of every `deliver` call */
    calls: string[] = [];

    /** analyses whose webhook answers only once the promise resolves */
    hangAnalyses = new Map<string, Promise<void>>();

    register = async (): Promise<void> => {};

    /** analyses whose container has not subscribed */
    unsubscribed = new Set<string>();

    unregister = async (): Promise<void> => {};

    /** when an analysis stopped */
    stops = new Map<string, Date>();

    unregisterAll = async (): Promise<void> => {};

    getStoppedAt = async (analysisId: string): Promise<Date | undefined> => {
        // as the sqlite store, which cannot bind anything else
        if (typeof analysisId !== 'string') {
            throw new TypeError('Provided value cannot be bound to SQLite parameter 1.');
        }

        return this.stops.get(analysisId);
    };

    list = async (analysisId: string): Promise<WebhookSubscription[]> => (
        this.unsubscribed.has(analysisId) ? [] : [{ analysisId, webhookUrl: 'http://analysis/webhook' }]
    );

    deliver = async (analysisId: string, message: unknown): Promise<void> => {
        this.calls.push(analysisId);
        await this.hangAnalyses.get(analysisId);

        if (this.storeError) {
            throw this.storeError;
        }

        if (this.failAnalyses.has(analysisId)) {
            throw new WebhookDeliveryError([new Error('500')], 1);
        }

        this.delivered.push({ analysisId, message });
    };
}
