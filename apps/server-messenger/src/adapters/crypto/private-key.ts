/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { KeyObject } from 'node:crypto';
import { createPrivateKey } from 'node:crypto';
import { hexToUTF8, isHex } from '@privateaim/kit';

/** OpenSSL's name of P-256. */
const P256_CURVE = 'prime256v1';

const PEM_PREFIX = '-----BEGIN';

/**
 * Reads `NODE_PRIVATE_KEY`, either a PEM document or its hex encoding, and answers the key
 * as PKCS#8 PEM. An EC key in the older SEC1 form (`BEGIN EC PRIVATE KEY`) is converted.
 *
 * Throws unless it is an elliptic-curve key on P-256: peers import every node key as P-256,
 * so any other key could neither send nor receive. Messages never contain key material.
 */
export function parseNodePrivateKey(input: string): string {
    const value = input.trim();

    let pem: string;

    if (value.startsWith(PEM_PREFIX)) {
        // an env file may carry the line breaks as a literal `\n`
        pem = value.replaceAll(String.raw`\n`, '\n');
    } else if (isHex(value)) {
        pem = hexToUTF8(value);
    } else {
        throw new Error('NODE_PRIVATE_KEY is neither a PEM document nor a valid hex-encoded PEM string.');
    }

    let key: KeyObject;

    try {
        key = createPrivateKey(pem);
    } catch (error) {
        throw new Error('NODE_PRIVATE_KEY could not be parsed as a private key.', { cause: error });
    }

    const curve = key.asymmetricKeyDetails?.namedCurve;

    if (key.asymmetricKeyType !== 'ec' || curve !== P256_CURVE) {
        throw new Error(`NODE_PRIVATE_KEY must be an elliptic-curve key on P-256 (${P256_CURVE}), found ${curve ?? key.asymmetricKeyType}. ` +
            'Generate a new P-256 key pair and register its public key in the Hub.');
    }

    return key.export({ type: 'pkcs8', format: 'pem' }).toString();
}
