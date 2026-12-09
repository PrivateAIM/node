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

const ROWS: [string, string, string, unknown, unknown][] = [
    ['env', 'NODE_ENV', 'production', 'production', 'development'],
    ['port', 'PORT', '4001', 4001, 3000],
    ['trustProxy', 'TRUST_PROXY', '2', 2, true],
    ['shutdownDelay', 'SHUTDOWN_DELAY', '15', 15, 0],
    ['realm', 'REALM', 'flame', 'flame', 'master'],
    ['clientId', 'CLIENT_ID', 'node-x', 'node-x', 'system'],
    ['clientSecret', 'CLIENT_SECRET', 'secret', 'secret', 'start123'],
    ['authupURL', 'AUTHUP_URL', 'https://authup.example/', 'https://authup.example/', 'http://127.0.0.1:3010/'],
    ['hubURL', 'HUB_URL', 'https://hub.example/', 'https://hub.example/', 'http://127.0.0.1:3000/'],
    ['coreURL', 'CORE_URL', 'https://core.example/', 'https://core.example/', 'http://127.0.0.1:3001/'],
    ['nodePrivateKey', 'NODE_PRIVATE_KEY', 'abcd', 'abcd', undefined],
];

describe('config/schema', () => {
    it.each(ROWS)('reads %s from %s', async (key, env, raw, expected) => {
        const config = await readConfig(source({ [env]: raw }));

        expect(config[key as keyof typeof config]).toEqual(expected);
    });

    it.each(ROWS)('defaults %s when %s is unset', async (key, _env, _raw, _expected, fallback) => {
        const config = await readConfig(source({}));

        expect(config[key as keyof typeof config]).toEqual(fallback);
    });
});
