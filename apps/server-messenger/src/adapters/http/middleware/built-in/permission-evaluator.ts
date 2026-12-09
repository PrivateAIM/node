/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { PermissionEvaluator } from '@authup/access';
import { UnauthorizedError } from '@privateaim/errors';
import type { AuthorizationMiddlewarePermissionEvaluatorFactory } from '@privateaim/server-http-kit';
import type { CallerIdentity, IPermissionCheckGateway } from '../../../../core/authz/index.ts';
import { HttpPermissionProvider } from '../../../authz/index.ts';

/**
 * Builds the per-request permission evaluator of the authorization middleware: it evaluates
 * against Authup over HTTP (via {@link HttpPermissionProvider}), never against the token's
 * introspection grants or Authup's authorization catalog.
 */
export function createPermissionEvaluatorFactory(
    gateway: IPermissionCheckGateway,
): AuthorizationMiddlewarePermissionEvaluatorFactory {
    return (data) => {
        // fail closed: without a subject and its kind there is no caller to ask about
        if (!data.sub || !data.sub_kind) {
            throw new UnauthorizedError('The token carries no subject.');
        }

        const caller: CallerIdentity = {
            id: data.sub,
            type: data.sub_kind,
            clientId: data.sub_kind === 'client' ? data.sub : null,
            realmId: data.realm_id,
            realmName: data.realm_name,
        };

        return new PermissionEvaluator({
            provider: new HttpPermissionProvider(gateway, caller),
            realmId: caller.realmId,
            clientId: caller.clientId,
        });
    };
}
