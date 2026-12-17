/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import {
    generateKeyPairSync,
    randomUUID,
    randomUUIDv7,
    sign,
} from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import http from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Message, SendMessageRequest } from '@privateaim/messenger-kit';
import { PermissionName } from '@privateaim/kit';
import { FakeHTTPError } from './fake-http-error.ts';

const MAX_FIELD_BYTES = 65_535;
const MAX_RECIPIENTS = 100;
const MAX_PULL_LIMIT = 100;

export type FakeNode = {
    id: string, 
    clientId: string, 
    publicKey: string,
    /** default `approved` */
    approvalStatus?: 'approved' | 'rejected' | null
};

function toBase64URL(input: Uint8Array): string {
    return input.toBase64({ alphabet: 'base64url', omitPadding: true });
}

async function readJSON(request: IncomingMessage): Promise<any> {
    const chunks: Buffer[] = [];

    for await (const chunk of request) {
        chunks.push(chunk as Buffer);
    }

    const text = Buffer.concat(chunks).toString();

    if ((request.headers['content-type'] ?? '').includes('application/x-www-form-urlencoded')) {
        return Object.fromEntries(new URLSearchParams(text));
    }

    return text ? JSON.parse(text) : undefined;
}

/**
 * The central services in one HTTP server, with the limits and authorization rules of the
 * real ones that matter here:
 *
 * - Authup: `/token` (node clients), the realm's `/jwks/:kid`, `POST /permissions/:name/check`
 *   of the calling token. Introspection is not served: the node client may not use it.
 * - server-core: analysis nodes and the client owning an analysis, for node clients only.
 * - Hub messenger: mailbox with long-poll, delete-on-ack and the SSE wakeup stream.
 */
export class FakePlatform {
    nodes: FakeNode[] = [];

    /** analysis id to the client owning it */
    analyses = new Map<string, string>();

    /** clients holding the message broker capability */
    capable = new Set<string>();

    mailbox: Message[] = [];

    /** everything ever accepted by `POST /messages` */
    sent: Message[] = [];

    streamsOpened = 0;

    /** a Hub before 0.24.1 mints UUIDv4 ids, orders by arrival and ignores `after` */
    legacy = false;

    /** `GET /messages` requests answered so far */
    pulls = 0;

    url = '';

    protected realmId = randomUUID();

    protected kid = randomUUID();

    protected keys = generateKeyPairSync('ec', { namedCurve: 'P-256' });

    protected streams = new Map<ServerResponse, string>();

    protected waiting = new Set<() => void>();

    protected server = http.createServer((request, response) => {
        this.handle(request, response).catch((error) => {
            if (!response.headersSent) {
                response.writeHead(error instanceof FakeHTTPError ? error.status : 500, { 'content-type': 'application/json' });
            }

            response.end(JSON.stringify({ message: String(error) }));
        });
    });

