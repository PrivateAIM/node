/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { ICoreClient } from '@privateaim/core-http-kit';
import type { CoreNode, IAnalysisNodeProvider } from '../../core/analysis/index.ts';

const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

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

        const { data } = await this.client.analysisNode.getMany({
            filters: { analysisId },
            relations: ['node'],
        });

        const nodes: CoreNode[] = [];

        for (const { node, approvalStatus } of data) {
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
}
