/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { AnalysisNodeApprovalStatus } from '@privateaim/core-kit';

/** A node participating in an analysis, addressable on the Hub by its node client. */
export type AnalysisParticipant = {
    nodeId: string,
    nodeType: string,
    clientId: string,
    /** the node's ECDH public key (hex-encoded SPKI PEM) for node-to-node E2E crypto */
    publicKey: string,
    /** `null` while the node has not decided */
    approvalStatus: `${AnalysisNodeApprovalStatus}` | null
};

/** What the messenger reads of an analysis-node: its `Node` and the approval. */
export type CoreNode = {
    id: string,
    type: string,
    clientId: string | null,
    publicKey: string | null,
    /** `null` while the node has not decided */
    approvalStatus: `${AnalysisNodeApprovalStatus}` | null
};

/**
 * Lists the nodes participating in an analysis — server-core's analysis-node
 * relation with the `node` included. Declared as a narrow port so the resolver can
 * be tested with a fake; the live implementation (in `app/modules/core-client`)
 * wraps `@privateaim/core-http-kit`'s `analysisNode.getMany`.
 */
export interface IAnalysisNodeProvider {
    list(analysisId: string): Promise<CoreNode[]>;
}

/**
 * Resolves the Authup client id that owns an analysis (server-core), used to bind
 * a caller to its analysis. Narrow port; the live implementation wraps
 * `@privateaim/core-http-kit`'s `analysis.getOne`.
 */
export interface IAnalysisClientLookup {
    getClientId(analysisId: string): Promise<string | null>;
}

/**
 * Resolves which node-clients participate in an analysis, via server-core's
 * existing analysis-node API. Cacheable; kept off the Hub's hot path.
 */
export interface IParticipantResolver {
    /** `notBefore` (from `performance.now()`) asks server-core again unless the cached answer is newer. */
    resolve(analysisId: string, options?: { notBefore?: number }): Promise<AnalysisParticipant[]>;

    resolveSelf(analysisId: string): Promise<AnalysisParticipant | undefined>;
}
