/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { createPrivateKey, generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { parseNodePrivateKey } from '../../../../src/adapters/crypto/index.ts';

function generate(namedCurve: string, type: 'pkcs8' | 'sec1' = 'pkcs8'): string {
    return generateKeyPairSync('ec', { namedCurve }).privateKey.export({ type, format: 'pem' }).toString();
}

function toHex(input: string): string {
    return Buffer.from(input).toHex();
}

describe('adapters/crypto/private-key', () => {
    const pem = generate('P-256');

    it.each([
        ['a PEM document', pem],
        ['a PEM document without its trailing line break', pem.trim()],
        ['a PEM document whose line breaks are escaped', pem.replaceAll('\n', String.raw`\n`)],
        ['a PEM document with CRLF line breaks', pem.replaceAll('\n', '\r\n')],
        ['the hex encoding of the PEM document', toHex(pem)],
    ])('accepts %s', (_name, input) => {
        expect(parseNodePrivateKey(input)).toBe(pem);
    });

    it('converts a SEC1 key (openssl ecparam -genkey) to PKCS#8', () => {
        const sec1 = generate('P-256', 'sec1');

        expect(sec1).toContain('BEGIN EC PRIVATE KEY');
        expect(createPrivateKey(parseNodePrivateKey(sec1)).equals(createPrivateKey(sec1))).toBe(true);
        expect(parseNodePrivateKey(sec1)).toContain('BEGIN PRIVATE KEY');
    });

    it('names the curve of a key on another curve', () => {
        expect(() => parseNodePrivateKey(generate('P-384'))).toThrow(/P-256.*secp384r1/);
    });

    it('names the type of a key that is no elliptic-curve key', () => {
        const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

        expect(() => parseNodePrivateKey(rsa)).toThrow(/found rsa/);
    });

    it('refuses anything else without repeating it', () => {
        expect(() => parseNodePrivateKey('not-a-key')).toThrow(/neither a PEM document nor a valid hex/);
        expect(() => parseNodePrivateKey(toHex('not-a-key'))).toThrow(/could not be parsed/);
        expect(() => parseNodePrivateKey('not-a-key')).not.toThrow(/not-a-key/);
    });
});
