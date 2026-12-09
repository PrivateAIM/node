/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { Envix } from 'envix';
import { describe, expect, it } from 'vitest';
import { readConfigFromEnv } from '../../../src/app/modules/config/read.ts';

function source(record: Record<string, string>): Envix {
    return new Envix({ read: (key) => record[key] });
}

describe('app/config/read', () => {
    it('maps the environment keys to config fields', () => {
        const config = readConfigFromEnv(source({
            NODE_ENV: 'production',
            PORT: '4001',
            CLIENT_ID: 'node-client',
            HUB_URL: 'https://hub.example.org/',
            NODE_PRIVATE_KEY: 'abcd',
        }));

        expect(config).toMatchObject({
            env: 'production',
            port: 4001,
            clientId: 'node-client',
            hubURL: 'https://hub.example.org/',
            nodePrivateKey: 'abcd',
        });
    });

    it('falls back to the development defaults for unset keys', () => {
        const config = readConfigFromEnv(source({}));

        expect(config.env).toBe('development');
        expect(config.port).toBe(3000);
        expect(config.trustProxy).toBeUndefined();
        expect(config.shutdownDelay).toBeUndefined();
        expect(config.nodePrivateKey).toBeUndefined();
    });

    it.each(['8080abc', '0x1F90', 'Infinity', ''])('refuses a malformed PORT (%s) instead of reading it partially', (value) => {
        expect(() => readConfigFromEnv(source({ PORT: value }))).toThrow(/PORT/);
    });

    it('refuses a malformed SHUTDOWN_DELAY', () => {
        expect(() => readConfigFromEnv(source({ SHUTDOWN_DELAY: '5s' }))).toThrow(/SHUTDOWN_DELAY/);
    });

    it('reads SHUTDOWN_DELAY as seconds', () => {
        expect(readConfigFromEnv(source({ SHUTDOWN_DELAY: '15' })).shutdownDelay).toBe(15);
    });

    it.each([
        ['1', 1],
        ['true', true],
        ['false', false],
        ['10.0.0.0/8, Loopback', ['10.0.0.0/8', 'loopback']],
    ])('canonicalizes TRUST_PROXY %s', (value, expected) => {
        expect(readConfigFromEnv(source({ TRUST_PROXY: value })).trustProxy).toEqual(expected);
    });
});
