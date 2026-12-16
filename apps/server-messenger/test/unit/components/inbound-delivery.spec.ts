/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { randomUUID } from 'node:crypto';
import {
    describe,
    expect,
    it,
    vi,
} from 'vitest';
import { createInboundDeliveryComponent } from '../../../src/components/index.ts';
import { InboundBatchProcessor } from '../../../src/core/inbound/index.ts';
import { FakeInboundCryptoService } from '../core/inbound/fake-crypto-service.ts';
import { FakeDeliveryService } from '../core/inbound/fake-delivery-service.ts';
import { FakeInboundHubClient } from '../core/inbound/fake-hub.ts';
import {
    MESSAGE_BODY,
    SELF,
    SENDER,
    inboundMessage,
} from '../core/inbound/fixtures.ts';
import { FakeMailboxHubClient } from './fake-mailbox-hub.ts';
import { FakeParticipantResolver } from '../core/messaging/fake-participant-resolver.ts';

/**
 * Longer than any test may run: a case that passes cannot have waited out the long-poll
 * budget or the error backoff.
 */
const NEVER_MS = 60_000;

function setup<T extends FakeInboundHubClient = FakeInboundHubClient>(options: {
    waitMs?: number,
    errorBackoffMs?: number,
    pullLimit?: number,
    hub?: T
} = {}) {
    const hub = (options.hub ?? new FakeInboundHubClient()) as T;
    const crypto = new FakeInboundCryptoService();
    const resolver = new FakeParticipantResolver();
    const delivery = new FakeDeliveryService();

    resolver.participantsByAnalysis.set('a1', [SELF, SENDER]);
    crypto.plaintextByPayload.set('cipher-1', JSON.stringify(MESSAGE_BODY));

    const processor = new InboundBatchProcessor(
        {
            hub,
            crypto,
            resolver,
            delivery,
        },
        { maxAttempts: 3 },
    );

    const component = createInboundDeliveryComponent({
        hub,
        processor,
        pullLimit: options.pullLimit,
        waitMs: options.waitMs ?? 50,
        errorBackoffMs: options.errorBackoffMs ?? 5,
    });

    return {
        hub,
        crypto,
        resolver,
        delivery,
        component,
    };
}

async function shutdown(component: ReturnType<typeof setup>['component']): Promise<void> {
    await component.stop();
    await component.settled?.();
}

