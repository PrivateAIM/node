/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { Application } from 'orkos';
import { LoggerConsoleTransport } from '@privateaim/server-kit';
import { ServerMessengerApplicationBuilder } from './builder.ts';
import type { ApplicationOptions } from './types.ts';

export function createApplication(options: ApplicationOptions = {}): Application {
    const builder = new ServerMessengerApplicationBuilder()
        .withConfig(options.config)
        .withLogger({
            transports: [
                new LoggerConsoleTransport(),
            ],
        })
        .withHub()
        .withCrypto()
        .withDelivery()
        .withCoreClient()
        .withComponents()
        .withAuthupHook()
        .withAuthupClient()
        .withHTTP();

    return builder.build();
}
