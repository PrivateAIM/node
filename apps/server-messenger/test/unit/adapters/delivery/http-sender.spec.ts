/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import http from 'node:http';
import type { AddressInfo } from 'node:net';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
} from 'vitest';
import { HttpWebhookSender } from '../../../../src/adapters/delivery/index.ts';

describe('adapters/delivery/http-sender', () => {
    const received: { contentType: string | undefined, body: string }[] = [];
    let respond: (response: http.ServerResponse) => void;
    let server: http.Server;
    let sender: HttpWebhookSender;
    let url: string;

    beforeEach(async () => {
        received.length = 0;
        respond = (response) => response.end();
        server = http.createServer(async (request, response) => {
            const chunks: Buffer[] = [];

            for await (const chunk of request) {
                chunks.push(chunk as Buffer);
            }

            received.push({ contentType: request.headers['content-type'], body: Buffer.concat(chunks).toString() });
            respond(response);
        });

        await new Promise<void>((resolve) => {
            server.listen(0, '127.0.0.1', resolve);
        });

        url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/webhook`;
        sender = new HttpWebhookSender({ timeoutMs: 200 });
    });

    afterEach(async () => {
        await sender.close();
        server.closeAllConnections();
        server.close();
    });

    it.each([
        ['an object', { text: 'grüße' }],
        ['a string', 'hello'],
        ['a number', 0],
        ['an array', [1, 2]],
    ])('posts %s as JSON', async (_name, message) => {
        await sender.send(url, message);

        expect(received).toEqual([{ contentType: 'application/json', body: JSON.stringify(message) }]);
    });

    it('accepts a 2xx whose JSON body is malformed', async () => {
        respond = (response) => {
            response.writeHead(200, { 'content-type': 'application/json' });
            response.end('{');
        };

        await expect(sender.send(url, {})).resolves.toBeUndefined();
    });

    it.each([404, 500])('rejects on %i', async (status) => {
        respond = (response) => {
            response.writeHead(status);
            response.end();
        };

        await expect(sender.send(url, {})).rejects.toThrow(String(status));
    });

    it.each([301, 302, 303, 307, 308])('rejects on a %i redirect without following it', async (status) => {
        respond = (response) => {
            // a followed redirect would be answered with 200
            response.writeHead(received.length === 1 ? status : 200, { location: '/login' });
            response.end();
        };

        await expect(sender.send(url, {})).rejects.toThrow(String(status));
        expect(received).toHaveLength(1);
    });

    it('rejects when the webhook does not answer in time', async () => {
        respond = () => {};

        await expect(sender.send(url, {})).rejects.toThrow();
        expect(received).toHaveLength(1);
    });

    // the delivery service removes a subscription on this code, found along the causes
    it('keeps ENOTFOUND of an unknown host among the causes', async () => {
        const error = await sender.send('http://nginx-analysis.invalid/webhook', {}).catch((e: unknown) => e);
        const codes: unknown[] = [];

        for (let current = error; Error.isError(current); current = current.cause) {
            codes.push((current as NodeJS.ErrnoException).code);
        }

        expect(codes).toContain('ENOTFOUND');
    });
});
