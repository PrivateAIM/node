/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { ICoreClient } from '@privateaim/core-http-kit';
import type { CoreNode, IAnalysisNodeProvider } from '../../core/analysis/index.ts';

const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

/** The most server-core answers at once. */
const PAGE_LIMIT = 50;

type AnalysisNode = Awaited<ReturnType<ICoreClient['analysisNode']['getMany']>>['data'][number];

/** Lists the nodes of an analysis through server-core's analysis-node API. */
export class AnalysisNodeProvider implements IAnalysisNodeProvider {
    protected client: Pick<ICoreClient, 'analysisNode'>;

    constructor(ctx: { client: Pick<ICoreClient, 'analysisNode'> }) {
        this.client = ctx.client;
    }

    async list(analysisId: string): Promise<CoreNode[]> {
        // The id of an inbound message is chosen by its sender. server-core answers 400 to a
        // malformed one, which callers could not tell from an outage.
        if (!UUID.test(analysisId)) {
            return [];
        }

        const nodes: CoreNode[] = [];

        for (const { node, approvalStatus } of await this.read(analysisId)) {
            // typed non-null, but server-core may omit the relation
            if (!node) {
                continue;
            }

            nodes.push({
                id: node.id,
                type: node.type,
                clientId: node.clientId,
                publicKey: node.publicKey,
                approvalStatus,
            });
        }

        return nodes;
    }

    /** Every page. A missing entry would read as "not a participant" and cost its messages. */
    protected async read(analysisId: string): Promise<AnalysisNode[]> {
        const entries = new Map<string, AnalysisNode>();
        let offset = 0;

        while (true) {
            const { data, meta } = await this.client.analysisNode.getMany({
                filters: { analysisId },
                relations: ['node'],
                sort: ['createdAt'],
                pagination: { limit: PAGE_LIMIT, offset },
            });

            for (const entry of data) {
                entries.set(entry.id, entry);
            }

            offset += data.length;

            if (data.length > 0 && offset < meta.total) {
                continue;
            }

            // rows created at the same time may change places between two pages
            if (entries.size < meta.total) {
                throw new Error(`server-core listed ${entries.size} of ${meta.total} nodes of an analysis`);
            }

            return entries.values().toArray();
        }
    }
}
