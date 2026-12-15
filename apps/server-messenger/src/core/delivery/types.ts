/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

/** A container's registered webhook endpoint for an analysis. */
export type WebhookSubscription = {
    analysisId: string,
    webhookUrl: string
};

/**
 * Durable registry of the webhook subscriptions, the only state the node keeps. An SDK
 * subscribes once at container start, so a registry lost on restart cuts every running
 * analysis off.
 */
export interface IWebhookSubscriptionStore {
    /** Idempotent per analysis and URL. */
    add(subscription: WebhookSubscription): Promise<void>;

    remove(analysisId: string, webhookUrl: string): Promise<void>;

    removeAll(analysisId: string): Promise<void>;

    findMany(analysisId: string): Promise<WebhookSubscription[]>;
}

/** POSTs one message to one webhook. Rejects unless the webhook answered 2xx. */
export interface IWebhookSender {
    send(webhookUrl: string, message: unknown): Promise<void>;
}

/**
 * Local delivery of decrypted inbound messages to analysis containers.
 * Default transport is a webhook POST; a future SDK may pull instead.
 */
export interface IDeliveryService {
    register(subscription: WebhookSubscription): Promise<void>;

    unregister(analysisId: string, webhookUrl: string): Promise<void>;

    /** Remove every subscription of the analysis. */
    unregisterAll(analysisId: string): Promise<void>;

    list(analysisId: string): Promise<WebhookSubscription[]>;

    /**
     * Deliver an already-decrypted message to every webhook of the analysis. Resolves only
     * when all of them accepted it. Rejects with `NoSubscriberError` when none is
     * registered, with another error when a webhook failed. A retry reaches the webhooks
     * that accepted it again: delivery is at-least-once.
     */
    deliver(analysisId: string, message: unknown): Promise<void>;
}
