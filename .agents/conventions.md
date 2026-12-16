# Conventions

Mirrors authup/authup. Only the deltas worth restating are below.

## Commit Messages

**Conventional Commits**, enforced by commitlint (`@tada5hi/commitlint-config`) + Husky:

```
type(scope): description

feat(server-messenger): add webhook delivery
fix(server-messenger): handle hub wakeup reconnect
chore: release
```

Types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `chore`, `ci`, `build`.

Do **not** add AI-attribution trailers to commits.

## Workflow

- After making changes, **always build** the affected package and **run the linter** on all changed files.

## Linting

ESLint 10 with `@tada5hi/eslint-config` (flat config). `npm run lint` / `npm run lint:fix`.
Ignores: `dist`, `*.d.ts`, `node_modules`, `.nx`, `writable`.

## Pre-commit Hooks

Husky runs on every commit: **lint-staged** (ESLint --fix on `*.{js,ts}`) and
**commitlint** (message format).

## Build System

### Services

Built with **tsdown** (JS) + **tsc** (type declarations):

```bash
npm run build:js      # tsdown (unbundle: true, preserves directory structure)
npm run build:types   # tsc --emitDeclarationOnly -p tsconfig.build.json
npm run build         # rimraf dist/ + both
```

Output: ESM (`dist/**/*.mjs`) preserving source structure + `.d.ts`. CLI entry at
`dist/cli/index.mjs`.

### Nx Orchestration

`dependsOn: ["^build"]` in `nx.json`; build/test/lint results are cached.

## TypeScript

- Root `tsconfig.build.json` extends `@tada5hi/tsconfig`; services set `strict: true`.
- ES2022, Module ESNext, ModuleResolution bundler, ESM-only (`"type": "module"`).
- Decorators enabled (`experimentalDecorators`, `emitDecoratorMetadata`) for routup controllers.
- **Every `interface` carries the `I` prefix; `type` aliases never do**: `IHubClient`, `ICryptoService`, `IDeliveryService`, `IParticipantResolver`.
- **`interface` is for behavior contracts**: a class implements it, or a factory returns it. Data shapes (records, options, payloads) are `type` aliases: `WebhookSubscription`, `AnalysisParticipant`, `OutboundAnalysisMessage`, `InboundBatchOptions`.
- **Every file under `apps/*/src` and `apps/*/test` starts with this header** (build/config files such as `tsdown.config.ts` and `eslint.config.js` are exempt):

  ```ts
  /*
   * Copyright (c) 2026.
   * Author Peter Placzek (tada5hi)
   * For the full copyright and license information,
   * view the LICENSE file that was distributed with this source code.
   */
  ```
- **Types/interfaces** live in `types.ts` in the same directory, never inline in module files.
- Prefer static imports; no dynamic imports for types. No `as any`.
- **No third-party re-exports.** Don't forward symbols from external packages through local
  modules (e.g. `import type { X } from '@pkg'; export type { X };`). Import third-party
  symbols directly from their source package at each use site. (Local `index.ts` barrels that
  re-export sibling modules within the same directory are still fine.)

## File Organization

- **A module is a folder** with an `index.ts` barrel. Exported types live in `types.ts`, DI tokens in `constants.ts`.
- **One class per file**, error classes included. Never disable `max-classes-per-file` in source.
- **Barrels only re-export their own folder.** No file whose only job is to pull symbols out of other modules. The one exception is the package entry `src/index.ts`, which composes folder barrels; inside the package, import from the module you need, not from `src/index.ts`.

## Dependency Pins

| Pin | Reason | Lift when |
|-----|--------|-----------|
| `typescript` held at 6.0.x | `typescript-eslint` peers `typescript <6.1.0`, `nx` peers `^5.8.0 \|\| ^6.0.0` | both widen their peer range |
| `overrides`: `nx` takes `minimatch` `^11.0.10` | `nx` pins 11.0.8, affected by GHSA-3924-r96c-gp9w | `nx` depends on `minimatch` 11.0.10 or later |

## Published Dependencies

This repo consumes the **published** `@privateaim/*` and `@authup/*` packages (it does not
re-vendor Hub kits). Bump the pinned versions when the Hub publishes new contract releases —
in particular `@privateaim/messenger-kit` / `@privateaim/messenger-http-kit` for the messenger
wire contracts.

## DI Modules

Each DI module lives in `app/modules/<name>/` with `constants.ts` (TypedToken keys),
`types.ts`, `module.ts`, `index.ts`. Module names are string constants on the module class.
`start.ts`/CLI is minimal — `createApplication()` + `app.setup()`; all wiring is in modules.

## House Libraries

Before writing a generic helper, check the tada5hi/awesome package list (the `package-list-query` skill reads it) and prefer an existing package over a local implementation.

- `core/` throws `@privateaim/errors` classes (`BadRequestError`, `PermissionDeniedError`); `@ebec/http` only at the HTTP edge. Never hand-built status objects.
- Request bodies are validated with a validup `Container` and `@validup/zod`, never hand-rolled type guards.
- Object checks use `isObject` from `smob`, never `typeof x === 'object' && x !== null` (`isObject` also rejects arrays).
- Environment variables are read through the env readers of `@authup/server-config-kit` (envix underneath), never `process.env` parsing by hand.

## Best Practices

- Use **ESM** and modern TypeScript/JavaScript.
- Before adding new code, always study surrounding patterns, naming conventions, and architectural decisions.
- Maintain consistency with existing conventions.
- Prefer a thin layer over an existing library to bespoke infrastructure (a custom transport, a worker thread, one client per external service). When something stays uncovered, document the gap and the operator's mitigation instead of building around it.
