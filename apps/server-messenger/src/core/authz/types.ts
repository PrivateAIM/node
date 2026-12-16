/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

/**
 * Asks Authup whether the bearer of a token holds a named permission. The caller is named
 * by its own token, never by an identity the node vouches for: checking for someone else
 * needs a grant the node client does not have.
 */
export interface IPermissionCheckGateway {
    holds(permission: string, token: string): Promise<boolean>;
}
