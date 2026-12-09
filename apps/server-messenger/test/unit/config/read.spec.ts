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

describe('app/config/read', () => {
    it('maps the environment keys to config fields', async () => {
        const config = await readConfig(source({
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

    it('falls back to the development defaults for unset keys', async () => {
        const config = await readConfig(source({}));

        expect(config.env).toBe('development');
        expect(config.port).toBe(3000);
        expect(config.trustProxy).toBe(true);
        expect(config.shutdownDelay).toBe(0);
        expect(config.nodePrivateKey).toBeUndefined();
    });

    it.each(['8080abc', '0x1F90', 'Infinity', ''])('refuses a malformed PORT (%s) instead of reading it partially', async (value) => {
        await expect(readConfig(source({ PORT: value }))).rejects.toThrow(/PORT/);
    });

    it('refuses a malformed SHUTDOWN_DELAY', async () => {
        await expect(readConfig(source({ SHUTDOWN_DELAY: '5s' }))).rejects.toThrow(/SHUTDOWN_DELAY/);
    });

    it('refuses a blank SHUTDOWN_DELAY', async () => {
        await expect(readConfig(source({ SHUTDOWN_DELAY: '' }))).rejects.toThrow(/SHUTDOWN_DELAY/);
    });

    it.each(['NODE_ENV', 'REALM', 'CLIENT_ID', 'CLIENT_SECRET', 'AUTHUP_URL', 'HUB_URL', 'CORE_URL', 'NODE_PRIVATE_KEY'])(
        'refuses a blank %s instead of falling back',
        async (name) => {
            await expect(readConfig(source({ [name]: '' }))).rejects.toThrow(new RegExp(name));
        },
    );

    it.each([' '.repeat(3), ' x '])('passes whitespace %j of a min(1) key (CLIENT_SECRET) through unchanged', async (value) => {
        expect((await readConfig(source({ CLIENT_SECRET: value }))).clientSecret).toBe(value);
    });

    it('refuses a whitespace-only url key (HUB_URL)', async () => {
        await expect(readConfig(source({ HUB_URL: ' '.repeat(3) }))).rejects.toThrow(/hubURL/);
    });

    it('accepts a padded url (HUB_URL), which z.url() normalizes', async () => {
        expect((await readConfig(source({ HUB_URL: ' https://hub.example.org ' }))).hubURL).toBe('https://hub.example.org');
    });

    it('refuses a whitespace-only SHUTDOWN_DELAY', async () => {
        await expect(readConfig(source({ SHUTDOWN_DELAY: '  ' }))).rejects.toThrow(/SHUTDOWN_DELAY/);
    });

    it('reads SHUTDOWN_DELAY as seconds', async () => {
        expect((await readConfig(source({ SHUTDOWN_DELAY: '15' }))).shutdownDelay).toBe(15);
    });

    it.each([
        ['1', 1],
        ['true', true],
        ['false', false],
        ['10.0.0.0/8, Loopback', ['10.0.0.0/8', 'loopback']],
    ])('canonicalizes TRUST_PROXY %s', async (value, expected) => {
        expect((await readConfig(source({ TRUST_PROXY: value }))).trustProxy).toEqual(expected);
    });
});
