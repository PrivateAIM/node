/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { IPermissionProvider, PermissionGetOptions, PermissionPolicyBindingAggregated } from '@authup/access';
import { PermissionName } from '@privateaim/kit';
import type { IPermissionCheckGateway } from '../../core/authz/index.ts';

/** The permissions a route of this service asks for. */
const ENFORCED_PERMISSIONS: string[] = [PermissionName.ANALYSIS_SELF_MESSAGE_BROKER_USE];

/**
 * An `@authup/access` {@link IPermissionProvider} backed by an HTTP capability check.
 * Built per request around the caller's token; `findOne` delegates the decision to
 * Authup via the {@link IPermissionCheckGateway} and returns a binding with one **policy-less**
 * grant (unconditional once the engine evaluates it, realm reach `own` as before) on success, or `null` (deny).
 *
 * This plugs the engine's one extension seam so `useRequestPermissionEvaluator().evaluate()`
 * evaluates against Authup over HTTP instead of grants carried by the token.
 *
 * Only {@link ENFORCED_PERMISSIONS} are asked for, any other permission is denied without a
 * request: the rate limiter of the HTTP kit evaluates every permission name of the Hub to
 * recognize service clients, which would be one request to Authup per name and caller.
 */
export class HttpPermissionProvider implements IPermissionProvider {
    protected gateway: IPermissionCheckGateway;

    protected token: string;

    constructor(gateway: IPermissionCheckGateway, token: string) {
        this.gateway = gateway;
        this.token = token;
    }

    async findOne(criteria: PermissionGetOptions): Promise<PermissionPolicyBindingAggregated | null> {
        if (!ENFORCED_PERMISSIONS.includes(criteria.name)) {
            return null;
        }

        const granted = await this.gateway.holds(criteria.name, this.token);

        if (!granted) {
            return null;
        }

        return {
            permission: { name: criteria.name },
            grants: [{ realmScope: 'own' }],
        };
    }
}
