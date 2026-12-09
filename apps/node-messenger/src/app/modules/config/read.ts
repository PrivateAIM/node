/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { EnvironmentName, canonicalizeTrustProxy } from '@privateaim/server-kit';
import type { Envix } from 'envix';
import { envix } from 'envix';
import { ConfigDefaults, EnvironmentInputKey } from './constants.ts';
import type { Config } from './types.ts';

/**
 * Read an optional integer strictly: a set but malformed value (`8080abc`, `0x1F90`)
 * fails startup with an error naming the key instead of being read partially.
 */
function readStrictInt(source: Envix, key: EnvironmentInputKey): number | undefined {
    if (!source.has(key)) {
        return undefined;
    }

    return source.readInt(key, { required: true, strict: true });
}

/**
 * Map the environment to a (partial) config. Defaults applied here are the development
 * ones; `normalizeConfig` validates the result. `source` defaults to the process
 * environment and is injectable for specs.
 */
export function readConfigFromEnv(source: Envix = envix): Partial<Config> {
    const trustProxy = source.read(EnvironmentInputKey.TRUST_PROXY);

    return {
        env: source.read(EnvironmentInputKey.ENV, { default: EnvironmentName.DEVELOPMENT }) as `${EnvironmentName}`,
        port: readStrictInt(source, EnvironmentInputKey.PORT) ?? ConfigDefaults.PORT,
        trustProxy: trustProxy === undefined ? undefined : canonicalizeTrustProxy(trustProxy),
        shutdownDelay: readStrictInt(source, EnvironmentInputKey.SHUTDOWN_DELAY),

        clientId: source.read(EnvironmentInputKey.CLIENT_ID, { default: ConfigDefaults.CLIENT_ID }),
        clientSecret: source.read(EnvironmentInputKey.CLIENT_SECRET, { default: ConfigDefaults.CLIENT_SECRET }),
        realm: source.read(EnvironmentInputKey.REALM, { default: ConfigDefaults.REALM }),

        authupURL: source.read(EnvironmentInputKey.AUTHUP_URL, { default: ConfigDefaults.AUTHUP_URL }),
        hubURL: source.read(EnvironmentInputKey.HUB_URL, { default: ConfigDefaults.HUB_URL }),
        coreURL: source.read(EnvironmentInputKey.CORE_URL, { default: ConfigDefaults.CORE_URL }),

        nodePrivateKey: source.read(EnvironmentInputKey.NODE_PRIVATE_KEY),
    };
}
