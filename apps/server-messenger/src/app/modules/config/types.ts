/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { BaseServerConfig } from '@privateaim/server-kit';

export type Config = BaseServerConfig & {
    /** URL of the Hub's Authup (verifies inbound container JWTs and issues the node client's tokens). */
    authupURL: string;

    /** Hub messenger base URL — the durable mailbox this node relays to. */
    hubURL: string;

    /** server-core base URL — participant resolution + per-analysis client credentials. */
    coreURL: string;

    /** Operator-held node private key (PEM, plain or hex-encoded) for node-to-node E2E crypto. */
    nodePrivateKey?: string;

    /** Directory of the SQLite file holding the webhook subscriptions. */
    writableDirectoryPath: string;
};

export type ConfigFactory = () => Promise<Config> | Config;

/**
 * The keys the environment reader covers. The optional `BaseServerConfig` keys
 * (`publicURL`, `redisConnectionString`, `rabbitMqConnectionString`) have no variable.
 */
export type ConfigSchemaData = Pick<Config, 'env' | 'port' | 'trustProxy' | 'shutdownDelay' |
    'realm' | 'clientId' | 'clientSecret' |
    'authupURL' | 'hubURL' | 'coreURL' | 'nodePrivateKey' | 'writableDirectoryPath'>;
