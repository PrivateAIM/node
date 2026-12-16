/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type {
    Message,
    MessageAckRequest,
    MessagePullQuery,
    MessagePullResponse,
} from '@privateaim/messenger-kit';
import type { HubPullOptions } from '../../../src/core/hub/index.ts';
import { FakeInboundHubClient } from '../core/inbound/fake-hub.ts';

/**
 * A Hub mailbox as released with 0.24.1: pulls are ordered by id, `after` skips every id up to
 * it, a message stays until it is acked, and a pull finding nothing parks for `wait`.
 */
export class FakeMailboxHubClient extends FakeInboundHubClient {
    mailbox: Message[] = [];

    /** the query of every pull */
    queries: MessagePullQuery[] = [];

    override pull = async (query: MessagePullQuery = {}, options: HubPullOptions = {}): Promise<MessagePullResponse> => {
        this.queries.push(query);

        const deadline = Date.now() + (query.wait ?? 0);

        let messages = this.find(query);

        while (messages.length === 0 && Date.now() < deadline) {
            await new Promise((resolve) => {
                setTimeout(resolve, 5);
            });
            options.signal?.throwIfAborted();
            messages = this.find(query);
        }

        return { messages };
    };

    override ack = async (input: MessageAckRequest): Promise<void> => {
        this.acked.push(input.ids);
        this.mailbox = this.mailbox.filter((message) => !input.ids.includes(message.id));
    };

    protected find(query: MessagePullQuery): Message[] {
        return this.mailbox
            .filter((message) => !query.after || message.id > query.after)
            .sort((a, b) => (a.id < b.id ? -1 : 1))
            .slice(0, query.limit ?? 50);
    }
}