describe('components/inbound-delivery', () => {
    it('drains the backlog on a wakeup, then unsubscribes on stop', async () => {
        const {
            hub,
            delivery,
            component,
        } = setup();

        // start with an empty mailbox so the long-poll pull parks; the wakeup is what
        // picks up the message seeded afterwards.
        void component.start();
        expect(hub.wakeupListenerCount).toBe(1);

        hub.pullBatches.push([inboundMessage()]);
        hub.emitWakeup({ type: 'client', id: 'client-self' });
        await vi.waitFor(() => {
            expect(hub.acked).toHaveLength(1);
        });

        expect(delivery.delivered).toEqual([{ analysisId: 'a1', message: MESSAGE_BODY }]);
        expect(hub.acked).toEqual([['msg-1']]);

        await shutdown(component);
        expect(hub.wakeupListenerCount).toBe(0);
    });

    it('delivers and acks a backlog via the long-poll fallback, without any wakeup', async () => {
        const {
            hub,
            delivery,
            component,
        } = setup();

        hub.pullBatches.push([inboundMessage()]);

        // no emitWakeup: the long-poll pull({ wait }) must catch the pending message
        void component.start();

        await vi.waitFor(() => {
            expect(delivery.delivered).toEqual([{ analysisId: 'a1', message: MESSAGE_BODY }]);
        });
        expect(hub.acked).toEqual([['msg-1']]);

        await shutdown(component);
    });

    it('aborts the parked long-poll pull on stop', async () => {
        const { hub, component } = setup();

        void component.start();

        // the pass parks on pull({ wait }) against the empty mailbox
        await vi.waitFor(() => {
            expect(hub.pullSignals).toHaveLength(1);
        });

        const [signal] = hub.pullSignals;

        expect(signal?.aborted).toBe(false);

        // the fake never releases the parked pull on its own: the component only settles
        // because stop() aborts the request through the forwarded signal
        await shutdown(component);

        expect(signal?.aborted).toBe(true);
        expect(hub.pullSignals).toHaveLength(1);
    });

    it('delivers at once on a wakeup while the long-poll pull is parked', async () => {
        const {
            hub,
            delivery,
            component,
        } = setup({ waitMs: NEVER_MS, errorBackoffMs: NEVER_MS });

        void component.start();

        // the first pull parks
        await vi.waitFor(() => {
            expect(hub.pullSignals).toHaveLength(1);
        });

        const [parked] = hub.pullSignals;

        hub.pullBatches.push([inboundMessage()]);
        hub.emitWakeup({ type: 'client', id: 'client-self' });

        // well inside the long-poll budget and the backoff
        await vi.waitFor(() => {
            expect(hub.acked).toEqual([['msg-1']]);
        });
        expect(delivery.delivered).toEqual([{ analysisId: 'a1', message: MESSAGE_BODY }]);
        // the Hub ended the pull: aborting it could discard an answer on its way
        expect(parked?.aborted).toBe(false);

        await shutdown(component);
    });

    it('runs a pass at once on a wakeup during the error backoff', async () => {
        const { hub, component } = setup({ waitMs: NEVER_MS, errorBackoffMs: NEVER_MS });

        hub.pullFailures.push(new Error('hub unreachable'));

        void component.start();

        // the first pull failed: the loop now waits out the error backoff
        await vi.waitFor(() => {
            expect(component.status().lastErrorAt).toBeDefined();
        });
        expect(hub.pullSignals).toHaveLength(1);

        hub.emitWakeup({ type: 'client', id: 'client-self' });

        // a second pull follows at once, not after the backoff
        await vi.waitFor(() => {
            expect(hub.pullSignals).toHaveLength(2);
        });

        await shutdown(component);
    });

    it('delivers while wakeups arrive faster than a pull answers', async () => {
        const {
            hub, 
            delivery, 
            component, 
        } = setup();

        hub.pullLatencyMs = 60;
        hub.pullBatches.push([inboundMessage()]);
        void component.start();

        const timer = setInterval(() => hub.emitWakeup({ type: 'client', id: 'client-self' }), 10);

        try {
            await vi.waitFor(() => {
                expect(delivery.delivered).toHaveLength(1);
            });
        } finally {
            clearInterval(timer);
        }

        await shutdown(component);
    });

    it('delivers another analysis while a webhook hangs, and waits for it on stop', async () => {
        const {
            hub,
            crypto,
            resolver,
            delivery,
            component,
        } = setup();
        const hanging = Promise.withResolvers<void>();

        resolver.participantsByAnalysis.set('a2', [SELF, SENDER]);
        crypto.plaintextByPayload.set('cipher-2', '"hi"');
        delivery.hangAnalyses.set('a1', hanging.promise);

        hub.pullBatches.push([inboundMessage()]);
        void component.start();
        await vi.waitFor(() => {
            expect(hub.pullSignals).toHaveLength(1);
        });

        // pulled after the hanging message, which the Hub still answers
        hub.pullBatches.push([
            inboundMessage(),
            inboundMessage({
                id: 'msg-2', 
                data: 'cipher-2', 
                metadata: { analysisId: 'a2' }, 
            }),
        ]);
        hub.emitWakeup({ type: 'client', id: 'client-self' });

        await vi.waitFor(() => {
            expect(delivery.delivered).toEqual([{ analysisId: 'a2', message: 'hi' }]);
        }, { timeout: 3_000 });
        expect(delivery.calls.filter((analysisId) => analysisId === 'a1')).toHaveLength(1);

        await component.stop();

        let settled = false;
        const settling = component.settled?.().then(() => {
            settled = true;
        });

        await new Promise((resolve) => {
            setTimeout(resolve, 20);
        });
        expect(settled).toBe(false);

        hanging.resolve();
        await settling;
        expect(hub.acked).toContainEqual(['msg-1']);
    });

    describe('reading past unacked messages', () => {
        /** a UUIDv7 of the given millisecond */
        function idAt(time: number): string {
            return `01900000-${time.toString(16).padStart(4, '0')}-7000-8000-000000000000`;
        }

        function message(id: string, analysisId: string) {
            return inboundMessage({ id, metadata: { analysisId } });
        }

        function setupMailbox(pullLimit: number) {
            const context = setup({
                hub: new FakeMailboxHubClient(), 
                waitMs: 200, 
                pullLimit, 
            });

            context.resolver.participantsByAnalysis.set('a2', [SELF, SENDER]);

            return context;
        }

        it('starts every pull at the oldest message while nothing is left unacked', async () => {
            const { hub, component } = setupMailbox(2);

            hub.mailbox = Array.from({ length: 5 }, (_, i) => message(idAt(i), 'a1'));
            void component.start();

            await vi.waitFor(() => {
                expect(hub.mailbox).toEqual([]);
            });
            await shutdown(component);

            expect(hub.queries.every((query) => query.after === undefined)).toBe(true);
        });

        it('delivers a message stored with a smaller id than one already read', async () => {
            const {
                hub, 
                delivery, 
                component, 
            } = setupMailbox(2);
            const late = idAt(0);

            delivery.unsubscribed.add('a1');
            hub.mailbox = Array.from({ length: 3 }, (_, i) => message(idAt(i + 1), 'a1'));
            void component.start();
            await vi.waitFor(() => {
                expect(hub.queries.some((query) => query.after === hub.mailbox[2]!.id)).toBe(true);
            });

            hub.mailbox.push(message(late, 'a2'));
            await vi.waitFor(() => {
                expect(delivery.delivered).toHaveLength(1);
            }, { timeout: 3_000 });
            await shutdown(component);
        });

        it('keeps the order of an analysis whose webhook is slow', async () => {
            const {
                hub, 
                crypto, 
                delivery, 
                component, 
            } = setupMailbox(1);
            const slow = Promise.withResolvers<void>();

            hub.mailbox = Array.from({ length: 4 }, (_, i) => {
                crypto.plaintextByPayload.set(`slow-${i}`, String(i));

                return { ...message(idAt(i), 'a1'), data: `slow-${i}` };
            });
            delivery.hangAnalyses.set('a1', slow.promise);
            void component.start();
            setTimeout(slow.resolve, 800);

            await vi.waitFor(() => {
                expect(delivery.delivered).toHaveLength(4);
            }, { timeout: 4_000 });
            await shutdown(component);

            expect(delivery.delivered.map((entry) => entry.message)).toEqual([0, 1, 2, 3]);
        });

        it('does not read past ids that are not ordered by time', async () => {
            const {
                hub, 
                delivery, 
                component, 
            } = setupMailbox(2);

            delivery.unsubscribed.add('a1');
            hub.mailbox = Array.from({ length: 3 }, () => message(randomUUID(), 'a1'));
            void component.start();

            await vi.waitFor(() => {
                expect(hub.queries.length).toBeGreaterThan(1);
            }, { timeout: 3_000 });
            await shutdown(component);

            expect(hub.queries.every((query) => query.after === undefined)).toBe(true);
        });
    });
});
