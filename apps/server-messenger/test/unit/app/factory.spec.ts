/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Envix } from 'envix';
import { ModuleStatus } from 'orkos';
import { describe, expect, it } from 'vitest';
import { createApplication } from '../../../src/app/factory.ts';
import { ConfigModule } from '../../../src/app/modules/config/index.ts';
import { readConfig } from '../../../src/app/modules/config/read.ts';

describe('app/factory', () => {
    it('sets up and tears down every module under the test environment', async () => {
        const directory = await mkdtemp(path.join(tmpdir(), 'messenger-'));
        const env: Record<string, string> = {
            NODE_ENV: 'test', 
            PORT: '0', 
            WRITABLE_DIRECTORY_PATH: directory, 
        };
        const config = await readConfig(new Envix({ read: (key) => env[key] }));

        const app = createApplication({ config: new ConfigModule(config) });

        await app.setup();

        try {
            for (const [name, status] of app.getStatus()) {
                expect(status, name).toEqual(ModuleStatus.Ready);
            }
        } finally {
            await app.teardown();
            await rm(directory, { recursive: true });
        }

        for (const [name, status] of app.getStatus()) {
            expect(status, name).toEqual(ModuleStatus.TornDown);
        }
    });
});
