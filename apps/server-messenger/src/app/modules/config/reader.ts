/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { SchemaEnvReader } from '@authup/server-config-kit';
import { readEnvInt, readEnvString } from '@authup/server-config-kit';

function assertNotBlank(raw: string, name: string): void {
    if (raw === '') {
        throw new Error(`The environment variable ${name} is set but blank.`);
    }
}

// Upstream: authup/authup#4056 (server-config-kit: reject a set but blank value)
// The kit readers skip a blank value; a set but blank variable is a misconfiguration
// and must fail startup naming the variable, not fall back to the default.

/**
 * Like `readEnvInt`, but a set and blank value throws naming the variable.
 */
export const readEnvIntStrict: SchemaEnvReader = (raw, name) => {
    assertNotBlank(raw.trim(), name);

    return readEnvInt(raw, name);
};

/**
 * Like `readEnvString`, but a set and empty value throws naming the variable.
 * Whitespace is passed on unchanged, so the schema decides (min(1) accepts it, url and
 * enum refuse it), as it did when the values were read through envix.
 */
export const readEnvStringStrict: SchemaEnvReader = (raw, name) => {
    assertNotBlank(raw, name);

    return readEnvString(raw, name);
};
