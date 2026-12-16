/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import {
    chmod,
    mkdtemp,
    rm,
    writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
} from 'vitest';
import { SqliteSubscriptionStore } from '../../../../src/adapters/delivery/index.ts';

/** `synchronous` is a setting of the connection, so only the store's own can tell it. */
class InspectableStore extends SqliteSubscriptionStore {
    pragma(name: string): unknown {
        return this.database.prepare(`PRAGMA ${name}`).get()?.[name];
    }
}

describe('adapters/delivery/sqlite-store', () => {
    let directory: string;

    beforeEach(async () => {
        directory = await mkdtemp(path.join(tmpdir(), 'messenger-'));
    });

    afterEach(async () => {
        await rm(directory, { recursive: true });
    });

    it('keeps subscriptions across a restart', async () => {
        const first = new SqliteSubscriptionStore(directory);

        await first.add({ analysisId: 'a1', webhookUrl: 'http://one/' });
        first.close();

        const second = new SqliteSubscriptionStore(directory);

        expect(await second.findMany('a1')).toEqual([{ analysisId: 'a1', webhookUrl: 'http://one/' }]);
        second.close();
    });

    it('adds a subscription once and removes by URL or by analysis', async () => {
        const store = new SqliteSubscriptionStore(path.join(directory, 'created', 'on-demand'));

        await store.add({ analysisId: 'a1', webhookUrl: 'http://one/' });
        await store.add({ analysisId: 'a1', webhookUrl: 'http://one/' });
        await store.add({ analysisId: 'a1', webhookUrl: 'http://two/' });
        await store.add({ analysisId: 'a1', webhookUrl: 'http://three/' });
        await store.add({ analysisId: 'a2', webhookUrl: 'http://one/' });
        expect(await store.findMany('a1')).toHaveLength(3);

        await store.remove('a1', 'http://one/');
        expect((await store.findMany('a1')).map((entry) => entry.webhookUrl)).toEqual(['http://two/', 'http://three/']);

        await store.removeAll('a1', new Date(5_000));
        expect(await store.findMany('a1')).toEqual([]);
        expect(await store.findMany('a2')).toHaveLength(1);
        store.close();
    });

    it('remembers the last stop of an analysis across a restart, for two days', async () => {
        const day = 24 * 60 * 60 * 1_000;
        const first = new SqliteSubscriptionStore(directory);

        await first.removeAll('a1', new Date(0));
        await first.removeAll('a1', new Date(day));
        first.close();

        const second = new SqliteSubscriptionStore(directory);

        expect(await second.findStoppedAt('a1')).toEqual(new Date(day));
        expect(await second.findStoppedAt('a2')).toBeUndefined();

        await second.removeAll('a2', new Date(4 * day));
        expect(await second.findStoppedAt('a1')).toBeUndefined();
        second.close();
    });

    it('applies a stop completely or not at all', async () => {
        const store = new SqliteSubscriptionStore(directory);

        await store.add({ analysisId: 'a1', webhookUrl: 'http://one/' });

        const other = new DatabaseSync(path.join(directory, 'messenger.sqlite'));

        other.exec(`
            CREATE TRIGGER fail_delete BEFORE DELETE ON webhook_subscriptions
            BEGIN SELECT RAISE(ABORT, 'delete failed'); END
        `);

        await expect(store.removeAll('a1', new Date(5_000))).rejects.toThrow('delete failed');
        expect(await store.findStoppedAt('a1')).toBeUndefined();
        expect(await store.findMany('a1')).toHaveLength(1);

        // the failed stop leaves no transaction open
        other.exec('DROP TRIGGER fail_delete');
        other.close();
        await store.removeAll('a1', new Date(6_000));
        expect(await store.findStoppedAt('a1')).toEqual(new Date(6_000));
        expect(await store.findMany('a1')).toEqual([]);
        store.close();
    });

    it('commits without waiting for the disk, also on a database of an earlier version', () => {
        const earlier = new DatabaseSync(path.join(directory, 'messenger.sqlite'));

        earlier.exec('PRAGMA journal_mode = DELETE; PRAGMA user_version = 1');
        earlier.close();

        const store = new InspectableStore(directory);

        expect(store.pragma('journal_mode')).toBe('wal');
        // 1 = NORMAL
        expect(store.pragma('synchronous')).toBe(1);
        store.close();
    });

    it('names the file and the variable when the directory cannot be used', async () => {
        const file = path.join(directory, 'file');

        await writeFile(file, '');

        expect(() => new SqliteSubscriptionStore(file)).toThrow(/WRITABLE_DIRECTORY_PATH/);
    });

    it('fails on a read-only database file', async () => {
        new SqliteSubscriptionStore(directory).close();
        await chmod(path.join(directory, 'messenger.sqlite'), 0o444);

        // root ignores file modes
        if (process.getuid?.() !== 0) {
            expect(() => new SqliteSubscriptionStore(directory)).toThrow(/WRITABLE_DIRECTORY_PATH/);
        }
    });
});
