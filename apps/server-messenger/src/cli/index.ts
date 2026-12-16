#!/usr/bin/env node

/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import 'reflect-metadata';
import dotenv from 'dotenv';
import { runMain } from 'citty';
import { createCLIEntryPointCommand } from './module.ts';
import { applyProxyEnvironment } from './proxy.ts';

dotenv.config({
    debug: false,
    quiet: true,
});

applyProxyEnvironment();

Promise.try(() => createCLIEntryPointCommand())
    .then((command) => runMain(command))
    .catch((error) => {
        console.error(error);
        process.exit(1);
    });
