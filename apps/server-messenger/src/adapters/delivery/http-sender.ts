/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import http from 'node:http';
import https from 'node:https';
import type { IWebhookSender } from '../../core/delivery/index.ts';

const DEFAULT_TIMEOUT_MS = 10_000;

/**
 * Posts to the webhook of an analysis container, always directly. The target is an
 * in-cluster service named `nginx-analysis-<id>-<restart>`, which no `NO_PROXY` entry can
 * match, and both `fetch` and the default agents follow the process-wide proxy. Agents of
 * its own do not, hence `node:http` here and a hapic client everywhere else.
 */
export class HttpWebhookSender implements IWebhookSender {
    protected timeoutMs: number;

    protected httpAgent = new http.Agent({ keepAlive: true });

    protected httpsAgent = new https.Agent({ keepAlive: true });

    constructor(options: { timeoutMs?: number } = {}) {
        this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    }

    async send(webhookUrl: string, message: unknown): Promise<void> {
        const url = new URL(webhookUrl);
        const secure = url.protocol === 'https:';
        const body = Buffer.from(JSON.stringify(message));
        const {
            promise, 
            resolve, 
            reject, 
        } = Promise.withResolvers<void>();

        const request = (secure ? https : http).request(url, {
            method: 'POST',
            agent: secure ? this.httpsAgent : this.httpAgent,
            headers: { 'content-type': 'application/json', 'content-length': body.byteLength },
            signal: AbortSignal.timeout(this.timeoutMs),
        }, (response) => {
            const status = response.statusCode ?? 0;

            response.on('error', reject);
            response.on('end', () => {
                if (status >= 200 && status < 300) {
                    resolve();
                } else {
                    reject(new Error(`the webhook ${webhookUrl} answered ${status}`));
                }
            });
            response.resume();
        });

        request.on('error', reject);
        request.end(body);

        return promise;
    }

    close(): void {
        this.httpAgent.destroy();
        this.httpsAgent.destroy();
    }
}
