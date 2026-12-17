/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { AnalysisParticipant, IParticipantResolver } from '../../../../src/core/analysis/index.ts';

/** In-memory `IParticipantResolver` returning configurable participants per analysis. */
export class FakeParticipantResolver implements IParticipantResolver {
    participantsByAnalysis = new Map<string, AnalysisParticipant[]>();

    selfByAnalysis = new Map<string, AnalysisParticipant>();

    /** what the cache still answers; a lookup with `refresh` ignores and clears it */
    outdatedByAnalysis = new Map<string, AnalysisParticipant[]>();

    /** the analysis of every lookup with `refresh` */
    refreshes: string[] = [];

    /** when set, every lookup rejects with it */
    error: Error | undefined;

    resolve = async (analysisId: string, options: { refresh?: boolean } = {}): Promise<AnalysisParticipant[]> => {
        if (this.error) {
            throw this.error;
        }

        if (options.refresh) {
            this.refreshes.push(analysisId);
            this.outdatedByAnalysis.delete(analysisId);
        }

        return this.outdatedByAnalysis.get(analysisId) ?? this.participantsByAnalysis.get(analysisId) ?? [];
    };

    resolveSelf = async (analysisId: string): Promise<AnalysisParticipant | undefined> => this.selfByAnalysis.get(analysisId);
}
