/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { IContainer } from 'eldin';
import type { IModule } from 'orkos';
import { ConfigInjectionKey } from './constants.ts';
import { assertProductionConfig } from './guard.ts';
import { readConfig } from './read.ts';
import type { Config, ConfigFactory } from './types.ts';

export class ConfigModule implements IModule {
    readonly name = 'config';

    readonly dependencies: string[] = [];

    private instance?: Config | ConfigFactory;

    constructor(instance?: Config | ConfigFactory) {
        this.instance = instance;
    }

    async setup(container: IContainer): Promise<void> {
        let config: Config;

        if (typeof this.instance === 'function') {
            config = await this.instance();
        } else if (this.instance) {
            config = this.instance;
        } else {
            config = await this.read();
        }

        container.register(ConfigInjectionKey, { useValue: config });
    }

    private async read(): Promise<Config> {
        const config = await readConfig();

        // env-derived startup only: refuse to run in production on development defaults.
        assertProductionConfig(config);

        return config;
    }
}
