/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { Client } from '@authup/core-http-kit';
import { PermissionName } from '@privateaim/kit';
import {
    mountAuthorizationMiddleware,
    mountErrorMiddleware,
    useRequestIdentity,
    useRequestPermissionEvaluator,
} from '@privateaim/server-http-kit';
import { App, defineCoreHandler } from 'routup';
import { describe, expect, it } from 'vitest';
import {
    withoutAuthorizationCatalog,
    withoutIntrospectionPermissions,
} from '../../../../src/adapters/http/middleware/authorization.ts';
import { mountPermissionChecker } from '../../../../src/adapters/http/middleware/permission-checker.ts';
import type { AuthorizationMiddlewareTokenVerifier } from '../../../../src/adapters/http/middleware/types.ts';
import { FakePermissionCheckGateway } from '../authz/fake-permission-gateway.ts';

/**
 * A verifier answering a `global`-scope client token that carries introspection grants:
 * the case where an empty catalog alone would fail evaluator construction.
 */
const verifier: AuthorizationMiddlewareTokenVerifier = {
    verify: async () => ({
        sub: 'client-analysis',
        sub_kind: 'client',
        realm_id: 'realm-1',
        realm_name: 'master',
        scope: 'global',
        permissions: [{ name: PermissionName.ANALYSIS_SELF_MESSAGE_BROKER_USE, realm_id: 'realm-1' }],
    }),
};

/**
 * A real Authup client pointing at a closed port: reading the authorization catalog
 * fails, as it does for a node client without catalog read access.
 */
function createUnreachableClient() {
    return new Client({ baseURL: 'http://127.0.0.1:1/' });
}

function createApp(options: { shim: boolean }) {
    const gateway = new FakePermissionCheckGateway();
    const client = createUnreachableClient();
    const app = new App();

    mountAuthorizationMiddleware(app, {
        authupClient: options.shim ? withoutAuthorizationCatalog(client) : client,
        tokenVerifier: options.shim ? withoutIntrospectionPermissions(verifier) : verifier,
    });
    mountPermissionChecker(app, gateway);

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

describe('adapters/http/middleware/authorization', () => {
    it('fails every authenticated request without the shim when the catalog is unreadable', async () => {
        const { app, gateway } = createApp({ shim: false });

        const response = await request(app);

        expect(response.status).not.toBe(200);
        expect(gateway.calls).toHaveLength(0);
    });

    it('authenticates without reading the catalog and evaluates the capability over HTTP', async () => {
        const { app, gateway } = createApp({ shim: true });

        const response = await request(app);

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ id: 'client-analysis' });
        expect(gateway.calls.map((call) => call.permission))
            .toEqual([PermissionName.ANALYSIS_SELF_MESSAGE_BROKER_USE]);
    });

    it('still denies when the HTTP capability check denies', async () => {
        const { app, gateway } = createApp({ shim: true });

        gateway.result = false;

        const response = await request(app);

        expect(response.status).toBe(403);
    });

    it('drops only the introspection grants from the verified token data', async () => {
        const data = await withoutIntrospectionPermissions(verifier).verify('a.b.c');

        expect(data.permissions).toEqual([]);
        expect(data.sub).toBe('client-analysis');
        expect(data.scope).toBe('global');
    });

    it('answers an empty catalog and keeps the rest of the client', async () => {
        const client = createUnreachableClient();
        const shim = withoutAuthorizationCatalog(client);

        await expect(shim.authorization.get()).resolves.toEqual({ policies: {}, permissions: [] });
        expect(shim.permission).toBe(client.permission);
    });
});
