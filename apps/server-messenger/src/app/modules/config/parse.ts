/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { isObject } from 'smob';
import type { Config } from './types.ts';
import { ConfigValidator } from './validator.ts';

export async function parseConfig(input: unknown = {}): Promise<Partial<Config>> {
    if (!isObject(input)) {
        throw new Error('The configuration input must be an object.');
    }

    const validator = new ConfigValidator();

    return validator.run(input);
}
