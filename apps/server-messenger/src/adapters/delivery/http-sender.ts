/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { Client, FetchTransport } from 'hapic';
import { Agent, fetch } from 'undici';
import type { RequestInit as UndiciRequestInit } from 'undici';
import type { IWebhookSender } from '../../core/delivery/index.ts';

const DEFAULT_TIMEOUT_MS = 10_000;

/**
 * Posts to the webhook of an analysis container, always directly. The target is an
 * in-cluster service named `nginx-analysis-<id>-<restart>`, which no `NO_PROXY` entry can
 * match, and the global `fetch` follows the process-wide proxy (see `cli/proxy.ts`). So the
 * client runs on undici's own `fetch` with an agent of its own. Both come from the package:
 * the global `fetch` refuses an agent of another undici version.
 */
export class HttpWebhookSender implements IWebhookSender {
    protected agent = new Agent();

    protected client: Client;

    constructor(options: { timeoutMs?: number } = {}) {
        this.client = new Client({
            timeout: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
            // hapic's own proxy support
            proxy: false,
            transport: new FetchTransport({
                // the same standard API, only declared twice (undici and the global types)
                fetch: async (url, init) => await fetch(url, {
                    ...init as UndiciRequestInit,
                    dispatcher: this.agent,
                }) as unknown as Response,
            }),
        });
    }

    async send(webhookUrl: string, message: unknown): Promise<void> {
        await this.client.post(webhookUrl, JSON.stringify(message), {
            headers: { 'content-type': 'application/json' },
            // a followed redirect turns the POST into a GET, whose 200 would count as delivered
            redirect: 'manual',
            // only the status counts: a malformed JSON answer is no failed delivery
            responseType: 'text',
        });
    }

    async close(): Promise<void> {
        await this.agent.destroy();
    }
}
