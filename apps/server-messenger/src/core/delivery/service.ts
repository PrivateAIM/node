/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { Logger } from '@privateaim/server-kit';
import { NoSubscriberError } from './errors.ts';
import { WebhookDeliveryError } from './webhook-delivery-error.ts';
import type {
    IDeliveryService,
    IWebhookSender,
    IWebhookSubscriptionStore,
    WebhookSubscription,
} from './types.ts';

type DeliveryServiceContext = {
    store: IWebhookSubscriptionStore,
    sender: IWebhookSender,
    logger?: Logger
};

/** Whether the error, or one it was caused by, says that the host name does not exist. */
function isHostNotFound(input: unknown): boolean {
    let error = input;

    while (Error.isError(error)) {
        if ((error as NodeJS.ErrnoException).code === 'ENOTFOUND') {
            return true;
        }

        error = error.cause;
    }

    return false;
}

export class DeliveryService implements IDeliveryService {
    protected store: IWebhookSubscriptionStore;

    protected sender: IWebhookSender;

    protected logger: Logger | undefined;

    constructor(ctx: DeliveryServiceContext) {
        this.store = ctx.store;
        this.sender = ctx.sender;
        this.logger = ctx.logger;
    }

    register(subscription: WebhookSubscription): Promise<void> {
        return this.store.add(subscription);
    }

    unregister(analysisId: string, webhookUrl: string): Promise<void> {
        return this.store.remove(analysisId, webhookUrl);
    }

    unregisterAll(analysisId: string): Promise<void> {
        return this.store.removeAll(analysisId, new Date());
    }

    getStoppedAt(analysisId: string): Promise<Date | undefined> {
        return this.store.findStoppedAt(analysisId);
    }

    list(analysisId: string): Promise<WebhookSubscription[]> {
        return this.store.findMany(analysisId);
    }

    async deliver(analysisId: string, message: unknown): Promise<void> {
        const subscriptions = await this.store.findMany(analysisId);
        const failures: unknown[] = [];
        let accepted = 0;

        await Promise.all(subscriptions.map(async ({ webhookUrl }) => {
            try {
                await this.sender.send(webhookUrl, message);
                accepted += 1;
            } catch (error) {
                // The host is the analysis run's own service (`nginx-analysis-<id>-<restart>`):
                // once deleted, the name never returns. Any other failure may be a restart.
                if (isHostNotFound(error)) {
                    this.logger?.warn(`Removing the subscription ${webhookUrl} of analysis ${analysisId}: its host does not resolve.`);
                    await this.removeUnresolved(analysisId, webhookUrl);

                    return;
                }

                failures.push(error);
            }
        }));

        if (failures.length > 0) {
            throw new WebhookDeliveryError(failures, subscriptions.length);
        }

        if (accepted === 0) {
            throw new NoSubscriberError(analysisId);
        }
    }

    /** A failure is not passed on: the next delivery finds the host missing again and repeats it. */
    protected async removeUnresolved(analysisId: string, webhookUrl: string): Promise<void> {
        try {
            await this.store.remove(analysisId, webhookUrl);
        } catch (error) {
            const reason = Error.isError(error) ? error.message : String(error);

            this.logger?.error(`Failed to remove the subscription ${webhookUrl} of analysis ${analysisId}: ${reason}`);
        }
    }
}
