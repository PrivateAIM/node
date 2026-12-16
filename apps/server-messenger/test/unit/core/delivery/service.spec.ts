/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { describe, expect, it } from 'vitest';
import { DeliveryService, NoSubscriberError, WebhookDeliveryError } from '../../../../src/core/delivery/index.ts';
import { FakeSubscriptionStore } from './fake-subscription-store.ts';
import { FakeWebhookSender } from './fake-webhook-sender.ts';

async function setup(...urls: string[]) {
    const store = new FakeSubscriptionStore();
    const sender = new FakeWebhookSender();
    const service = new DeliveryService({ store, sender });

    for (const webhookUrl of urls) {
        await service.register({ analysisId: 'a1', webhookUrl });
    }

    return {
        service, 
        store, 
        sender, 
    };
}

describe('core/delivery/service', () => {
    it('rejects with NoSubscriberError when nothing is registered', async () => {
        const { service } = await setup();

        await expect(service.deliver('a1', {})).rejects.toBeInstanceOf(NoSubscriberError);
    });

    it('rejects when one of several webhooks failed, after trying all of them', async () => {
        const {
            service, 
            sender, 
            store, 
        } = await setup('http://one/', 'http://two/');

        sender.failures.set('http://one/', new Error('500'));

        await expect(service.deliver('a1', {})).rejects.toBeInstanceOf(WebhookDeliveryError);
        expect(sender.sent).toEqual(['http://two/']);
        expect(store.entries).toHaveLength(2);
    });

    it('removes a subscription whose host does not resolve and delivers to the rest', async () => {
        const { service, sender } = await setup('http://gone/', 'http://two/');
        const cause = Object.assign(new Error('getaddrinfo'), { code: 'ENOTFOUND' });

        sender.failures.set('http://gone/', new Error('fetch failed', { cause }));
        await service.deliver('a1', {});

        expect(await service.list('a1')).toEqual([{ analysisId: 'a1', webhookUrl: 'http://two/' }]);
    });

    it('delivers to the rest when a subscription cannot be removed', async () => {
        const {
            service, 
            sender, 
            store, 
        } = await setup('http://gone/', 'http://two/');

        sender.failures.set('http://gone/', Object.assign(new Error('getaddrinfo'), { code: 'ENOTFOUND' }));
        store.removeError = new Error('database is locked');
        await service.deliver('a1', {});

        expect(sender.sent).toEqual(['http://two/']);
        expect(store.entries).toHaveLength(2);
    });

    it('rejects with NoSubscriberError when the last subscription was removed', async () => {
        const { service, sender } = await setup('http://gone/');

        sender.failures.set('http://gone/', Object.assign(new Error('getaddrinfo'), { code: 'ENOTFOUND' }));

        await expect(service.deliver('a1', {})).rejects.toBeInstanceOf(NoSubscriberError);
    });

    it('keeps the subscription when the name server is unavailable', async () => {
        const {
            service, 
            sender, 
            store, 
        } = await setup('http://one/');

        sender.failures.set('http://one/', Object.assign(new Error('getaddrinfo'), { code: 'EAI_AGAIN' }));

        await expect(service.deliver('a1', {})).rejects.toThrow(/webhooks failed/);
        expect(store.entries).toHaveLength(1);
    });
});
