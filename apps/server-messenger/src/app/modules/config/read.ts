/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import {
    buildSchemaDefaults,
    mergeSchemaData,
    readSchemaFromEnv,
    resolveSchemaData,
} from '@authup/server-config-kit';
import type { Envix } from 'envix';
import { CONFIG_SCHEMA } from './constants.ts';
import { parseConfig } from './parse.ts';
import type { Config, ConfigSchemaData } from './types.ts';

/**
 * Read the config from the environment, validate it and layer it over the defaults.
 * `source` defaults to the process environment and is injectable for specs.
 */
export async function readConfig(source?: Envix): Promise<Config> {
    const parsed = await parseConfig(readSchemaFromEnv<ConfigSchemaData>(CONFIG_SCHEMA, source));

    return resolveSchemaData<ConfigSchemaData>(
        CONFIG_SCHEMA,
        mergeSchemaData<ConfigSchemaData>(
            CONFIG_SCHEMA,
            buildSchemaDefaults<ConfigSchemaData>(CONFIG_SCHEMA),
            parsed,
        ),
    ) as Config;
}
