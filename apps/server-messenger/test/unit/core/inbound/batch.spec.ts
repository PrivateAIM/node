/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import {
    describe,
    expect,
    it,
} from 'vitest';
import { InboundBatchProcessor } from '../../../../src/core/inbound/index.ts';
import { ParticipantResolver } from '../../../../src/adapters/core/index.ts';
import { FakeAnalysisNodeProvider } from '../../adapters/core/fake-analysis-node-provider.ts';
import { FakeParticipantResolver } from '../messaging/fake-participant-resolver.ts';
import { FakeInboundCryptoService } from './fake-crypto-service.ts';
import { FakeDeliveryService } from './fake-delivery-service.ts';
import { FakeInboundHubClient } from './fake-hub.ts';
import {
    MESSAGE_BODY,
    SELF,
    SENDER,
    inboundMessage,
} from './fixtures.ts';

const HOUR = 60 * 60_000;

function setup() {
    const hub = new FakeInboundHubClient();
    const crypto = new FakeInboundCryptoService();
    const resolver = new FakeParticipantResolver();
    const delivery = new FakeDeliveryService();
    const clock = { now: 1_000_000 };

    resolver.participantsByAnalysis.set('a1', [SELF, SENDER]);
    crypto.plaintextByPayload.set('cipher-1', JSON.stringify(MESSAGE_BODY));

    const processor = new InboundBatchProcessor(
        {
            hub,
            crypto,
            resolver,
            delivery,
        },
        { maxAttempts: 3, now: () => clock.now },
    );

    return {
        hub,
        crypto,
        resolver,
        delivery,
        processor,
        clock,
    };
}

