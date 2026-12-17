/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { describe, expect, it } from 'vitest';
import { createFakeClient } from '@privateaim/core-http-kit/testing';
import { AnalysisNodeProvider } from '../../../../src/adapters/core/index.ts';

const ANALYSIS_ID = '0197f3a0-5b1e-7c3d-8a4f-1b2c3d4e5f60';
const NODE = {
    id: 'n1',
    type: 'default',
    clientId: 'c1',
    publicKey: 'pk1',
};

describe('adapters/core/analysis-node-provider', () => {
    it('lists the nodes with their approval and drops an entry without one', async () => {
        const client = createFakeClient({
            handlers: {
                'GET /analysis-nodes': () => ({
                    data: [
                        { approvalStatus: 'approved', node: NODE },
                        { approvalStatus: null, node: { ...NODE, id: 'n2' } },
                        { approvalStatus: 'approved' },
                    ],
                    meta: {},
                }),
            },
        });

        expect(await new AnalysisNodeProvider({ client }).list(ANALYSIS_ID)).toEqual([
            { ...NODE, approvalStatus: 'approved' },
            {
                ...NODE, 
                id: 'n2', 
                approvalStatus: null, 
            },
        ]);
    });

    it('answers no nodes for a malformed analysis id without asking server-core', async () => {
        const requests: string[] = [];
        const client = createFakeClient({
            fallback: ({ url }) => {
                requests.push(url);

                return { data: [], meta: {} };
            },
        });
        const provider = new AnalysisNodeProvider({ client });

        expect(await provider.list('made-up')).toEqual([]);
        expect(requests).toEqual([]);

        await provider.list(ANALYSIS_ID);
        expect(requests).toHaveLength(1);
    });
});
