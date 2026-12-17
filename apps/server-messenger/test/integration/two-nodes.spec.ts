/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { LoggerMemoryTransport } from '@privateaim/server-kit';
import { Envix } from 'envix';
import type { Application } from 'orkos';
import { register } from 'prom-client';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vitest';
import { ServerMessengerApplicationBuilder } from '../../src/app/builder.ts';
import { ConfigModule } from '../../src/app/modules/config/index.ts';
import { readConfig } from '../../src/app/modules/config/read.ts';
import { HTTPInjectionKey } from '../../src/app/modules/http/constants.ts';
import { MESSAGE_MAX_BYTES } from '../../src/core/messaging/index.ts';
import { FakeContainer } from './fake-container.ts';
import { FakePlatform } from './fake-platform.ts';

const ANALYSIS_CLIENT = randomUUID();

/** One messenger as deployed: own key pair, own SQLite directory, the fake central services. */
class TestNode {
    readonly id = randomUUID();

    readonly clientId = randomUUID();

    readonly container = new FakeContainer();

    protected keys = generateKeyPairSync('ec', { namedCurve: 'P-256' });

    protected app: Application | undefined;

    protected directory = '';

    protected url = '';

    protected platform: FakePlatform;

    constructor(platform: FakePlatform) {
        this.platform = platform;
        platform.nodes.push({
            id: this.id,
            clientId: this.clientId,
            publicKey: Buffer.from(this.keys.publicKey.export({ type: 'spki', format: 'pem' })).toHex(),
        });
    }

    async start(): Promise<void> {
        this.directory ||= await mkdtemp(path.join(tmpdir(), 'messenger-'));

        const env: Record<string, string> = {
            NODE_ENV: 'development',
            PORT: '0',
            AUTHUP_URL: this.platform.url,
            CORE_URL: this.platform.url,
            HUB_URL: this.platform.url,
            CLIENT_ID: this.clientId,
            CLIENT_SECRET: 'secret',
            NODE_PRIVATE_KEY: this.keys.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
            WRITABLE_DIRECTORY_PATH: this.directory,
        };
        const config = await readConfig(new Envix({ read: (key) => env[key] }));

        this.app = new ServerMessengerApplicationBuilder()
            .withConfig(new ConfigModule(config))
            .withLogger({ transports: [new LoggerMemoryTransport()] })
            .withHub()
            .withCrypto()
            .withDelivery()
            .withCoreClient()
            .withComponents()
            .withHTTP()
            .build();

        // the metrics registry is process-wide, and a process normally runs one messenger
        register.clear();
        await this.app.setup();
        this.url = `http://127.0.0.1:${new URL(this.app.container.resolve(HTTPInjectionKey.Server).url!).port}`;
    }

    async stop(): Promise<void> {
        await this.app?.teardown();
        this.app = undefined;
    }

    async dispose(): Promise<void> {
        await this.stop();
        await this.container.stop();
        await rm(this.directory, { recursive: true, force: true });
    }

