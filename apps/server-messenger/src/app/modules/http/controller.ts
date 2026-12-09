/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { IContainer } from 'eldin';
import { AnalysisMessageController } from '../../../adapters/http/controllers/messages/index.ts';
import { CoreClientInjectionKey } from '../core-client/constants.ts';
import { CryptoInjectionKey } from '../crypto/constants.ts';
import { DeliveryInjectionKey } from '../delivery/constants.ts';
import { HubInjectionKey } from '../hub/constants.ts';

export function createControllers(container: IContainer): Record<string, any>[] {
    const delivery = container.resolve(DeliveryInjectionKey);
    const crypto = container.resolve(CryptoInjectionKey);
    const hub = container.resolve(HubInjectionKey);
    const resolver = container.resolve(CoreClientInjectionKey.ParticipantResolver);
    const analyses = container.resolve(CoreClientInjectionKey.AnalysisClientLookup);

    return [
        new AnalysisMessageController({
            delivery,
            resolver,
            analyses,
            crypto,
            hub,
        }),
    ];
}