describe('core/inbound/batch', () => {
    it('resolves the sender key, decrypts, delivers, and acks a message', async () => {
        const {
            crypto,
            delivery,
            hub,
            processor,
        } = setup();

        const acked = await processor.processBatch([inboundMessage()]);

        expect(acked).toEqual(['msg-1']);
        // the analysis is bound into the open's key derivation (HKDF info)
        expect(crypto.openCalls).toEqual([{
            payload: 'cipher-1', 
            senderPublicKey: 'pk-b', 
            info: 'a1', 
        }]);
        expect(delivery.delivered).toEqual([{ analysisId: 'a1', message: MESSAGE_BODY }]);
        expect(hub.acked).toEqual([['msg-1']]);
    });

    it('dead-letters a permanently undecryptable message and still delivers the rest', async () => {
        const {
            crypto,
            delivery,
            hub,
            processor,
        } = setup();

        crypto.undecryptable.add('cipher-bad');
        crypto.plaintextByPayload.set('cipher-2', JSON.stringify({ ok: true }));

        const acked = await processor.processBatch([
            inboundMessage({ id: 'bad', data: 'cipher-bad' }),
            inboundMessage({ id: 'good', data: 'cipher-2' }),
        ]);

        // a decrypt failure is permanent → dropped (acked away), not retried forever
        expect(acked).toEqual(['bad', 'good']);
        expect(processor.droppedCount).toBe(1);
        expect(delivery.delivered.map((entry) => entry.message)).toEqual([{ ok: true }]);
        expect(hub.acked).toEqual([['bad', 'good']]);
    });

    it('drops permanent failures (no analysisId / ciphertext / unknown sender) on the first attempt', async () => {
        const {
            delivery,
            hub,
            processor,
        } = setup();

        const acked = await processor.processBatch([
            inboundMessage({ id: 'no-analysis', metadata: null }),
            inboundMessage({ id: 'no-cipher', data: null }),
            inboundMessage({ id: 'stranger', senderId: 'client-stranger' }),
        ]);

        expect(acked).toEqual(['no-analysis', 'no-cipher', 'stranger']);
        expect(processor.droppedCount).toBe(3);
        expect(delivery.delivered).toEqual([]);
        expect(hub.acked.flat()).toEqual(['no-analysis', 'no-cipher', 'stranger']);
    });

    it('retries a transient delivery failure and dead-letters it only after maxAttempts', async () => {
        const {
            clock,
            delivery,
            hub,
            processor,
        } = setup();

        delivery.failAnalyses.add('a1'); // webhook outage — transient

        // attempts 1 and 2 (< maxAttempts=3): left unacked for redelivery
        expect(await processor.processBatch([inboundMessage()])).toEqual([]);
        clock.now += HOUR / 10;
        expect(await processor.processBatch([inboundMessage()])).toEqual([]);
        clock.now += HOUR / 10;
        expect(processor.droppedCount).toBe(0);
        expect(hub.acked).toEqual([]);

        // attempt 3 reaches the cap → dead-lettered (acked to drop)
        expect(await processor.processBatch([inboundMessage()])).toEqual(['msg-1']);
        expect(processor.droppedCount).toBe(1);
        expect(hub.acked).toEqual([['msg-1']]);
    });

    it('resets the attempt count after a recovered transient failure', async () => {
        const {
            clock,
            delivery,
            processor,
        } = setup();

        delivery.failAnalyses.add('a1');

        await processor.processBatch([inboundMessage()]); // attempt 1, unacked
        clock.now += HOUR / 10;
        await processor.processBatch([inboundMessage()]); // attempt 2, unacked
        clock.now += HOUR / 10;

        delivery.failAnalyses.delete('a1'); // outage recovers

        const acked = await processor.processBatch([inboundMessage()]);

        // delivered on recovery, dropped nothing, and the counter is cleared for the id
        expect(acked).toEqual(['msg-1']);
        expect(processor.droppedCount).toBe(0);

        // a subsequent transient failure starts counting from one again
        delivery.failAnalyses.add('a1');
        expect(await processor.processBatch([inboundMessage()])).toEqual([]);
        expect(processor.droppedCount).toBe(0);
    });

    it('does not attempt a failed message again before its retry is due', async () => {
        const {
            clock, 
            delivery, 
            processor, 
        } = setup();

        delivery.failAnalyses.add('a1');
        await processor.processBatch([inboundMessage()]);
        delivery.failAnalyses.delete('a1');

        expect(processor.getRetryDelay([inboundMessage()])).toBe(1_000);
        expect(await processor.processBatch([inboundMessage()])).toEqual([]);
        expect(delivery.delivered).toEqual([]);

        clock.now += 1_000;

        expect(await processor.processBatch([inboundMessage()])).toEqual(['msg-1']);
    });

    it('keeps a message without a subscriber however often it is retried, then delivers it', async () => {
        const {
            clock,
            crypto,
            delivery,
            hub,
            processor,
        } = setup();

        delivery.unsubscribed.add('a1');

        for (let i = 0; i < 50; i += 1) {
            await processor.processBatch([inboundMessage()]);
            clock.now += 30_000;
        }

        expect(hub.acked).toEqual([]);
        expect(processor.droppedCount).toBe(0);
        // waiting costs no decryption
        expect(crypto.openCalls).toEqual([]);

        delivery.unsubscribed.delete('a1');

        expect(await processor.processBatch([inboundMessage()])).toEqual(['msg-1']);
        expect(delivery.delivered).toHaveLength(1);
    });

    it('delivers another analysis while one has no subscriber', async () => {
        const {
            crypto,
            delivery,
            processor,
            resolver,
        } = setup();

        resolver.participantsByAnalysis.set('a2', [SELF, SENDER]);
        crypto.plaintextByPayload.set('cipher-2', '"hi"');
        delivery.unsubscribed.add('a1');

        expect(await processor.processBatch([
            inboundMessage(),
            inboundMessage({
                id: 'msg-2', 
                data: 'cipher-2', 
                metadata: { analysisId: 'a2' }, 
            }),
        ])).toEqual(['msg-2']);
    });

    it('keeps messages through an outage of server-core, however long', async () => {
        const {
            clock,
            delivery,
            hub,
            processor,
            resolver,
        } = setup();

        resolver.error = new Error('server-core unreachable');

        for (let i = 0; i < 50; i += 1) {
            await processor.processBatch([inboundMessage()]);
            clock.now += 30_000;
        }

        expect(hub.acked).toEqual([]);
        expect(processor.droppedCount).toBe(0);

        resolver.error = undefined;

        expect(await processor.processBatch([inboundMessage()])).toEqual(['msg-1']);
        expect(delivery.delivered).toHaveLength(1);
    });

    it('repeats only the ack when it failed, not the delivery', async () => {
        const {
            clock,
            delivery,
            hub,
            processor,
        } = setup();

        hub.ackFailures.push(new Error('hub unreachable'));

        expect(await processor.processBatch([inboundMessage()])).toEqual([]);
        expect(processor.getRetryDelay([inboundMessage()])).toBe(1_000);

        clock.now += 1_000;

        expect(await processor.processBatch([inboundMessage()])).toEqual(['msg-1']);
        expect(delivery.delivered).toHaveLength(1);
    });

    it('does not deliver again when the ack succeeds only hours later', async () => {
        const {
            clock,
            delivery,
            hub,
            processor,
        } = setup();

        hub.ackFailures.push(new Error('hub unreachable'));
        await processor.processBatch([inboundMessage()]);
        clock.now += 20 * HOUR;

        expect(await processor.processBatch([inboundMessage()])).toEqual(['msg-1']);
        expect(delivery.delivered).toHaveLength(1);
    });

    it('never drops a message because the subscription store fails', async () => {
        const {
            clock,
            delivery,
            hub,
            processor,
        } = setup();

        delivery.storeError = new Error('database is locked');

        for (let i = 0; i < 10; i += 1) {
            await processor.processBatch([inboundMessage()]);
            clock.now += 30_000;
        }

        expect(delivery.calls.length).toBeGreaterThan(3);
        expect(hub.acked).toEqual([]);
        expect(processor.droppedCount).toBe(0);
    });

    it.each([
        ['is missing from the cached participants', [SELF]],
        ['has changed its key since', [SELF, { ...SENDER, publicKey: 'pk-old' }]],
        ['has approved since', [SELF, { ...SENDER, approvalStatus: null }]],
        ['was rejected before', [SELF, { ...SENDER, approvalStatus: 'rejected' as const }]],
    ])('looks the sender up again when it %s', async (_name, outdated) => {
        const {
            crypto, 
            processor, 
            resolver, 
        } = setup();

        resolver.outdatedByAnalysis.set('a1', outdated);
        crypto.rejectedKeys.add('pk-old');

        expect(await processor.processBatch([inboundMessage()])).toEqual(['msg-1']);
        expect(processor.droppedCount).toBe(0);
    });

    it('tries the rest of an analysis later when its webhook fails', async () => {
        const {
            clock, 
            delivery, 
            processor, 
        } = setup();
        const batch = [inboundMessage(), inboundMessage({ id: 'msg-2' })];

        delivery.failAnalyses.add('a1');
        await processor.processBatch(batch);
        expect(delivery.calls).toHaveLength(1);
        expect(processor.getRetryDelay(batch)).toBe(1_000);

        delivery.failAnalyses.delete('a1');
        clock.now += 1_000;
        expect(await processor.processBatch(batch)).toEqual(['msg-1', 'msg-2']);
    });

    it('starts no further message once stopped', async () => {
        const { delivery, processor } = setup();

        expect(await processor.processBatch([inboundMessage()], AbortSignal.abort())).toEqual([]);
        expect(delivery.calls).toEqual([]);
    });

    it('drops a message sent before the analysis stopped, also without a subscriber', async () => {
        const { delivery, processor } = setup();

        delivery.stops.set('a1', new Date('2026-01-01T12:00:00.000Z'));
        delivery.unsubscribed.add('a1');

        expect(await processor.processBatch([
            inboundMessage({ id: 'before', createdAt: '2026-01-01T11:59:59.999Z' }),
            inboundMessage({ id: 'after', createdAt: '2026-01-01T12:00:00.001Z' }),
        ])).toEqual(['before']);

        delivery.unsubscribed.delete('a1');

        expect(await processor.processBatch([
            inboundMessage({ id: 'later', createdAt: '2026-01-01T12:00:01.000Z' }),
        ])).toEqual(['later']);
        expect(delivery.delivered).toHaveLength(1);
    });

    it('drops a message whose analysis stops and restarts while its sender is looked up', async () => {
        const {
            delivery, 
            processor, 
            resolver, 
        } = setup();
        const lookup = Promise.withResolvers<void>();
        const { resolve } = resolver;

        resolver.resolve = async (...args) => {
            await lookup.promise;

            return resolve(...args);
        };

        const batch = processor.processBatch([inboundMessage()]);

        // the next run has subscribed already: the fake lists a subscription
        delivery.stops.set('a1', new Date('2026-01-01T12:00:00.000Z'));
        lookup.resolve();

        expect(await batch).toEqual(['msg-1']);
        expect(delivery.delivered).toEqual([]);
    });

    describe('sender check', () => {
        it.each([
            ['an unknown sender', { senderId: 'client-stranger' }],
            ['an unknown analysis', { metadata: { analysisId: 'made-up' } }],
        ])('drops a message of %s, also without a subscriber', async (_name, overrides) => {
            const { delivery, processor } = setup();

            delivery.unsubscribed.add('a1');
            delivery.unsubscribed.add('made-up');

            expect(await processor.processBatch([inboundMessage(overrides)])).toEqual(['msg-1']);
            expect(processor.droppedCount).toBe(1);
            expect(delivery.calls).toEqual([]);
        });

        it('drops a message whose analysis id is not a string', async () => {
            const { hub, processor } = setup();
            const metadata: Record<string, any> = { analysisId: { id: 'a1' } };

            expect(await processor.processBatch([inboundMessage({ metadata })])).toEqual(['msg-1']);
            expect(hub.acked).toEqual([['msg-1']]);
        });

        it.each([true, false])('drops a message of a node that rejected (subscribed: %s)', async (isSubscribed) => {
            const {
                delivery, 
                processor, 
                resolver, 
            } = setup();

            resolver.participantsByAnalysis.set('a1', [SELF, { ...SENDER, approvalStatus: 'rejected' }]);

            if (!isSubscribed) {
                delivery.unsubscribed.add('a1');
            }

            expect(await processor.processBatch([inboundMessage()])).toEqual(['msg-1']);
            expect(delivery.calls).toEqual([]);
        });

        it('holds a message of a node that has not approved, then delivers it', async () => {
            const {
                clock,
                delivery,
                hub,
                processor,
                resolver,
            } = setup();

            resolver.participantsByAnalysis.set('a1', [SELF, { ...SENDER, approvalStatus: null }]);

            for (let i = 0; i < 50; i += 1) {
                await processor.processBatch([inboundMessage()]);
                clock.now += 30_000;
            }

            expect(hub.acked).toEqual([]);
            expect(processor.droppedCount).toBe(0);
            expect(delivery.calls).toEqual([]);

            resolver.participantsByAnalysis.set('a1', [SELF, SENDER]);

            expect(await processor.processBatch([inboundMessage()])).toEqual(['msg-1']);
            expect(delivery.delivered).toHaveLength(1);
        });

        it('delivers the messages of an approved node behind those of one that has not approved', async () => {
            const { processor, resolver } = setup();

            resolver.participantsByAnalysis.set('a1', [SELF, SENDER, {
                ...SENDER,
                nodeId: 'node-c',
                clientId: 'client-c',
                approvalStatus: null,
            }]);

            expect(await processor.processBatch([
                inboundMessage({ id: 'open', senderId: 'client-c' }),
                inboundMessage({ id: 'approved' }),
            ])).toEqual(['approved']);
        });

        it('asks server-core once per analysis and batch, with and without a cached answer', async () => {
            const hub = new FakeInboundHubClient();
            const crypto = new FakeInboundCryptoService();
            const provider = new FakeAnalysisNodeProvider();
            const processor = new InboundBatchProcessor({
                hub,
                crypto,
                resolver: new ParticipantResolver({ provider, selfClientId: SELF.clientId }),
                delivery: new FakeDeliveryService(),
            });
            const strangers = (prefix: string) => Array.from({ length: 20 }, (_, i) => inboundMessage({
                id: `${prefix}-${i}`,
                senderId: `client-${i}`,
            }));

            provider.nodesByAnalysis.set('a1', [{
                id: SENDER.nodeId,
                type: SENDER.nodeType,
                clientId: SENDER.clientId,
                publicKey: SENDER.publicKey,
                approvalStatus: 'approved',
            }]);
            crypto.undecryptable.add('cipher-bad');

            await processor.processBatch([...strangers('first'), inboundMessage({ id: 'bad', data: 'cipher-bad' })]);

            expect(processor.droppedCount).toBe(21);
            expect(provider.calls).toEqual(['a1']);

            // the cached answer is older than this batch now
            await new Promise((resolve) => {
                setTimeout(resolve, 5);
            });
            await processor.processBatch(strangers('second'));

            expect(processor.droppedCount).toBe(41);
            expect(provider.calls).toEqual(['a1', 'a1']);
        });

        it('holds a message without a subscriber while server-core is unreachable', async () => {
            const {
                clock,
                delivery,
                hub,
                processor,
                resolver,
            } = setup();

            delivery.unsubscribed.add('a1');
            resolver.error = new Error('server-core unreachable');

            for (let i = 0; i < 50; i += 1) {
                await processor.processBatch([inboundMessage(), inboundMessage({ id: 'msg-2' })]);
                clock.now += 30_000;
            }

            expect(hub.acked).toEqual([]);
            expect(processor.droppedCount).toBe(0);

            resolver.error = undefined;
            delivery.unsubscribed.delete('a1');

            expect(await processor.processBatch([inboundMessage(), inboundMessage({ id: 'msg-2' })])).toEqual(['msg-1', 'msg-2']);
        });
    });
});
