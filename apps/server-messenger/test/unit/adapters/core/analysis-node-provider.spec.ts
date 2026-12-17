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
                        {
                            id: 'e1',
                            approvalStatus: 'approved',
                            node: NODE,
                        },
                        {
                            id: 'e2',
                            approvalStatus: null,
                            node: { ...NODE, id: 'n2' },
                        },
                        { id: 'e3', approvalStatus: 'approved' },
                    ],
                    meta: { total: 3 },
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

                return { data: [], meta: { total: 0 } };
            },
        });
        const provider = new AnalysisNodeProvider({ client });

        expect(await provider.list('made-up')).toEqual([]);
        expect(requests).toEqual([]);

        await provider.list(ANALYSIS_ID);
        expect(requests).toHaveLength(1);
    });

    it('reads every page', async () => {
        const entries = Array.from({ length: 120 }, (_, i) => ({
            id: `e${i}`,
            approvalStatus: 'approved',
            node: { ...NODE, id: `n${i}` },
        }));
        const urls: string[] = [];
        let served = 0;
        const client = createFakeClient({
            handlers: {
                'GET /analysis-nodes': ({ url }) => {
                    urls.push(decodeURIComponent(url));

                    const data = entries.slice(served, served + 50);

                    served += data.length;

                    return { data, meta: { total: entries.length } };
                },
            },
        });

        const nodes = await new AnalysisNodeProvider({ client }).list(ANALYSIS_ID);

        expect(nodes.map((node) => node.id)).toEqual(entries.map((entry) => entry.node.id));
        expect(urls.map((url) => /page\[offset]=\d+/.exec(url)?.[0])).toEqual([
            undefined,
            'page[offset]=50',
            'page[offset]=100',
        ]);
        expect(urls[0]).toContain('sort=createdAt');
    });

    it('rejects rather than answering an incomplete list', async () => {
        const entry = {
            id: 'e1',
            approvalStatus: 'approved',
            node: NODE,
        };
        const client = createFakeClient({ handlers: { 'GET /analysis-nodes': () => ({ data: [entry], meta: { total: 2 } }) } });

        await expect(new AnalysisNodeProvider({ client }).list(ANALYSIS_ID)).rejects.toThrow('1 of 2');
    });
});
