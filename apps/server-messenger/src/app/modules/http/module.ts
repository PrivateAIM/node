/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { IContainer } from 'eldin';
import type { IModule, ModuleDependency } from 'orkos';
import { App, defineCoreHandler, serve } from 'routup';
import {
    AuthupClientInjectionKey,
    EnvironmentName,
    Health,
    HealthInjectionKey,
    LoggerInjectionKey,
    RedisClientInjectionKey,
    createHealthLogObserver,
} from '@privateaim/server-kit';
import {
    createAuthupTokenCache,
    createAuthupTokenVerifier,
    mountDecoratorsMiddleware,
    mountErrorMiddleware,
    mountHealthRoutes,
    mountMiddlewares,
} from '@privateaim/server-http-kit';
import { AuthupPermissionGateway } from '../../../adapters/authz/index.ts';
import { withoutAuthorizationCatalog, withoutIntrospectionPermissions } from '../../../adapters/http/middleware/authorization.ts';
import { mountPermissionChecker } from '../../../adapters/http/middleware/permission-checker.ts';
import { ConfigInjectionKey } from '../config/constants.ts';
import { createControllers } from './controller.ts';
import type { HTTPServer } from './types.ts';
import { HTTPInjectionKey } from './constants.ts';

export class HTTPModule implements IModule {
    readonly name = 'http';

    // `hub`, `crypto`, `delivery` + `coreClient` register the ports the controllers resolve
    // (hub, crypto, delivery, participant resolver, analysis lookup). `authupClient` is optional so
    // partial builds (e.g. tests) still work; when present it must set up before HTTP so
    // the authorization middleware + permission evaluator run.
    readonly dependencies: (string | ModuleDependency)[] = ['config', 'hub', 'crypto', 'delivery', 'coreClient', { name: 'authupClient', optional: true }];

    private instance: HTTPServer | undefined;

    private disposeTokenCache: (() => void) | undefined;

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

        const controllers = createControllers(container);

        const authupResult = container.tryResolve(AuthupClientInjectionKey);
        const redisResult = container.tryResolve(RedisClientInjectionKey);

        // token-verification results are cached in Redis when available (on a dedicated,
        // bounded client), else in process memory.
        const tokenCache = createAuthupTokenCache({
            redis: redisResult.success ? redisResult.data : undefined,
            onError: (error) => logger.warn(`Token cache: ${error.message}`),
        });

        this.disposeTokenCache = tokenCache.dispose;

        // Capabilities evaluate against Authup over HTTP (permission-evaluator override below),
        // not against the authorization catalog. Skipped in tests, where no Authup client is
        // reachable.
        const overrideEvaluator = authupResult.success && !isTestEnvironment;

        const tokenVerifier = createAuthupTokenVerifier({
            baseURL: config.authupURL,
            client: {
                id: config.clientId,
                secret: config.clientSecret,
                realm: config.realm,
            },
            cache: tokenCache.cache,
        });

        let authupClient = authupResult.success ? authupResult.data : undefined;

        if (overrideEvaluator && authupClient) {
            // the middleware's own evaluator is replaced, so it must not need the catalog
            authupClient = withoutAuthorizationCatalog(authupClient);
        }

        // controllers are mounted separately (below) so the permission-evaluator override
        // can sit between the authorization middleware and the controllers.
        mountMiddlewares(app, {
            basic: true,
            cors: true,
            prometheus: !isTestEnvironment,
            // with a trustProxy that cannot be forged (false, a hop count or an allowlist)
            // this also caps failed authentications per address before introspection
            rateLimit: isTestEnvironment ? false : { trustProxy: config.trustProxy },
            authorization: {
                authupClient,
                redisClient: redisResult.success ? redisResult.data : undefined,
                tokenVerifier: overrideEvaluator ?
                    withoutIntrospectionPermissions(tokenVerifier) :
                    tokenVerifier,
            },
            swagger: false,
        });

        if (overrideEvaluator && authupResult.success) {
            const gateway = new AuthupPermissionGateway({ client: authupResult.data });

            mountPermissionChecker(app, gateway);
        }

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

    /**
     * Setup threw (e.g. the port is taken): teardown is skipped for this module, so
     * release the token cache's dedicated Redis connection here.
     */
    async onError(): Promise<void> {
        this.disposeTokenCache?.();
        this.disposeTokenCache = undefined;
    }

    async teardown(container: IContainer): Promise<void> {
        this.disposeTokenCache?.();
        this.disposeTokenCache = undefined;

        if (!this.instance) {
            return;
        }

        container.unregister(HTTPInjectionKey.Server);
        container.unregister(HealthInjectionKey);

        await this.instance.close();
        this.instance = undefined;
    }
}
