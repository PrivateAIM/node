/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { UnauthorizedError } from '@privateaim/errors';
import type { Client } from 'hapic';
import { isClientErrorWithStatusCode } from 'hapic';
import { LRUCache } from 'lru-cache';
import type { IPermissionCheckGateway } from '../../core/authz/index.ts';

/** A few seconds: bounds Hub load without letting a revoked grant linger. */
const DEFAULT_TTL_MS = 5_000;

const DEFAULT_MAX = 1_024;

type TokenPermissionGatewayContext = {
    /** Plain client of the Authup URL, without credentials of its own. */
    client: Pick<Client, 'post'>,
    /** result cache TTL; `<= 0` disables caching. Defaults to {@link DEFAULT_TTL_MS}. */
    cacheTtlMs?: number,
    cacheMax?: number
};

/**
 * Checks a permission with `POST /permissions/:name/check`, authenticated with the
 * **caller's own token** and without an `identity` in the body, so Authup evaluates the
 * caller itself and no grant of the node client is involved.
 *
 * Not `POST /authorization/check`: it lists only permissions reaching a target realm, and
 * the Hub grants the analysis capabilities with the realm scope `none`, so it would answer
 * an empty list for every analysis client.
 *
 * Answers are cached briefly per permission and token; in-flight checks are coalesced and
 * failures are not cached.
 */
export class TokenPermissionGateway implements IPermissionCheckGateway {
    protected client: Pick<Client, 'post'>;

    protected cache: LRUCache<string, Promise<boolean>> | undefined;

    constructor(ctx: TokenPermissionGatewayContext) {
        this.client = ctx.client;

        const ttl = ctx.cacheTtlMs ?? DEFAULT_TTL_MS;
        const max = Math.max(1, ctx.cacheMax ?? DEFAULT_MAX);

        // ttl <= 0 disables caching outright (an LRUCache with no ttl would cache forever).
        this.cache = ttl > 0 ? new LRUCache<string, Promise<boolean>>({ max, ttl }) : undefined;
    }

    holds(permission: string, token: string): Promise<boolean> {
        const { cache } = this;

        if (!cache) {
            return this.check(permission, token);
        }

        const key = `${permission}|${token}`;
        const cached = cache.get(key);

        if (cached) {
            return cached;
        }

        const pending = this.check(permission, token);

        cache.set(key, pending);
        pending.catch(() => {
            if (cache.peek(key) === pending) {
                cache.delete(key);
            }
        });

        return pending;
    }

    protected async check(permission: string, token: string): Promise<boolean> {
        try {
            const { data } = await this.client.post<{ status?: string }>(
                `permissions/${encodeURIComponent(permission)}/check`,
                {},
                { headers: { authorization: `Bearer ${token}` } },
            );

            return data?.status === 'success';
        } catch (error) {
            // the signature was valid, but Authup refuses the token (e.g. its session was revoked)
            if (isClientErrorWithStatusCode(error, 401)) {
                throw new UnauthorizedError('The token is not accepted by the identity provider.');
            }

            throw error;
        }
    }
}
