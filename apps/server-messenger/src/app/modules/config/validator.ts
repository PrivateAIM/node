/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { mountSchema } from '@authup/server-config-kit';
import { Container } from 'validup';
import { CONFIG_SCHEMA } from './constants.ts';
import type { ConfigSchemaData } from './types.ts';

export class ConfigValidator extends Container<ConfigSchemaData> {
    protected override initialize() {
        super.initialize();

        // The schema type is the exhaustiveness guard: a key without an entry fails the build.
        mountSchema(this, CONFIG_SCHEMA);
    }
}
