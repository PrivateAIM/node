/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { FakeHandlerMap } from '@privateaim/messenger-http-kit/testing';
import { createFakeClient } from '@privateaim/messenger-http-kit/testing';
import type { Message, MessageParty, SendMessageRequest } from '@privateaim/messenger-kit';
import { describe, expect, it } from 'vitest';
import { HubClient } from '../../../../src/adapters/hub/index.ts';
import { FakeWakeupSource } from './fake-wakeup-source.ts';

function setup(handlers: FakeHandlerMap = {}) {
    const client = createFakeClient({ handlers });
    const wakeup = new FakeWakeupSource();
    const hubClient = new HubClient({ client, wakeup });

    return {
        client,
        wakeup,
        hubClient,
    };
}

describe('adapters/hub/client', () => {
    const recipient: MessageParty = { type: 'client', id: 'node-1' };

    it('relays send to the messenger client and returns the persisted ids', async () => {
        const { client, hubClient } = setup({ 'POST /messages': () => ({ data: ['m1', 'm2'] }) });

        const request: SendMessageRequest = { recipients: [recipient], data: 'cipher' };
        const ids = await hubClient.send(request);

        expect(ids).toEqual(['m1', 'm2']);
        expect(client.requests.map((entry) => entry.body)).toEqual([request]);
    });

    it('forwards the pull query and signal and returns the response', async () => {
        const message: Message = {
            id: 'm1',
            senderType: 'client',
            senderId: 'other',
            recipientType: 'client',
            recipientId: 'node-1',
            data: 'cipher',
            metadata: null,
            createdAt: '2026-01-01T00:00:00.000Z',
        };
        const { client, hubClient } = setup({ 'GET /messages': () => ({ messages: [message] }) });
        const controller = new AbortController();

        const response = await hubClient.pull({ limit: 10, wait: 5000 }, { signal: controller.signal });

        expect(response.messages).toEqual([message]);

        const [request] = client.requests;
        const query = new URL(request!.url, 'http://fake.test').searchParams;

        expect(query.get('limit')).toBe('10');
        expect(query.get('wait')).toBe('5000');
        expect(request!.options?.signal).toBe(controller.signal);
    });

    it('relays ack to the messenger client', async () => {
        const { client, hubClient } = setup({ 'POST /messages/ack': () => ({}) });

        await hubClient.ack({ ids: ['m1', 'm2'] });

        expect(client.requests.map((entry) => entry.body)).toEqual([{ ids: ['m1', 'm2'] }]);
    });

    it('delivers wakeups as the recipient and supports unsubscribe', () => {
        const { wakeup, hubClient } = setup();
        const received: MessageParty[] = [];

        const unsubscribe = hubClient.onWakeup((party) => {
            received.push(party);
        });

        wakeup.emit({ recipient });
        unsubscribe();
        wakeup.emit({ recipient });

        expect(received).toEqual([recipient]);
    });

    it('delegates start and stop to the wakeup source', async () => {
        const { wakeup, hubClient } = setup();

        await hubClient.start();
        await hubClient.stop();

        expect(wakeup.started).toBe(1);
        expect(wakeup.stopped).toBe(1);
    });
});
