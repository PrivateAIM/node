/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { defineSchema } from '@authup/server-config-kit';
import type { TypedToken } from 'eldin';
import { ConfigInjectionKey as BaseConfigInjectionKey, EnvironmentName, canonicalizeTrustProxy } from '@privateaim/server-kit';
import { z } from 'zod';
import { readEnvIntStrict, readEnvStringStrict } from './reader.ts';
import type { Config, ConfigSchemaData } from './types.ts';

export const ConfigInjectionKey = BaseConfigInjectionKey as unknown as TypedToken<Config>;

export const CONFIG_SCHEMA = defineSchema<ConfigSchemaData, 'nodePrivateKey'>({
    env: {
        type: z.enum([EnvironmentName.TEST, EnvironmentName.DEVELOPMENT, EnvironmentName.PRODUCTION]),
        default: EnvironmentName.DEVELOPMENT,
        description: 'Runtime environment.',
        env: 'NODE_ENV',
        readEnv: readEnvStringStrict,
    },
    port: {
        type: z.number().int().nonnegative().max(65535),
        default: 3000,
        description: 'Port the HTTP server listens on.',
        env: 'PORT',
        readEnv: readEnvIntStrict,
    },
    trustProxy: {
        type: z.union([
            z.boolean(),
            z.number().int().nonnegative(),
            z.array(z.string().min(1)),
        ]),
        default: true,
        description: 'Which X-Forwarded-For hops are trusted: every hop (true), none (false), a hop count or an ' +
            'allowlist. The failed-authentication limiter stays off until a hop count or an allowlist is named.',
        env: 'TRUST_PROXY',
        readEnv: (raw) => canonicalizeTrustProxy(raw),
    },
    shutdownDelay: {
        type: z.number().int().nonnegative(),
        default: 0,
        description: 'Seconds the listener keeps serving after SIGTERM while /readyz answers 503.',
        env: 'SHUTDOWN_DELAY',
        readEnv: readEnvIntStrict,
    },
    realm: {
        type: z.string().min(1),
        default: 'master',
        description: 'Authup realm of the node client.',
        env: 'REALM',
        readEnv: readEnvStringStrict,
    },
    clientId: {
        type: z.string().min(1),
        default: 'system',
        description: 'Authup node client id.',
        env: 'CLIENT_ID',
        readEnv: readEnvStringStrict,
    },
    clientSecret: {
        type: z.string().min(1),
        default: 'start123',
        description: 'Authup node client secret.',
        env: 'CLIENT_SECRET',
        readEnv: readEnvStringStrict,
    },
    authupURL: {
        type: z.url(),
        default: 'http://127.0.0.1:3010/',
        description: 'URL of the Hub Authup: verifies container tokens and issues the node client token.',
        env: 'AUTHUP_URL',
        readEnv: readEnvStringStrict,
    },
    hubURL: {
        type: z.url(),
        default: 'http://127.0.0.1:3000/',
        description: 'Hub messenger base URL.',
        env: 'HUB_URL',
        readEnv: readEnvStringStrict,
    },
    coreURL: {
        type: z.url(),
        default: 'http://127.0.0.1:3001/',
        description: 'server-core base URL.',
        env: 'CORE_URL',
        readEnv: readEnvStringStrict,
    },
    writableDirectoryPath: {
        type: z.string().min(1),
        default: 'writable',
        description: 'Directory of the SQLite file holding the webhook subscriptions; must survive a restart.',
        env: 'WRITABLE_DIRECTORY_PATH',
        readEnv: readEnvStringStrict,
    },
    nodePrivateKey: {
        type: z.string().min(1),
        description: 'P-256 private key (PEM, plain or hex-encoded) for node-to-node E2E crypto; operator-held.',
        env: 'NODE_PRIVATE_KEY',
        readEnv: readEnvStringStrict,
        resolve: ({ value }) => value as string | undefined,
    },
});
