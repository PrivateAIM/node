/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

// Upstream: PrivateAIM/hub#2131 (local shim until mountAuthorizationMiddleware accepts an evaluator)

import type { AuthorizationMiddlewareClient, AuthorizationMiddlewareTokenVerifier } from './types.ts';

/**
 * The authorization middleware builds a per-request evaluator from Authup's authorization
 * catalog (`GET /authorization`) and the token's introspection grants, and awaits it before
 * it sets the identity. The messenger replaces that evaluator with its HTTP-backed one
 * (`mountPermissionChecker`), so the catalog is never consulted: answer an empty one instead
 * of requiring the node client to hold catalog read access. The client is used for nothing
 * else by the middleware.
 */
export function withoutAuthorizationCatalog(client: AuthorizationMiddlewareClient): AuthorizationMiddlewareClient {
    const authorization: AuthorizationMiddlewareClient['authorization'] = Object.create(client.authorization);

    authorization.get = async () => ({ policies: {}, permissions: [] });

    const shim: AuthorizationMiddlewareClient = Object.create(client);

    Object.defineProperty(shim, 'authorization', { value: authorization });

    return shim;
}

/**
 * Drop the introspection grants from verified token data. With an empty catalog they would
 * fail evaluator construction (the catalog does not define their permissions), and the
 * messenger never evaluates them: capabilities are checked against Authup over HTTP.
 */
export function withoutIntrospectionPermissions(
    verifier: AuthorizationMiddlewareTokenVerifier,
): AuthorizationMiddlewareTokenVerifier {
    return {
        async verify(token, options) {
            const data = await verifier.verify(token, options);

            return { ...data, permissions: [] };
        },
    };
}
