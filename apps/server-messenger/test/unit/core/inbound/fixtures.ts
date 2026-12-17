/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { Message } from '@privateaim/messenger-kit';
import type { AnalysisParticipant } from '../../../../src/core/analysis/index.ts';

export const SELF: AnalysisParticipant = {
    nodeId: 'node-self',
    nodeType: 'default',
    clientId: 'client-self',
    publicKey: 'pk-self',
    approvalStatus: 'approved',
};
export const SENDER: AnalysisParticipant = {
    nodeId: 'node-b',
    nodeType: 'default',
    clientId: 'client-b',
    publicKey: 'pk-b',
    approvalStatus: 'approved',
};

/** The decrypted message object delivered to the webhook — the SDK's own envelope rides in `meta`. */
export const MESSAGE_BODY = {
    greeting: 'hi',
    meta: {
        id: 'm-1',
        sender: 'node-b',
    },
};

export function inboundMessage(overrides: Partial<Message> = {}): Message {
    return {
        id: 'msg-1',
        senderType: 'client',
        senderId: 'client-b',
        recipientType: 'client',
        recipientId: 'client-self',
        data: 'cipher-1',
        metadata: { analysisId: 'a1' },
        createdAt: '2026-01-01T00:00:00.000Z',
        ...overrides,
    };
}
