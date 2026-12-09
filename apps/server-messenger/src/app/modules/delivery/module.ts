/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { IContainer } from 'eldin';
import type { IModule } from 'orkos';
import { MemoryDeliveryService } from '../../../adapters/delivery/index.ts';
import { DeliveryInjectionKey } from './constants.ts';

/**
 * Local delivery: the webhook-subscription registry and the fan-out of decrypted messages.
 */
export class DeliveryModule implements IModule {
    readonly name = 'delivery';

    readonly dependencies: string[] = [];

    async setup(container: IContainer): Promise<void> {
        container.register(DeliveryInjectionKey, { useValue: new MemoryDeliveryService() });
    }
}
