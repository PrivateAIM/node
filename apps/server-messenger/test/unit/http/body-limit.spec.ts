/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import {
    JSON_BODY_LIMIT,
    mountDecoratorsMiddleware,
    mountErrorMiddleware,
    mountMiddlewares,
} from '@privateaim/server-http-kit';
import { DBody, DController, DPost } from '@routup/decorators';
import { App } from 'routup';
import { describe, expect, it } from 'vitest';

@DController('/echo')
class EchoController {
    @DPost('')
    async echo(@DBody() body: { message: string }) {
        return { length: body.message.length };
    }
}

function createApp(): App {
    const app = new App();

    mountMiddlewares(app, { basic: true });
    mountDecoratorsMiddleware(app, { controllers: [EchoController] });

    mountErrorMiddleware(app);

    return app;
}

/**
 * A JSON body of exactly `size` bytes.
 */
function createBody(size: number): string {
    const overhead = JSON.stringify({ message: '' }).length;

    return JSON.stringify({ message: 'a'.repeat(size - overhead) });
}

function post(app: App, body: string) {
    return app.fetch(new Request('http://localhost/echo', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
    }));
}

describe('http/body-limit', () => {
    it('limits JSON bodies to 1 MiB', () => {
        expect(JSON_BODY_LIMIT).toBe(1_048_576);
    });

    it('passes a body at the limit to the route', async () => {
        const body = createBody(JSON_BODY_LIMIT);

        expect(body.length).toBe(JSON_BODY_LIMIT);

        const response = await post(createApp(), body);

        expect(response.status).toBe(200);
    });

    it('rejects a body over the limit with 413', async () => {
        const response = await post(createApp(), createBody(JSON_BODY_LIMIT + 1));

        expect(response.status).toBe(413);
        expect(await response.json()).toMatchObject({
            statusCode: 413,
            code: 'payload_too_large',
        });
    });
});
