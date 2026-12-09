/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { AuthorizationMiddlewareRegistrationOptions } from '@privateaim/server-http-kit';

/** The Authup client the authorization middleware takes. */
export type AuthorizationMiddlewareClient = NonNullable<AuthorizationMiddlewareRegistrationOptions['authupClient']>;

/** The token verifier the authorization middleware takes. */
export type AuthorizationMiddlewareTokenVerifier = AuthorizationMiddlewareRegistrationOptions['tokenVerifier'];
