/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { mountErrorMiddleware } from '@privateaim/server-http-kit';
import { App, defineCoreHandler } from 'routup';
import { describe, expect, it } from 'vitest';
import { assertClientOwnsAnalysis } from '../../../src/core/analysis/index.ts';
import { dispatchAnalysisMessage } from '../../../src/core/messaging/index.ts';
import { FakeAnalysisClientLookup } from '../core/analysis/fake-analysis-client-lookup.ts';
import { FakeCryptoService } from '../core/messaging/fake-crypto-service.ts';
import { FakeHubClient } from '../core/messaging/fake-hub-client.ts';
import { FakeParticipantResolver } from '../core/messaging/fake-participant-resolver.ts';

function createApp(): App {
    const app = new App();

    app.get('/forbidden', defineCoreHandler(async () => {
        await assertClientOwnsAnalysis(new FakeAnalysisClientLookup(), 'a1', 'other-client');
    }));

    app.get('/bad-request', defineCoreHandler(async () => {
        const resolver = new FakeParticipantResolver();

        resolver.participantsByAnalysis.set('a1', []);

        await dispatchAnalysisMessage(
            {
                resolver,
                crypto: new FakeCryptoService(),
                hub: new FakeHubClient(),
            },
            {
                analysisId: 'a1',
                recipientNodeIds: ['node-x'],
                data: 'payload',
            },
        );
    }));

    mountErrorMiddleware(app);

    return app;
}

describe('http/error-response', () => {
    it('answers a core permission failure with the pinned status and body', async () => {
        const response = await createApp().fetch(new Request('http://localhost/forbidden'));

        expect(response.status).toBe(403);
        expect(await response.json()).toEqual({
            statusCode: 403,
            code: 'permission_denied',
            issues: [],
            message: 'The caller does not belong to this analysis.',
        });
    });

    it('answers a core bad request with the pinned status and body', async () => {
        const response = await createApp().fetch(new Request('http://localhost/bad-request'));

        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({
            statusCode: 400,
            code: 'bad_request',
            issues: [],
            message: '\'node-x\' is not a participant of this analysis.',
        });
    });
});
