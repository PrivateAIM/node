/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { IContainer } from 'eldin';
import type { IComponentGroup, NamedComponentStatus } from 'hubwire';
import { defineComponentGroup } from 'hubwire';
import type { IModule } from 'orkos';
import { EnvironmentName, LoggerInjectionKey } from '@privateaim/server-kit';
import { createInboundDeliveryComponent } from '../../../components/index.ts';
import { InboundBatchProcessor } from '../../../core/inbound/index.ts';
import { ConfigInjectionKey } from '../config/constants.ts';
import { CoreClientInjectionKey } from '../core-client/constants.ts';
import { CryptoInjectionKey } from '../crypto/constants.ts';
import { DeliveryInjectionKey } from '../delivery/constants.ts';
import { HubInjectionKey } from '../hub/constants.ts';
import { ComponentsInjectionKey } from './constants.ts';

/**
 * Creates, starts, stops and reports the status of the background components: the
 * `inbound-delivery` loop (long-poll/wakeup → pull → decrypt → fan out to the analysis
 * webhooks). Nothing is started under the test environment, mirroring how the Hub stream
 * is left unopened there.
 */
export class ComponentsModule implements IModule {
    readonly name = 'components';

    readonly dependencies: string[] = ['config', 'hub', 'crypto', 'delivery', 'coreClient'];

    protected group: IComponentGroup | undefined;

    async setup(container: IContainer): Promise<void> {
        const config = container.resolve(ConfigInjectionKey);

        const loggerResult = container.tryResolve(LoggerInjectionKey);
        const logger = loggerResult.success ? loggerResult.data : undefined;

        const hub = container.resolve(HubInjectionKey);

        const processor = new InboundBatchProcessor({
            hub,
            crypto: container.resolve(CryptoInjectionKey),
            delivery: container.resolve(DeliveryInjectionKey),
            resolver: container.resolve(CoreClientInjectionKey.ParticipantResolver),
            logger,
        });

        const group = defineComponentGroup({
            hooks: {
                onStopFailed: (name, error) => {
                    const reason = Error.isError(error) ? error.message : String(error);

                    logger?.warn(`Stopping the background component ${name} failed: ${reason}`);
                },
            },
        });

        group.add('inbound-delivery', createInboundDeliveryComponent({
            hub,
            processor,
            logger,
        }));

        this.group = group;

        container.register(ComponentsInjectionKey, { useValue: this });

        // tests don't reach a live Hub; skip pulling.
        if (config.env === EnvironmentName.TEST) {
            return;
        }

        // Fire-and-forget: the interval component's start() resolves only after its first
        // pass, a long-poll pull of up to waitMs. A rejection must be caught here; an
        // unhandled one is fatal on modern node.
        group.start().catch((error) => {
            const reason = Error.isError(error) ? error.message : String(error);

            logger?.error(`Starting the background components failed: ${reason}`);
        });
    }

    async teardown(): Promise<void> {
        const { group } = this;

        this.group = undefined;

        // stops every component, then awaits settled() on each, so no pass still pulls
        // or delivers once the Hub link tears down; never rejects.
        await group?.stop();
    }

    getStatus(): NamedComponentStatus[] {
        return this.group?.status().components ?? [];
    }
}
