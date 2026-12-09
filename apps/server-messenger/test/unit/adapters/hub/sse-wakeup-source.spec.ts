/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { FakeHandler } from '@privateaim/messenger-http-kit/testing';
import { FakeEventStream, createFakeClient, fakeResponse } from '@privateaim/messenger-http-kit/testing';
import type { MessagePendingEvent } from '@privateaim/messenger-kit';
import { WakeupEventName } from '@privateaim/messenger-kit';
import { describe, expect, it } from 'vitest';
import { SseWakeupSource } from '../../../../src/adapters/hub/index.ts';

function pendingEvent(recipient: { type: string, id: string }): string {
    return `event: ${WakeupEventName.MESSAGE_PENDING}\ndata: ${JSON.stringify({ recipient })}\n\n`;
}

function setup(stream: FakeHandler, reconnectDelayMs = 60_000) {
    const client = createFakeClient({ handlers: { 'GET /messages/stream': stream } });
    const source = new SseWakeupSource({ client, reconnectDelayMs });
    const received: MessagePendingEvent[] = [];
    const { promise: fired, resolve: signal } = Promise.withResolvers<void>();

    source.subscribe((event) => {
        received.push(event);
        signal();
    });

    return {
        client,
        source,
        received,
        fired,
    };
}

describe('adapters/hub/SseWakeupSource', () => {
    const recipient = { type: 'client', id: 'node-1' };

    it('dispatches messagePending events and ignores heartbeats', async () => {
        const stream = new FakeEventStream();
        const {
            source, 
            received, 
            fired, 
        } = setup(() => stream.response);

        await source.start();
        stream.write(': ping\n\n');
        stream.write('event: unknown\ndata: 1\n\n');
        stream.write(pendingEvent(recipient));
        await fired;
        await source.stop();

        expect(received).toEqual([{ recipient }]);
    });

    it('reconnects after a failed connection and after the server closes the stream', async () => {
        let calls = 0;
        const {
            source, 
            received, 
            fired, 
        } = setup(() => {
            calls += 1;

            if (calls === 1) {
                return fakeResponse(503, { message: 'unavailable' });
            }

            const stream = new FakeEventStream();

            if (calls === 2) {
                // closed by the server without any event
                stream.close();
            } else {
                stream.write(pendingEvent(recipient));
            }

            return stream.response;
        }, 5);

        await source.start();
        await fired;
        await source.stop();

        expect(calls).toBe(3);
        expect(received).toEqual([{ recipient }]);
    });

    it('stops promptly while a connection is open and cancels the stream', async () => {
        const stream = new FakeEventStream();
        const { client, source } = setup(() => stream.response);

        await source.start();
        // let the loop open the connection before tearing it down
        await new Promise<void>((resolve) => {
            setTimeout(resolve, 5);
        });
        await source.stop();

        expect(client.requests).toHaveLength(1);
        expect(stream.cancelled).toBe(true);
    });

    it('stops cleanly without ever connecting', async () => {
        const { client, source } = setup(() => new FakeEventStream().response);

        await source.stop();

        expect(client.requests).toHaveLength(0);
    });
});