    async request(method: string, route: string, body?: unknown, token = this.platform.createToken(ANALYSIS_CLIENT)) {
        return fetch(`${this.url}${route}`, {
            method,
            headers: {
                authorization: `Bearer ${token}`,
                ...(body === undefined ? {} : { 'content-type': 'application/json' }),
            },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
    }
}

describe('two nodes exchanging messages', () => {
    const analysisId = randomUUID();
    const subscriptions = `/analyses/${analysisId}/messages/subscriptions`;
    const messages = `/analyses/${analysisId}/messages`;

    let platform: FakePlatform;
    let a: TestNode;
    let b: TestNode;

    beforeEach(async () => {
        platform = new FakePlatform();
        await platform.start();
        platform.analyses.set(analysisId, ANALYSIS_CLIENT);
        platform.capable.add(ANALYSIS_CLIENT);

        a = new TestNode(platform);
        b = new TestNode(platform);

        for (const node of [a, b]) {
            await node.container.start();
            await node.start();
        }
    });

    afterEach(async () => {
        await a.dispose();
        await b.dispose();
        await platform.stop();
    });

    async function subscribe(node: TestNode) {
        const response = await node.request('POST', subscriptions, { webhookUrl: node.container.url });

        expect(response.ok).toBe(true);
    }

    it('delivers a message unchanged, encrypted in the Hub, and its acknowledgement back', async () => {
        await subscribe(a);
        await subscribe(b);

        const message = {
            text: 'grüße',
            meta: {
                id: 'm-1', 
                sender: a.id, 
                akn_required: true, 
            }, 
        };

        expect((await a.request('POST', messages, { recipients: [b.id], message })).status).toBe(202);
        await vi.waitFor(() => expect(b.container.received).toEqual([message]));
        expect(JSON.stringify(platform.sent)).not.toContain('grüße');

        const acknowledgement = {
            meta: {
                id: 'm-1', 
                sender: b.id, 
                akn_id: b.id, 
            }, 
        };

        await b.request('POST', messages, { recipients: [a.id], message: acknowledgement });
        await vi.waitFor(() => expect(a.container.received).toEqual([acknowledgement]));
        await vi.waitFor(() => expect(platform.mailbox).toEqual([]));
    });

    it('keeps subscriptions across a restart', async () => {
        await subscribe(b);
        await b.stop();
        await a.request('POST', messages, { recipients: [b.id], message: 'sent while b was down' });
        await b.start();

        await vi.waitFor(() => expect(b.container.received).toEqual(['sent while b was down']), { timeout: 5_000 });
    });

    it('holds a message until the container subscribes', async () => {
        await a.request('POST', messages, { recipients: [b.id], message: 'early' });
        await new Promise((resolve) => {
            setTimeout(resolve, 300);
        });
        expect(platform.mailbox).toHaveLength(1);

        await subscribe(b);
        await vi.waitFor(() => expect(b.container.received).toEqual(['early']), { timeout: 5_000 });
    });

    it('holds a message of a node that has not approved until it approves', async () => {
        const sender = platform.nodes.find((node) => node.id === a.id)!;

        sender.approvalStatus = null;
        await subscribe(b);
        await a.request('POST', messages, { recipients: [b.id], message: 'not approved yet' });
        await new Promise((resolve) => {
            setTimeout(resolve, 300);
        });
        expect(b.container.received).toEqual([]);
        expect(platform.mailbox).toHaveLength(1);

        sender.approvalStatus = 'approved';
        await vi.waitFor(() => expect(b.container.received).toEqual(['not approved yet']), { timeout: 5_000 });
    });

    it('drops a message of a node that rejected, without a subscriber too', async () => {
        platform.nodes.find((node) => node.id === a.id)!.approvalStatus = 'rejected';
        await a.request('POST', messages, { recipients: [b.id], message: 'unwanted' });

        expect(platform.sent).toHaveLength(1);
        await vi.waitFor(() => expect(platform.mailbox).toEqual([]), { timeout: 5_000 });
        expect(b.container.received).toEqual([]);
    });

    it('keeps messages for a stopped run from the next run', async () => {
        const restarted = { recipients: [b.id], message: 'for the next run' };

        await subscribe(b);
        b.container.status = 500;
        await a.request('POST', messages, { recipients: [b.id], message: 'for the stopped run' });
        await vi.waitFor(() => expect(b.container.attempts).toBe(1));

        expect((await b.request('DELETE', subscriptions)).status).toBe(204);
        b.container.status = 200;
        await subscribe(b);
        await a.request('POST', messages, restarted);

        await vi.waitFor(() => expect(b.container.received).toEqual([restarted.message]), { timeout: 5_000 });
        await vi.waitFor(() => expect(platform.mailbox).toEqual([]), { timeout: 5_000 });
        expect(b.container.received).toEqual([restarted.message]);
    });

    it('retries a webhook that fails', async () => {
        await subscribe(b);
        b.container.status = 500;
        await a.request('POST', messages, { recipients: [b.id], message: 'again' });
        await vi.waitFor(() => expect(b.container.attempts).toBe(1));
        expect(platform.mailbox).toHaveLength(1);

        b.container.status = 200;
        await vi.waitFor(() => expect(b.container.received).toEqual(['again']), { timeout: 5_000 });
        await vi.waitFor(() => expect(platform.mailbox).toEqual([]));
    });

    it('removes every subscription on the body-less DELETE of the orchestrator', async () => {
        await subscribe(b);
        await b.request('POST', subscriptions, { webhookUrl: 'http://127.0.0.1:1/other' });

        // a body that names no webhook must not remove everything
        for (const body of [{ webhook: 'typo' }, [], 42, 0, true, false, 'typo', null]) {
            expect((await b.request('DELETE', subscriptions, body)).status, JSON.stringify(body)).toBe(400);
        }

        expect((await b.request('POST', subscriptions, { webhookUrl: 'file:///etc/passwd' })).status).toBe(400);
        expect((await (await b.request('GET', subscriptions)).json()).meta.total).toBe(2);

        expect((await b.request('DELETE', subscriptions)).status).toBe(204);
        expect((await (await b.request('GET', subscriptions)).json()).meta.total).toBe(0);
    });

    it('refuses a caller without the capability, of another analysis, or with a bad token', async () => {
        const routes: [string, string, unknown?][] = [
            ['POST', messages, { recipients: [b.id], message: 'x' }],
            ['POST', `${messages}/broadcast`, { message: 'x' }],
            ['GET', `/analyses/${analysisId}/participants`],
            ['GET', `/analyses/${analysisId}/participants/self`],
            ['POST', subscriptions, { webhookUrl: a.container.url }],
            ['GET', subscriptions],
            ['DELETE', subscriptions],
        ];
        const foreign = randomUUID();
        const incapable = randomUUID();

        // holds the capability, but owns another analysis
        platform.capable.add(foreign);

        const forged = platform.createToken(ANALYSIS_CLIENT, { key: generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey });
        const expired = platform.createToken(ANALYSIS_CLIENT, { expiresIn: -120 });

        for (const [method, route, body] of routes) {
            const status = async (token: string) => (await a.request(method, route, body, token)).status;

            expect(await status(platform.createToken(foreign)), `${method} ${route} foreign`).toBe(403);
            expect(await status(platform.createToken(incapable)), `${method} ${route} incapable`).toBe(403);
            expect(await status(forged), `${method} ${route} forged`).toBe(401);
            expect(await status(expired), `${method} ${route} expired`).toBe(401);
            expect(await status('not-a-jwt'), `${method} ${route} malformed`).toBe(401);
        }

        expect(platform.sent).toEqual([]);
    });

    it('refuses an owner whose capability was revoked', async () => {
        platform.capable.clear();

        expect((await a.request('GET', subscriptions)).status).toBe(403);
    });

    it('reconnects the wakeup stream and delivers meanwhile', async () => {
        await subscribe(b);
        await vi.waitFor(() => expect(platform.streamsOpened).toBe(2));
        platform.closeStreams();

        await a.request('POST', messages, { recipients: [b.id], message: 'in the gap' });
        await vi.waitFor(() => expect(b.container.received).toEqual(['in the gap']));
        await vi.waitFor(() => expect(platform.streamsOpened).toBe(4), { timeout: 8_000 });
    }, 10_000);

    describe('with more held messages than one pull returns', () => {
        const otherAnalysisId = randomUUID();

        beforeEach(async () => {
            platform.analyses.set(otherAnalysisId, ANALYSIS_CLIENT);
            await b.request('POST', `/analyses/${otherAnalysisId}/messages/subscriptions`, { webhookUrl: b.container.url });

            // nobody on b subscribed to `analysisId`
            for (let i = 0; i < 120; i++) {
                await a.request('POST', messages, { recipients: [b.id], message: i });
            }
        });

        it('delivers the messages of another analysis behind them', async () => {
            await a.request('POST', `/analyses/${otherAnalysisId}/messages`, { recipients: [b.id], message: 'other' });

            await vi.waitFor(() => expect(b.container.received).toEqual(['other']), { timeout: 3_000 });
            expect(platform.mailbox).toHaveLength(120);
        });

        it('does not pull in a tight loop', async () => {
            const before = platform.pulls;

            await new Promise((resolve) => {
                setTimeout(resolve, 2_000);
            });
            expect(platform.pulls - before).toBeLessThan(30);
        });

        it('delivers all of them once the container subscribes', { timeout: 60_000 }, async () => {
            await subscribe(b);

            await vi.waitFor(() => expect(platform.mailbox).toEqual([]), { timeout: 45_000 });
            expect(new Set(b.container.received).size).toBe(120);
            expect(b.container.received).toHaveLength(120);
        });
    });

    it('delivers messages of a Hub that ignores `after`', async () => {
        platform.legacy = true;
        await a.request('POST', messages, { recipients: [b.id], message: 'early' });
        await new Promise((resolve) => {
            setTimeout(resolve, 300);
        });
        await subscribe(b);

        await vi.waitFor(() => expect(b.container.received).toEqual(['early']), { timeout: 5_000 });
        await vi.waitFor(() => expect(platform.mailbox).toEqual([]));
    });

    it('refuses an oversized message and sends nothing', async () => {
        const response = await a.request('POST', messages, { recipients: [b.id], message: 'x'.repeat(MESSAGE_MAX_BYTES) });

        expect(response.status).toBe(413);
        expect(platform.sent).toEqual([]);
    });

    it('answers /healthz without a token', async () => {
        const response = await a.request('GET', '/healthz', undefined, '');

        expect(response.status).toBe(200);
    });

    it('answers / with version and uptime without a token', async () => {
        const response = await a.request('GET', '/', undefined, '');

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({
            version: expect.stringMatching(/^\d+\.\d+\.\d+/),
            uptime: expect.any(Number),
        });
    });
});
