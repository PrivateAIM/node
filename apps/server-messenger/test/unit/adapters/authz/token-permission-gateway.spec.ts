/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { isUnauthorizedError } from '@privateaim/errors';
import { Client } from 'hapic';
import { describe, expect, it } from 'vitest';
import { TokenPermissionGateway } from '../../../../src/adapters/authz/index.ts';

type RecordedRequest = {
    url: string, 
    authorization: string | null, 
    body: unknown 
};

/** The real HTTP client over a transport answering in memory. */
function setup(options: { cacheTtlMs?: number } = {}) {
    const requests: RecordedRequest[] = [];
    const answer = { status: 202, body: { status: 'success' } as Record<string, unknown> };

    const client = new Client({
        baseURL: 'http://authup/',
        transport: {
            dispatch: async (request) => {
                requests.push({
                    url: String(request.url),
                    authorization: new Headers(request.headers as HeadersInit).get('authorization'),
                    body: JSON.parse(String(request.body)),
                });

                return Response.json(answer.body, { status: answer.status });
            },
        },
    });

    return {
        gateway: new TokenPermissionGateway({ client, ...options }), 
        requests, 
        answer, 
    };
}

describe('adapters/authz/token-permission-gateway', () => {
    it('checks as the caller: its token, and no identity in the body', async () => {
        const { gateway, requests } = setup();

        expect(await gateway.holds('some_permission', 'a.b.c')).toBe(true);
        expect(requests).toEqual([{
            url: 'http://authup/permissions/some_permission/check',
            authorization: 'Bearer a.b.c',
            body: {},
        }]);
    });

    it('denies when Authup does not answer success', async () => {
        const { gateway, answer } = setup();

        answer.body = { status: 'error', data: { message: 'denied' } };

        expect(await gateway.holds('some_permission', 'a.b.c')).toBe(false);
    });

    it('caches an answer per token', async () => {
        const {
            gateway, 
            answer, 
            requests, 
        } = setup();

        await gateway.holds('some_permission', 'a.b.c');
        answer.body = { status: 'error' };

        expect(await gateway.holds('some_permission', 'a.b.c')).toBe(true);
        expect(await gateway.holds('some_permission', 'other.b.c')).toBe(false);
        expect(requests).toHaveLength(2);
    });

    it('reports an outage as an error and asks again afterwards', async () => {
        const { gateway, answer } = setup();

        answer.status = 503;
        await expect(gateway.holds('some_permission', 'a.b.c')).rejects.toThrow();

        answer.status = 202;
        expect(await gateway.holds('some_permission', 'a.b.c')).toBe(true);
    });

    it('answers 401 for a token Authup refuses', async () => {
        const { gateway, answer } = setup();

        answer.status = 401;

        await expect(gateway.holds('some_permission', 'a.b.c')).rejects.toSatisfy(isUnauthorizedError);
    });
});
