/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { describe, expect, it } from 'vitest';
import { HttpPermissionProvider } from '../../../../src/adapters/authz/index.ts';
import { FakePermissionCheckGateway } from './fake-permission-gateway.ts';

const TOKEN = 'a.b.c';

describe('adapters/authz/http-permission-provider', () => {
    it('returns a policy-less binding (grant) when the gateway grants', async () => {
        const gateway = new FakePermissionCheckGateway();
        const provider = new HttpPermissionProvider(gateway, TOKEN);

        const binding = await provider.findOne({ name: 'analysis_self_message_broker_use' });

        expect(binding).toEqual({
            permission: { name: 'analysis_self_message_broker_use' },
            grants: [{ realmScope: 'own' }],
        });
        expect(gateway.calls).toEqual([{ permission: 'analysis_self_message_broker_use', token: TOKEN }]);
    });

    it('returns null (deny) when the gateway denies', async () => {
        const gateway = new FakePermissionCheckGateway();

        gateway.result = false;

        const provider = new HttpPermissionProvider(gateway, TOKEN);

        const binding = await provider.findOne({ name: 'analysis_self_message_broker_use' });

        expect(binding).toBeNull();
    });

    it('denies a permission no route enforces without asking the gateway', async () => {
        const gateway = new FakePermissionCheckGateway();
        const provider = new HttpPermissionProvider(gateway, TOKEN);

        expect(await provider.findOne({ name: 'node_read' })).toBeNull();
        expect(gateway.calls).toEqual([]);
    });

    it('propagates a gateway failure rather than denying', async () => {
        const gateway = new FakePermissionCheckGateway();

        gateway.error = new Error('hub unreachable');

        const provider = new HttpPermissionProvider(gateway, TOKEN);

        await expect(provider.findOne({ name: 'analysis_self_message_broker_use' })).rejects.toThrow(/hub unreachable/);
    });
});
