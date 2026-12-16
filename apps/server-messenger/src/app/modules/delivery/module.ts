/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { LoggerInjectionKey } from '@privateaim/server-kit';
import type { IContainer } from 'eldin';
import type { IModule } from 'orkos';
import { HttpWebhookSender, SqliteSubscriptionStore } from '../../../adapters/delivery/index.ts';
import { DeliveryService } from '../../../core/delivery/index.ts';
import { ConfigInjectionKey } from '../config/constants.ts';
import { DeliveryInjectionKey } from './constants.ts';

/**
 * Local delivery: the webhook-subscription registry and the fan-out of decrypted messages.
 */
export class DeliveryModule implements IModule {
    readonly name = 'delivery';

    readonly dependencies: string[] = ['config'];

    private store: SqliteSubscriptionStore | undefined;

    private sender: HttpWebhookSender | undefined;

    async setup(container: IContainer): Promise<void> {
        const config = container.resolve(ConfigInjectionKey);
        const loggerResult = container.tryResolve(LoggerInjectionKey);

        this.store = new SqliteSubscriptionStore(config.writableDirectoryPath);
        this.sender = new HttpWebhookSender();

        container.register(DeliveryInjectionKey, {
            useValue: new DeliveryService({
                store: this.store,
                sender: this.sender,
                logger: loggerResult.success ? loggerResult.data : undefined,
            }),
        });
    }

    async teardown(): Promise<void> {
        await this.sender?.close();
        this.sender = undefined;

        this.store?.close();
        this.store = undefined;
    }
}
