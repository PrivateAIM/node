/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { SchemaEnvReader } from '@authup/server-config-kit';
import { readEnvInt } from '@authup/server-config-kit';

/**
 * Like `readEnvInt`, but a set and blank value fails startup naming the variable
 * instead of being skipped (a blank PORT is a misconfiguration, not an unset one).
 */
// Upstream: authup/authup#TBD (server-config-kit: reject a set but blank value)
export const readEnvIntStrict: SchemaEnvReader = (raw, name) => {
    if (raw.trim() === '') {
        throw new Error(`The environment variable ${name} must be an integer, got a blank value.`);
    }

    return readEnvInt(raw, name);
};
