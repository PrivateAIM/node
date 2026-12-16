/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { IWebhookSubscriptionStore, WebhookSubscription } from '../../core/delivery/index.ts';

const FILE_NAME = 'messenger.sqlite';

/** Longer than the Hub keeps a message (24 h), so no message older than the stop is left. */
const STOP_RETENTION_MS = 48 * 60 * 60 * 1_000;

/**
 * Webhook subscriptions in a SQLite file (`node:sqlite`), opened on construction so that a
 * missing or read-only directory fails the startup instead of the first subscribe.
 *
 * `node:sqlite` is synchronous: while a write waits for the disk, the process answers nothing,
 * health probes included. WAL with `synchronous = NORMAL` waits only at a checkpoint, not at
 * each commit. A power loss may undo the last commits; a crash of the process does not.
 */
export class SqliteSubscriptionStore implements IWebhookSubscriptionStore {
    protected database: DatabaseSync;

    constructor(directory: string) {
        const file = path.resolve(directory, FILE_NAME);

        try {
            mkdirSync(path.dirname(file), { recursive: true });

            this.database = new DatabaseSync(file);
            // before the first write, so that the startup also does the sync of a new WAL file
            this.database.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL');
            this.database.exec(`
                CREATE TABLE IF NOT EXISTS webhook_subscriptions (
                    id INTEGER PRIMARY KEY,
                    analysis_id TEXT NOT NULL,
                    webhook_url TEXT NOT NULL,
                    UNIQUE (analysis_id, webhook_url)
                );
                CREATE TABLE IF NOT EXISTS analysis_stops (
                    analysis_id TEXT PRIMARY KEY,
                    stopped_at INTEGER NOT NULL
                )
            `);
            // the schema version; the write also fails on a read-only file, which CREATE TABLE
            // IF NOT EXISTS does not notice
            this.database.exec('PRAGMA user_version = 1');
        } catch (error) {
            throw new Error(`The subscription database ${file} cannot be opened for writing (WRITABLE_DIRECTORY_PATH).`, { cause: error });
        }
    }

    async add({ analysisId, webhookUrl }: WebhookSubscription): Promise<void> {
        this.database
            .prepare('INSERT OR IGNORE INTO webhook_subscriptions (analysis_id, webhook_url) VALUES (?, ?)')
            .run(analysisId, webhookUrl);
    }

    async remove(analysisId: string, webhookUrl: string): Promise<void> {
        this.database
            .prepare('DELETE FROM webhook_subscriptions WHERE analysis_id = ? AND webhook_url = ?')
            .run(analysisId, webhookUrl);
    }

    async removeAll(analysisId: string, stoppedAt: Date): Promise<void> {
        this.database.exec('BEGIN IMMEDIATE');

        try {
            this.database
                .prepare('INSERT OR REPLACE INTO analysis_stops (analysis_id, stopped_at) VALUES (?, ?)')
                .run(analysisId, stoppedAt.getTime());
            this.database
                .prepare('DELETE FROM analysis_stops WHERE stopped_at < ?')
                .run(stoppedAt.getTime() - STOP_RETENTION_MS);
            this.database
                .prepare('DELETE FROM webhook_subscriptions WHERE analysis_id = ?')
                .run(analysisId);
            this.database.exec('COMMIT');
        } catch (error) {
            // some errors (a full disk) have already rolled it back
            if (this.database.isTransaction) {
                this.database.exec('ROLLBACK');
            }

            throw error;
        }
    }

    async findStoppedAt(analysisId: string): Promise<Date | undefined> {
        const row = this.database
            .prepare('SELECT stopped_at FROM analysis_stops WHERE analysis_id = ?')
            .get(analysisId);

        return row ? new Date(Number(row.stopped_at)) : undefined;
    }

    async findMany(analysisId: string): Promise<WebhookSubscription[]> {
        const rows = this.database
            .prepare('SELECT webhook_url FROM webhook_subscriptions WHERE analysis_id = ? ORDER BY id')
            .all(analysisId);

        return rows.map((row) => ({ analysisId, webhookUrl: String(row.webhook_url) }));
    }

    close(): void {
        this.database.close();
    }
}
