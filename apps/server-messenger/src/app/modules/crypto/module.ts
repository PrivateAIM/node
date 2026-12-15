/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { IContainer } from 'eldin';
import type { IModule } from 'orkos';
import { CryptoService, parseNodePrivateKey } from '../../../adapters/crypto/index.ts';
import { ConfigInjectionKey } from '../config/constants.ts';
import { CryptoInjectionKey } from './constants.ts';

/**
 * Node-to-node E2E crypto; the operator supplies the single ECDH private key.
 */
export class CryptoModule implements IModule {
    readonly name = 'crypto';

    readonly dependencies: string[] = ['config'];

    async setup(container: IContainer): Promise<void> {
        const config = container.resolve(ConfigInjectionKey);

        container.register(CryptoInjectionKey, {
            useValue: new CryptoService({
                // parsed here so that an unusable key fails the startup, not the first message
                privateKey: config.nodePrivateKey ? parseNodePrivateKey(config.nodePrivateKey) : undefined,
            }),
        });
    }
}
