/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { IContainer } from 'eldin';
import type { IModule } from 'orkos';
import { Client } from '@privateaim/messenger-http-kit';
import {
    EnvironmentName,
    HTTPClientTimeout,
    LoggerInjectionKey,
    createAuthupClientAuthenticationHook,
    createAuthupClientTokenCreator,
} from '@privateaim/server-kit';
import { CryptoService } from '../../../adapters/crypto/index.ts';
import { MemoryDeliveryService } from '../../../adapters/delivery/index.ts';
import { HubClient, SseWakeupSource } from '../../../adapters/hub/index.ts';
import { ConfigInjectionKey } from '../config/constants.ts';
import { ComponentsInjectionKey } from './constants.ts';

/**
 * Wires the messenger's moving parts: local delivery (webhook registry) and the
 * Hub link — REST send/pull/ack via `@privateaim/messenger-http-kit` plus the
 * SSE wakeup stream, both authenticated as the node client via client
 * credentials.
 */
export class ComponentsModule implements IModule {
    readonly name = 'components';

    readonly dependencies: string[] = ['config'];

    private hubClient: HubClient | undefined;

    private authHook: ReturnType<typeof createAuthupClientAuthenticationHook> | undefined;

    async setup(container: IContainer): Promise<void> {
        const config = container.resolve(ConfigInjectionKey);

        const loggerResult = container.tryResolve(LoggerInjectionKey);
        const logger = loggerResult.success ? loggerResult.data : undefined;

        const delivery = new MemoryDeliveryService();

        container.register(ComponentsInjectionKey.Delivery, { useValue: delivery });

        // node-to-node E2E crypto; the operator supplies the single ECDH private key.
        const crypto = new CryptoService({ privateKey: config.nodePrivateKey });

        container.register(ComponentsInjectionKey.Crypto, { useValue: crypto });

        // node-client credentials authenticate every Hub interaction (REST and the SSE
        // wakeup stream both go through this client and its auth hook).
        const tokenCreator = createAuthupClientTokenCreator({
            baseURL: config.authupURL,
            clientId: config.clientId,
            clientSecret: config.clientSecret,
            realm: config.realm,
        });

        // pull() extends this deadline by its long-poll `wait`; subscribe() sends `timeout: 0`.
        const client = new Client({ baseURL: config.hubURL, timeout: HTTPClientTimeout.SERVICE });
        const authHook = createAuthupClientAuthenticationHook({
            baseURL: config.authupURL,
            tokenCreator,
        });

        authHook.attach(client);
        this.authHook = authHook;

        const wakeup = new SseWakeupSource({ client, logger });

        const hubClient = new HubClient({ client, wakeup });

        container.register(ComponentsInjectionKey.HubClient, { useValue: hubClient });

        // tests don't reach a live Hub; skip opening the reconnecting stream.
        if (config.env !== EnvironmentName.TEST) {
            await hubClient.start();
        }

        this.hubClient = hubClient;
    }

    async teardown(): Promise<void> {
        if (this.hubClient) {
            await this.hubClient.stop();
            this.hubClient = undefined;
        }

        // The auth hook owns a token-refresh timer; drop it so it can't fire (and
        // hit Authup) after shutdown.
        if (!this.authHook) {
            return;
        }

        this.authHook.disable();
        this.authHook.clearTimer();
        this.authHook = undefined;
    }
}

