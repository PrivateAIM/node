/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { isUUID } from '@authup/kit';
import type { ICoreClient } from '@privateaim/core-http-kit';
import type { AnalysisNode } from '@privateaim/core-kit';
import type { CoreNode, IAnalysisNodeProvider } from '../../core/analysis/index.ts';

/** The most server-core answers at once. */
const PAGE_LIMIT = 50;

/** Lists the nodes of an analysis through server-core's analysis-node API. */
export class AnalysisNodeProvider implements IAnalysisNodeProvider {
    protected client: Pick<ICoreClient, 'analysisNode'>;

    constructor(ctx: { client: Pick<ICoreClient, 'analysisNode'> }) {
        this.client = ctx.client;
    }

    async list(analysisId: string): Promise<CoreNode[]> {
        // The id of an inbound message is chosen by its sender. server-core answers 400 to a
        // malformed one, which callers could not tell from an outage.
        if (!isUUID(analysisId)) {
            return [];
        }

        const nodes: CoreNode[] = [];

        for await (const { node, approvalStatus } of this.read(analysisId)) {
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

    /**
     * The entries of every page. Throws at the end when some are missing: each would read as
     * "not a participant" and cost its messages.
     */
    protected async* read(analysisId: string): AsyncGenerator<AnalysisNode> {
        const seen = new Set<string>();
        let offset = 0;
        let total: number;

        do {
            const { data, meta } = await this.client.analysisNode.getMany({
                filters: { analysisId },
                relations: ['node'],
                sort: ['createdAt'],
                pagination: { limit: PAGE_LIMIT, offset },
            });

            total = meta.total;

            if (data.length === 0) {
                break;
            }

            for (const entry of data) {
                // rows created at the same time may change places between two pages
                if (!seen.has(entry.id)) {
                    seen.add(entry.id);

                    yield entry;
                }
            }

            offset += data.length;
        } while (offset < total);

        if (seen.size < total) {
            throw new Error(`server-core listed ${seen.size} of ${total} nodes of an analysis`);
        }
    }
}
