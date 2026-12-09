/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { EnvironmentName } from '@privateaim/server-kit';
import { TypedContainer } from '@privateaim/kit';
import { createValidator } from '@validup/zod';
import zod from 'zod';
import type { Config } from './types.ts';

export class ConfigValidator extends TypedContainer<Config> {
    protected initialize() {
        super.initialize();

        this.mount('env', { optional: true }, createValidator(
            zod.enum([EnvironmentName.TEST, EnvironmentName.DEVELOPMENT, EnvironmentName.PRODUCTION]),
        ));
        this.mount('port', { optional: true }, createValidator(zod.number().int().nonnegative().max(65535)));
        this.mount('trustProxy', { optional: true }, createValidator(zod.union([
            zod.boolean(),
            zod.number().int().nonnegative(),
            zod.array(zod.string().min(1)),
        ])));
        this.mount('shutdownDelay', { optional: true }, createValidator(zod.number().int().nonnegative()));

        this.mount('realm', { optional: true }, createValidator(zod.string().min(1)));
        this.mount('clientId', { optional: true }, createValidator(zod.string().min(1)));
        this.mount('clientSecret', { optional: true }, createValidator(zod.string().min(1)));

        this.mount('authupURL', { optional: true }, createValidator(zod.url()));
        this.mount('hubURL', { optional: true }, createValidator(zod.url()));
        this.mount('coreURL', { optional: true }, createValidator(zod.url()));

        this.mount('nodePrivateKey', { optional: true }, createValidator(zod.string().min(1)));
    }
}
