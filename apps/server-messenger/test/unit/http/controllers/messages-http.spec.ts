/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { IPermissionEvaluator } from '@authup/access';
import { basic } from '@routup/basic';
import type { RequestIdentity } from '@privateaim/server-http-kit';
import { mountDecoratorsMiddleware, mountErrorMiddleware, setRequestEnv } from '@privateaim/server-http-kit';
import { App, defineCoreHandler } from 'routup';
import { describe, expect, it } from 'vitest';
import { AnalysisMessageController } from '../../../../src/adapters/http/controllers/messages/index.ts';
import type { AnalysisParticipant } from '../../../../src/core/analysis/index.ts';
import type { IDeliveryService } from '../../../../src/core/delivery/index.ts';
import { MESSAGE_MAX_BYTES } from '../../../../src/core/messaging/index.ts';
import { FakeAnalysisClientLookup } from '../../core/analysis/fake-analysis-client-lookup.ts';
import { FakeCryptoService } from '../../core/messaging/fake-crypto-service.ts';
import { FakeHubClient } from '../../core/messaging/fake-hub-client.ts';
import { FakeParticipantResolver } from '../../core/messaging/fake-participant-resolver.ts';

const SELF: AnalysisParticipant = {
    nodeId: 'node-self',
    nodeType: 'aggregator',
    clientId: 'client-self',
    publicKey: 'pk-self',
    approvalStatus: 'approved',
};

const NODE_B: AnalysisParticipant = {
    nodeId: 'node-b',
    nodeType: 'default',
    clientId: 'client-b',
    publicKey: 'pk-b',
    approvalStatus: 'approved',
};

/** The analysis owner: `FakeAnalysisClientLookup` maps analysis `a1` to `client-analysis`. */
const OWNER: RequestIdentity = {
    id: 'client-analysis',
    type: 'client',
    realmId: 'realm-1',
    realmName: 'master',
};

const noopDelivery: IDeliveryService = {
    register: async () => {},
    unregister: async () => {},
    unregisterAll: async () => {},
    getStoppedAt: async () => undefined,
    list: async () => [],
    deliver: async () => {},
};

const allowAll: IPermissionEvaluator = {
    evaluate: async () => {},
    evaluateOneOf: async () => {},
    preEvaluate: async () => {},
    preEvaluateOneOf: async () => {},
    compile: async () => {
        throw new Error('not used');
    },
};

/**
 * Serve the controller through routup (body parser, decorators, error middleware) with
 * the analysis owner as identity and an allowing evaluator, so the status codes and
 * media-type checks the decorators declare are seen as a client sees them.
 */
function setup() {
    const resolver = new FakeParticipantResolver();
    const hub = new FakeHubClient();

    resolver.participantsByAnalysis.set('a1', [SELF, NODE_B]);
    resolver.selfByAnalysis.set('a1', SELF);

    const controller = new AnalysisMessageController({
        delivery: noopDelivery,
        resolver,
        analyses: new FakeAnalysisClientLookup(),
        crypto: new FakeCryptoService(),
        hub,
    });

    const app = new App();

    app.use(basic());
    app.use(defineCoreHandler((event) => {
        setRequestEnv(event, 'identity', OWNER);
        setRequestEnv(event, 'permissionEvaluator', allowAll);

        return event.next();
    }));

    mountDecoratorsMiddleware(app, { controllers: [controller] });
    mountErrorMiddleware(app);

    return { app, hub };
}

describe('adapters/http/controllers/messages (HTTP)', () => {
    it('answers a send with 202 and an empty body', async () => {
        const { app, hub } = setup();

        const response = await app.fetch(new Request('http://localhost/analyses/a1/messages', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ recipients: ['node-b'], message: { hello: 'world' } }),
        }));

        expect(response.status).toBe(202);
        expect(await response.text()).toBe('');
        expect(hub.sends).toHaveLength(1);
    });

    it('answers a broadcast with 202', async () => {
        const { app, hub } = setup();

        const response = await app.fetch(new Request('http://localhost/analyses/a1/messages/broadcast', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ message: { ping: true } }),
        }));

        expect(response.status).toBe(202);
        expect(hub.sends).toHaveLength(1);
    });

    it('refuses a message the Hub would reject with 413 and sends nothing', async () => {
        const { app, hub } = setup();
        const send = (length: number) => app.fetch(new Request('http://localhost/analyses/a1/messages/broadcast', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            // the JSON string adds two quotes
            body: JSON.stringify({ message: 'x'.repeat(length - 2) }),
        }));

        expect((await send(MESSAGE_MAX_BYTES + 1)).status).toBe(413);
        expect(hub.sends).toHaveLength(0);
        expect((await send(MESSAGE_MAX_BYTES)).status).toBe(202);
    });

    it('refuses a body that is not JSON with 415 and sends nothing', async () => {
        const { app, hub } = setup();

        const response = await app.fetch(new Request('http://localhost/analyses/a1/messages', {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: 'recipients=node-b&message=hello',
        }));

        expect(response.status).toBe(415);
        expect(hub.sends).toHaveLength(0);
    });

    it('serves a bodiless GET without a content type', async () => {
        const { app } = setup();

        const response = await app.fetch(new Request('http://localhost/analyses/a1/participants'));

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual([
            { nodeId: 'node-self', nodeType: 'aggregator' },
            { nodeId: 'node-b', nodeType: 'default' },
        ]);
    });
});
