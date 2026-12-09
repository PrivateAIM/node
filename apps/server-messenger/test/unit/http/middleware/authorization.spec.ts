/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { Client } from '@authup/core-http-kit';
import { PermissionName } from '@privateaim/kit';
import type { AuthorizationMiddlewareRegistrationOptions } from '@privateaim/server-http-kit';
import {
    mountAuthorizationMiddleware,
    mountErrorMiddleware,
    useRequestIdentity,
    useRequestPermissionEvaluator,
} from '@privateaim/server-http-kit';
import { App, defineCoreHandler } from 'routup';
import { describe, expect, it } from 'vitest';
import { createPermissionEvaluatorFactory } from '../../../../src/adapters/http/middleware/index.ts';
import { FakePermissionCheckGateway } from '../../adapters/authz/fake-permission-gateway.ts';

type TokenVerifier = AuthorizationMiddlewareRegistrationOptions['tokenVerifier'];

/**
 * A verifier answering a token whose introspection data carries the capability among its
 * grants: the evaluator must ignore them and ask the gateway.
 */
function createVerifier(subKind: 'client' | 'user', subject: string | null = 'subject-1'): TokenVerifier {
    return {
        verify: async () => ({
            sub: subject ?? undefined,
            sub_kind: subKind,
            realm_id: 'realm-1',
            realm_name: 'master',
            scope: 'global',
            permissions: [{ name: PermissionName.ANALYSIS_SELF_MESSAGE_BROKER_USE, realm_id: 'realm-1' }],
        }),
    };
}

/**
 * A real Authup client whose catalog read fails and is counted, as it does for a node
 * client without catalog read access.
 */
function createUnreadableCatalogClient() {
    const client = new Client({ baseURL: 'http://127.0.0.1:1/' });
    const state = { catalogReads: 0 };

    client.authorization.get = async () => {
        state.catalogReads += 1;

        throw new Error('catalog is not readable');
    };

    return { client, state };
}

function createApp(subKind: 'client' | 'user' = 'client', subject: string | null = 'subject-1') {
    const gateway = new FakePermissionCheckGateway();
    const { client, state } = createUnreadableCatalogClient();
    const app = new App();

    mountAuthorizationMiddleware(app, {
        authupClient: client,
        tokenVerifier: createVerifier(subKind, subject),
        permissionEvaluator: createPermissionEvaluatorFactory(gateway),
    });

    app.get('/check', defineCoreHandler(async (event) => {
        await useRequestPermissionEvaluator(event)
            .evaluate({ name: PermissionName.ANALYSIS_SELF_MESSAGE_BROKER_USE });

        return { id: useRequestIdentity(event)?.id };
    }));

    mountErrorMiddleware(app);

    return {
        app,
        gateway,
        state,
    };
}

function createFactoryOnlyApp() {
    const gateway = new FakePermissionCheckGateway();
    const app = new App();

    // as in production: no Authup client, the factory alone decides capabilities
    mountAuthorizationMiddleware(app, {
        tokenVerifier: createVerifier('client'),
        permissionEvaluator: createPermissionEvaluatorFactory(gateway),
    });

    app.get('/check', defineCoreHandler(async (event) => {
        await useRequestPermissionEvaluator(event)
            .evaluate({ name: PermissionName.ANALYSIS_SELF_MESSAGE_BROKER_USE });

        return { id: useRequestIdentity(event)?.id };
    }));

    mountErrorMiddleware(app);

    return { app, gateway };
}

function request(app: App) {
    return app.fetch(new Request('http://localhost/check', { headers: { authorization: 'Bearer a.b.c' } }));
}

describe('adapters/http/middleware/built-in/permission-evaluator', () => {
    it('authenticates without reading the catalog and evaluates the capability over HTTP', async () => {
        const {
            app,
            gateway,
            state,
        } = createApp();

        const response = await request(app);

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ id: 'subject-1' });
        expect(state.catalogReads).toBe(0);
        expect(gateway.calls.map((call) => call.permission))
            .toEqual([PermissionName.ANALYSIS_SELF_MESSAGE_BROKER_USE]);
    });

    it('denies when the HTTP check denies, although the token data carries the grant', async () => {
        const { app, gateway } = createApp();

        gateway.result = false;

        const response = await request(app);

        expect(response.status).toBe(403);
    });

    it('asks the gateway about a client caller with its client id', async () => {
        const { app, gateway } = createApp();

        await request(app);

        expect(gateway.calls.map((call) => call.identity)).toEqual([{
            id: 'subject-1',
            type: 'client',
            clientId: 'subject-1',
            realmId: 'realm-1',
            realmName: 'master',
        }]);
    });

    it('asks the gateway about a user caller without a client id', async () => {
        const { app, gateway } = createApp('user');

        await request(app);

        expect(gateway.calls.map((call) => call.identity)).toEqual([{
            id: 'subject-1',
            type: 'user',
            clientId: null,
            realmId: 'realm-1',
            realmName: 'master',
        }]);
    });

    it('authenticates without an Authup client and lets the gateway decide the capability', async () => {
        const { app, gateway } = createFactoryOnlyApp();

        const allowed = await request(app);

        expect(allowed.status).toBe(200);
        expect(await allowed.json()).toEqual({ id: 'subject-1' });

        gateway.result = false;

        const denied = await request(app);

        expect(denied.status).toBe(403);
        expect(gateway.calls).toHaveLength(2);
    });

    it('refuses token data without a subject and asks the gateway nothing', async () => {
        const { app, gateway } = createApp('client', null);

        const response = await request(app);

        expect(response.status).toBe(401);
        expect(gateway.calls).toHaveLength(0);
    });
});
