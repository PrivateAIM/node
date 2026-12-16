/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Client } from 'hapic';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vitest';
import { HttpWebhookSender } from '../../../src/adapters/delivery/index.ts';
import { applyProxyEnvironment } from '../../../src/cli/proxy.ts';

async function listen(answer: string) {
    const requests: string[] = [];
    const server = http.createServer((request, response) => {
        requests.push(request.url ?? '');
        request.resume();
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify({ answer }));
    });

    await new Promise<void>((resolve) => {
        server.listen(0, '127.0.0.1', resolve);
    });

    const { port } = server.address() as AddressInfo;

    return {
        requests, 
        server, 
        port, 
    };
}

describe('cli/proxy', () => {
    let proxy: Awaited<ReturnType<typeof listen>>;
    let target: Awaited<ReturnType<typeof listen>>;
    let restore: () => void;

    beforeEach(async () => {
        // hapic reads those of the machine running the tests, whatever the test passes in
        for (const name of ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY']) {
            vi.stubEnv(name, undefined);
            vi.stubEnv(name.toLowerCase(), undefined);
        }

        proxy = await listen('proxy');
        target = await listen('target');
        restore = () => {};
    });

    afterEach(() => {
        restore();
        vi.unstubAllEnvs();

        for (const { server } of [proxy, target]) {
            server.closeAllConnections();
            server.close();
        }
    });

    // hapic is what every client of the Hub, server-core and Authup is built on
    it('sends hapic requests through the proxy, except hosts in NO_PROXY', async () => {
        const env: NodeJS.ProcessEnv = {
            HTTP_PROXY: `http://127.0.0.1:${proxy.port}`,
            NO_PROXY: '127.0.0.1',
        };

        restore = applyProxyEnvironment(env);

        const client = new Client();
        const proxied = await client.get(`http://localhost:${target.port}/x`);
        const direct = await client.get(`http://127.0.0.1:${target.port}/x`);

        expect(proxied.data).toEqual({ answer: 'proxy' });
        expect(direct.data).toEqual({ answer: 'target' });
        // hapic would read them and break every request
        expect(env).toEqual({});
    });

    it('tunnels HTTPS requests through the proxy', async () => {
        const tunnels: string[] = [];

        proxy.server.on('connect', (request, socket) => {
            tunnels.push(request.url ?? '');
            socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
        });
        restore = applyProxyEnvironment({ HTTPS_PROXY: `http://127.0.0.1:${proxy.port}` });

        await expect(new Client().get('https://hub.invalid/x')).rejects.toThrow();
        expect(tunnels).toEqual(['hub.invalid:443']);
    });

    it('names the variable when the proxy is no URL, without repeating it', () => {
        expect(() => applyProxyEnvironment({ HTTP_PROXY: 'user:secret@10.0.0.1:3128' })).toThrow(/HTTP_PROXY/);
        expect(() => applyProxyEnvironment({ HTTP_PROXY: 'user:secret@10.0.0.1:3128' })).not.toThrow(/secret/);
    });

    it('never sends a webhook through the proxy', async () => {
        restore = applyProxyEnvironment({ http_proxy: `http://127.0.0.1:${proxy.port}` });

        const sender = new HttpWebhookSender();

        await sender.send(`http://localhost:${target.port}/webhook`, { hello: 'world' });
        await sender.close();

        expect(target.requests).toEqual(['/webhook']);
        expect(proxy.requests).toEqual([]);
    });
});
