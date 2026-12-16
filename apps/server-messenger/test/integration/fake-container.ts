/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import http from 'node:http';
import type { AddressInfo } from 'node:net';

/** The webhook of an analysis container: records what it receives, like the flamesdk. */
export class FakeContainer {
    received: unknown[] = [];

    /** every delivery attempt, accepted or not */
    attempts = 0;

    /** the status the webhook answers */
    status = 200;

    url = '';

    protected server = http.createServer(async (request, response) => {
        const chunks: Buffer[] = [];

        for await (const chunk of request) {
            chunks.push(chunk as Buffer);
        }

        this.attempts += 1;

        if (this.status < 300) {
            this.received.push(JSON.parse(Buffer.concat(chunks).toString()));
        }

        response.writeHead(this.status, { 'content-type': 'application/json' });
        response.end('{}');
    });

    async start(): Promise<void> {
        await new Promise<void>((resolve) => {
            this.server.listen(0, '127.0.0.1', resolve);
        });

        this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}/analysis/webhook`;
    }

    async stop(): Promise<void> {
        this.server.closeAllConnections();
        await new Promise((resolve) => {
            this.server.close(resolve);
        });
    }
}
