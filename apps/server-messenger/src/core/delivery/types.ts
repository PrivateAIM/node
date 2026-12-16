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

    /** Remove every subscription and remember the time, see `findStoppedAt`. */
    removeAll(analysisId: string, stoppedAt: Date): Promise<void>;

    /** When `removeAll` last ran for the analysis. */
    findStoppedAt(analysisId: string): Promise<Date | undefined>;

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

    /** The analysis stopped: remove its subscriptions and remember the time. */
    unregisterAll(analysisId: string): Promise<void>;

    /**
     * When the analysis last stopped on this node. A message sent before that was meant for
     * the stopped run and must not reach a later one.
     */
    getStoppedAt(analysisId: string): Promise<Date | undefined>;

    list(analysisId: string): Promise<WebhookSubscription[]>;

    /**
     * Deliver an already-decrypted message to every webhook of the analysis. Resolves only
     * when all of them accepted it. Rejects with `NoSubscriberError` when none is
     * registered, with `WebhookDeliveryError` when a webhook failed, with anything else
     * when the store did. A retry reaches the webhooks that accepted it again: delivery is
     * at-least-once.
     */
    deliver(analysisId: string, message: unknown): Promise<void>;
}
