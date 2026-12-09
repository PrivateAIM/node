/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { Envix } from 'envix';
import { describe, expect, it } from 'vitest';
import { readConfig } from '../../../src/app/modules/config/read.ts';

function source(record: Record<string, string>): Envix {
    return new Envix({ read: (key) => record[key] });
}

describe('app/config', () => {
    it('applies defaults for an empty input', async () => {
        const config = await readConfig(source({}));

        expect(config.port).toBe(3000);
        expect(config.trustProxy).toBe(true);
        expect(config.shutdownDelay).toBe(0);
        expect(config.realm).toBe('master');
        expect(config.authupURL).toBeDefined();
        expect(config.hubURL).toBeDefined();
        expect(config.coreURL).toBeDefined();
    });

    it('keeps provided values', async () => {
        const config = await readConfig(source({
            PORT: '4001',
            HUB_URL: 'https://hub.example.org/',
            CORE_URL: 'https://core.example.org/',
        }));

        expect(config.port).toBe(4001);
        expect(config.hubURL).toBe('https://hub.example.org/');
        expect(config.coreURL).toBe('https://core.example.org/');
    });
});
