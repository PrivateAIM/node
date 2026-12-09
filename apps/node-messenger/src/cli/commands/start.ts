/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { createHealthShutdownHook, startApplication } from '@privateaim/server-kit';
import { defineCommand } from 'citty';
import { createApplication } from '../../app/index.ts';

export function defineCLIStartCommand() {
    return defineCommand({
        meta: { name: 'start' },
        async setup() {
            const app = createApplication();

            // On SIGINT/SIGTERM: GET /readyz answers 503, the listener keeps serving for
            // SHUTDOWN_DELAY seconds, then every module tears down (bounded to 30 s).
            await startApplication(app, { onSignal: createHealthShutdownHook(app.container) });
        },
    });
}
