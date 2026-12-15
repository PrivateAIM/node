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

/**
 * Webhook subscriptions in a SQLite file (`node:sqlite`), opened on construction so that a
 * missing or read-only directory fails the startup instead of the first subscribe.
 */
export class SqliteSubscriptionStore implements IWebhookSubscriptionStore {
    protected database: DatabaseSync;

    constructor(directory: string) {
        const file = path.resolve(directory, FILE_NAME);

        try {
            mkdirSync(path.dirname(file), { recursive: true });

            this.database = new DatabaseSync(file);
            this.database.exec(`
                CREATE TABLE IF NOT EXISTS webhook_subscriptions (
                    id INTEGER PRIMARY KEY,
                    analysis_id TEXT NOT NULL,
                    webhook_url TEXT NOT NULL,
                    UNIQUE (analysis_id, webhook_url)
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

    async removeAll(analysisId: string): Promise<void> {
        this.database
            .prepare('DELETE FROM webhook_subscriptions WHERE analysis_id = ?')
            .run(analysisId);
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