    async start(): Promise<void> {
        await new Promise<void>((resolve) => {
            this.server.listen(0, '127.0.0.1', resolve);
        });

        this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}/`;
    }

    async stop(): Promise<void> {
        this.server.closeAllConnections();
        await new Promise((resolve) => {
            this.server.close(resolve);
        });
    }

    /** An access token as Authup signs it for a client. */
    createToken(clientId: string, options: { key?: KeyObject, expiresIn?: number } = {}): string {
        const now = Math.floor(Date.now() / 1_000);
        const encode = (input: unknown) => toBase64URL(Buffer.from(JSON.stringify(input)));
        const head = encode({
            alg: 'ES256', 
            typ: 'JWT', 
            kid: this.kid, 
        });
        const body = encode({
            iss: this.url,
            sub: clientId,
            sub_kind: 'client',
            kind: 'access_token',
            client_id: clientId,
            realm_id: this.realmId,
            realm_name: 'master',
            scope: 'global',
            iat: now,
            exp: now + (options.expiresIn ?? 600),
            jti: randomUUID(),
        });
        const signature = sign('sha256', Buffer.from(`${head}.${body}`), {
            key: options.key ?? this.keys.privateKey,
            dsaEncoding: 'ieee-p1363',
        });

        return `${head}.${body}.${toBase64URL(signature)}`;
    }

    /** End every wakeup stream, as a Hub restart does. */
    closeStreams(): void {
        for (const stream of this.streams.keys()) {
            stream.end();
        }

        this.streams.clear();
    }

    protected caller(request: IncomingMessage): string {
        const token = (request.headers.authorization ?? '').replace(/^Bearer /, '');

        try {
            return JSON.parse(new TextDecoder().decode(Uint8Array.fromBase64(token.split('.')[1]!, { alphabet: 'base64url' }))).sub;
        } catch {
            throw new FakeHTTPError(401, 'no valid token');
        }
    }

    protected requireNode(request: IncomingMessage): string {
        const clientId = this.caller(request);

        const isNode = this.nodes.some((node) => node.clientId === clientId);

        if (!isNode) {
            throw new FakeHTTPError(403, 'not a node client');
        }

        return clientId;
    }

    protected async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
        const url = new URL(request.url ?? '/', this.url);
        const route = `${request.method} ${url.pathname.replace(/\/+/g, '/')}`;
        const answer = (data: unknown, status = 200) => {
            response.writeHead(status, { 'content-type': 'application/json' });
            response.end(JSON.stringify(data));
        };

        if (route === 'POST /token') {
            const body = await readJSON(request);

            answer({
                access_token: this.createToken(body.client_id), 
                token_type: 'Bearer', 
                expires_in: 600, 
            });

            return;
        }

        if (route === `GET /realms/${this.realmId}/jwks/${this.kid}`) {
            answer({
                ...this.keys.publicKey.export({ format: 'jwk' }), 
                kid: this.kid, 
                alg: 'ES256', 
            });

            return;
        }

        if (route === `POST /permissions/${PermissionName.ANALYSIS_SELF_MESSAGE_BROKER_USE}/check`) {
            const body = await readJSON(request);

            if (body?.identity) {
                throw new FakeHTTPError(403, 'the caller may not check for another identity');
            }

            answer({ status: this.capable.has(this.caller(request)) ? 'success' : 'error' }, 202);

            return;
        }

        if (route === 'GET /analysis-nodes') {
            this.requireNode(request);
            answer({
                data: this.nodes.map(({ approvalStatus = 'approved', ...node }) => ({
                    id: randomUUID(),
                    approvalStatus,
                    node: { ...node, type: 'default' },
                })),
                meta: { total: this.nodes.length },
            });

            return;
        }

        if (route.startsWith('GET /analyses/')) {
            this.requireNode(request);

            const clientId = this.analyses.get(url.pathname.split('/')[2]!);

            if (!clientId) {
                throw new FakeHTTPError(404, 'no such analysis');
            }

            answer({ data: { clientId }, meta: {} });

            return;
        }

        const clientId = this.requireNode(request);

        if (route === 'POST /messages') {
            answer({ data: this.accept(clientId, await readJSON(request)) }, 202);
        } else if (route === 'POST /messages/ack') {
            const { ids } = await readJSON(request);

            this.mailbox = this.mailbox.filter((message) => message.recipientId !== clientId || !ids.includes(message.id));
            answer({ data: ids }, 202);
        } else if (route === 'GET /messages') {
            answer({ messages: await this.pull(clientId, url.searchParams, response) });
        } else if (route === 'GET /messages/stream') {
            this.streamsOpened += 1;
            this.streams.set(response, clientId);
            response.on('close', () => this.streams.delete(response));
            response.writeHead(200, { 'content-type': 'text/event-stream' });
            this.push(response, clientId);
        } else {
            throw new FakeHTTPError(404, `no route ${route}`);
        }
    }

    protected push(stream: ServerResponse, clientId: string): void {
        stream.write(`event: messagePending\ndata: ${JSON.stringify({ recipient: { type: 'client', id: clientId } })}\n\n`);
    }

    protected createMessageId(): string {
        return this.legacy ? randomUUID() : randomUUIDv7();
    }

    protected accept(senderId: string, input: SendMessageRequest): string[] {
        if (Buffer.byteLength(String(input.data)) > MAX_FIELD_BYTES || input.recipients.length > MAX_RECIPIENTS) {
            throw new FakeHTTPError(400, 'over a limit');
        }

        const messages = input.recipients.map((recipient) => ({
            id: this.createMessageId(),
            senderType: 'client',
            senderId,
            recipientType: recipient.type,
            recipientId: recipient.id,
            data: input.data,
            metadata: input.metadata,
            createdAt: new Date().toISOString(),
        }) as Message);

        this.mailbox.push(...messages);
        this.sent.push(...messages);

        for (const wake of this.waiting) {
            wake();
        }

        for (const [stream, clientId] of this.streams) {
            const isRecipient = messages.some((message) => message.recipientId === clientId);

            if (isRecipient) {
                this.push(stream, clientId);
            }
        }

        return messages.map((message) => message.id);
    }

    protected async pull(clientId: string, query: URLSearchParams, response: ServerResponse): Promise<Message[]> {
        const after = this.legacy ? '' : (query.get('after') ?? '');
        const find = () => {
            const messages = this.mailbox.filter((message) => message.recipientId === clientId && message.id > after);

            if (!this.legacy) {
                messages.sort((a, b) => (a.id < b.id ? -1 : 1));
            }

            return messages.slice(0, Math.min(Number(query.get('limit') ?? 50), MAX_PULL_LIMIT));
        };

        this.pulls += 1;

        const deadline = Date.now() + Number(query.get('wait') ?? 0);

        while (find().length === 0 && Date.now() < deadline && !response.destroyed) {
            await new Promise<void>((resolve) => {
                const timer = setTimeout(done, deadline - Date.now());
                const { waiting } = this;

                function done() {
                    clearTimeout(timer);
                    waiting.delete(done);
                    resolve();
                }

                waiting.add(done);
                response.once('close', done);
            });
        }

        return find();
    }
}
