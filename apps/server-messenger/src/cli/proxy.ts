/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import http from 'node:http';

const PROXY_ENV_NAMES = ['http_proxy', 'https_proxy', 'no_proxy'] as const;

/**
 * Routes every outbound request of the process through `HTTP_PROXY` / `HTTPS_PROXY`, except
 * the hosts in `NO_PROXY`, with Node's own proxy support.
 *
 * The variables are removed from the environment afterwards: hapic reads them too, and its
 * proxy dispatcher (node-fetch-native 1.6, undici 7) is refused by the `fetch` of Node 26
 * (undici 8, "invalid onError method"), so every request would fail.
 *
 * Answers a function that turns the proxy off again.
 */
export function applyProxyEnvironment(env: NodeJS.ProcessEnv = process.env): () => void {
    const proxyEnv: Record<string, string> = {};

    for (const name of PROXY_ENV_NAMES) {
        const value = env[name] || env[name.toUpperCase()];

        if (value) {
            proxyEnv[name] = value;
        }

        delete env[name];
        delete env[name.toUpperCase()];
    }

    if (proxyEnv.http_proxy || proxyEnv.https_proxy) {
        try {
            return http.setGlobalProxyFromEnv(proxyEnv);
        } catch {
            // neither the value nor the cause, which repeats it: it may carry credentials
            throw new Error('HTTP_PROXY and HTTPS_PROXY must be URLs including the scheme, e.g. http://proxy:3128.');
        }
    }

    return () => {};
}
