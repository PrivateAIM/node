/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { PermissionEvaluator } from '@authup/access';
import { extractBearerToken } from '@authup/server-adapter-kit';
import { UnauthorizedError } from '@privateaim/errors';
import type { AuthorizationMiddlewarePermissionEvaluatorFactory } from '@privateaim/server-http-kit';
import type { IPermissionCheckGateway } from '../../../../core/authz/index.ts';
import { HttpPermissionProvider } from '../../../authz/index.ts';

/**
 * Builds the per-request permission evaluator of the authorization middleware: it evaluates
 * against Authup over HTTP with the caller's own token (via {@link HttpPermissionProvider}),
 * never against grants carried by the token or Authup's authorization catalog.
 */
export function createPermissionEvaluatorFactory(
    gateway: IPermissionCheckGateway,
): AuthorizationMiddlewarePermissionEvaluatorFactory {
    return (data, event) => {
        // fail closed: without a subject and its kind there is no caller to ask about
        if (!data.sub || !data.sub_kind) {
            throw new UnauthorizedError('The token carries no subject.');
        }

        const token = extractBearerToken(event.request.headers.get('authorization') ?? undefined);

        if (!token) {
            throw new UnauthorizedError('The request carries no bearer token.');
        }

        return new PermissionEvaluator({
            provider: new HttpPermissionProvider(gateway, token),
            realmId: data.realm_id,
            clientId: data.sub_kind === 'client' ? data.sub : null,
        });
    };
}
