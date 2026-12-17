/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { IContainer } from 'eldin';
import type { IModule } from 'orkos';
import fs from 'node:fs';
import path from 'node:path';
import { TokenVerifier } from '@authup/server-adapter-kit';
import { Client } from 'hapic';
import { App, defineCoreHandler, serve } from 'routup';
import {
    EnvironmentName,
    HTTPClientTimeout,
    Health,
    HealthInjectionKey,
    LoggerInjectionKey,
    createHealthLogObserver,
} from '@privateaim/server-kit';
import {
    mountDecoratorsMiddleware,
    mountErrorMiddleware,
    mountHealthRoutes,
    mountMiddlewares,
} from '@privateaim/server-http-kit';
import { TokenPermissionGateway } from '../../../adapters/authz/index.ts';
import { createPermissionEvaluatorFactory } from '../../../adapters/http/middleware/index.ts';
import { PACKAGE_PATH } from '../../../constants.ts';
import { ConfigInjectionKey } from '../config/constants.ts';
import { createControllers } from './controller.ts';
import type { HTTPServer } from './types.ts';
import { HTTPInjectionKey } from './constants.ts';

export class HTTPModule implements IModule {
    readonly name = 'http';

    // the ports the controllers resolve (hub, crypto, delivery, participant resolver, analysis lookup)
    readonly dependencies: string[] = ['config', 'hub', 'crypto', 'delivery', 'coreClient'];

    private instance: HTTPServer | undefined;

    async setup(container: IContainer): Promise<void> {
        const config = container.resolve(ConfigInjectionKey);
        const logger = container.resolve(LoggerInjectionKey);

        // the client address (rate-limit key) is derived from X-Forwarded-For under TRUST_PROXY
        const app = new App({ options: { trustProxy: config.trustProxy } });

        const isTestEnvironment = config.env === EnvironmentName.TEST;

        // GET /livez + GET /readyz, mounted before every middleware so probes stay
        // unauthenticated and unthrottled. Both fail until the CLI marks the application
        // started; readiness also fails from the stop signal on (see the start command).
        const health = new Health({ onReadinessChange: createHealthLogObserver(logger) });

        container.register(HealthInjectionKey, { useValue: health });
        mountHealthRoutes(app, health);

        // `/healthz` is kept as an alias of the liveness probe for existing deployments
        // (same answer as `GET /livez`).
        app.get('/healthz', defineCoreHandler(async (event) => {
            const report = await health.checkLiveness();

            event.response.status = report.healthy ? 200 : 503;
            event.response.headers.set('cache-control', 'no-store');

            return report;
        }));

        // Path of the Java broker, still called by node-hub-api-adapter. Removal: PrivateAIM/node#56
        app.get('/actuator/health', defineCoreHandler(async (event) => {
            const report = await health.checkLiveness();

            event.response.status = report.healthy ? 200 : 503;
            event.response.headers.set('cache-control', 'no-store');

            return { status: report.healthy ? 'UP' : 'DOWN' };
        }));

        // Read by node-hub-api-adapter, which reports version and uptime (seconds) to the Hub.
        const pkg = JSON.parse(await fs.promises.readFile(path.join(PACKAGE_PATH, 'package.json'), { encoding: 'utf8' }));

        app.get('/', defineCoreHandler(() => ({
            version: pkg.version,
            uptime: Math.floor(process.uptime()),
        })));

        const controllers = createControllers(container);

        // Container tokens are verified locally against the key of the realm that signed them
        // (`/jwks`): Authup answers introspection only to a client allowed to introspect, and
        // the node client is not. `iss` is not compared: the key is always read from this Authup,
        // whose configured public URL may differ from the one used here. Capabilities are checked with the caller's own token.
        const tokenVerifier = new TokenVerifier({ baseURL: config.authupURL });
        const authupClient = new Client({ baseURL: config.authupURL, timeout: HTTPClientTimeout.SERVICE });
        const permissionGateway = new TokenPermissionGateway({ client: authupClient });

        mountMiddlewares(app, {
            basic: true,
            cors: true,
            prometheus: !isTestEnvironment,
            // with a trustProxy that cannot be forged (false, a hop count or an allowlist)
            // this also caps failed authentications per address before token verification
            rateLimit: isTestEnvironment ? false : { trustProxy: config.trustProxy },
            authorization: {
                tokenVerifier,
                permissionEvaluator: createPermissionEvaluatorFactory(permissionGateway),
            },
            swagger: false,
        });

        mountDecoratorsMiddleware(app, { controllers });

        mountErrorMiddleware(app, { logger });

        logger.debug('Starting http server...');

        const server = serve(app, {
            port: config.port,
            hostname: '0.0.0.0',
            silent: true,
            gracefulShutdown: false,
        });

        await server.ready();

        this.instance = server;

        if (server.url) {
            logger.debug(`Listening on ${server.url}`);
        }

        container.register(HTTPInjectionKey.Server, { useValue: server });
    }

    /**
     * Every module finished its setup: the health probes may pass from now on.
     */
    async onReady(container: IContainer): Promise<void> {
        const health = container.tryResolve(HealthInjectionKey);

        if (health.success) {
            health.data.markStarted();
        }
    }

    async teardown(container: IContainer): Promise<void> {
        if (!this.instance) {
            return;
        }

        container.unregister(HTTPInjectionKey.Server);
        container.unregister(HealthInjectionKey);

        await this.instance.close();
        this.instance = undefined;
    }
}
