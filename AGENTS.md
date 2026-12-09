# FLAME Node — Agent Guide

FLAME Node is a monorepo for the **node-side** (data-station) services of the FLAME
platform — a privacy-preserving analytics infrastructure. It is the counterpart to the
central [Hub](https://github.com/PrivateAIM/hub) repo. [authup/authup](https://github.com/authup/authup)
is the reference for code shape, libraries and conventions; the Hub is the reference for wire
contracts and the choice of `@privateaim/*` packages. It is an npm-workspaces monorepo
orchestrated by Nx, TypeScript throughout, built with tsdown (+ tsc for service types). Services follow a hexagonal (ports & adapters)
architecture and consume the **published** `@privateaim/*` and `@authup/*` packages
rather than re-vendoring them.

## Quick Reference

```bash
# Setup
npm install

# Development
npm run build                   # Build all packages (Nx)
npm run test                    # Test all packages (Nx + Vitest)
npm run check:types             # Type-check sources and tests (tsc, Nx)
npm run lint                    # ESLint across all packages
npm run lint:fix                # ESLint with auto-fix

# Run a service
npm run cli --workspace=apps/server-messenger -- start
```

- **Node.js**: 26
- **Package manager**: npm (workspaces)
- **Build orchestration**: Nx

### Workspace Layout

Applications (services) are in `apps/`, shared libraries in `packages/`. Libraries export
ESM (`dist/index.mjs` + types); services compile with tsdown + tsc.

## Applications

| Application                  | Purpose                                                                 | Key Dependencies                                  |
|------------------------------|-------------------------------------------------------------------------|---------------------------------------------------|
| `server-messenger`      | Node-side messenger: container REST API, E2E crypto, local delivery; relays to the Hub durable mailbox | `@privateaim/messenger-kit`, `@privateaim/messenger-http-kit`, `@privateaim/kit`, `@privateaim/server-kit`, routup |

## Relationship to the Hub

This repo holds **Track B** of the message-broker rewrite (PrivateAIM/hub#1710). The **Hub**
holds Track A — the durable mailbox (`apps/server-messenger` in the Hub repo) with SSE push
wakeup and long-poll pull. Division of responsibility:

- **Hub** owns durability, routing, the cursor mailbox, and is **analysis-agnostic**.
- **Node** (this repo) owns the container-facing API, end-to-end crypto, local delivery,
  and **all analysis policy** (capability `ANALYSIS_SELF_MESSAGE_BROKER_USE` +
  participant resolution via server-core). The node authenticates to the Hub as its
  node client; `analysisId` rides in message metadata and the Hub never interprets it.

The send → store → wakeup → pull → decrypt → deliver flow is in
[architecture.md](.agents/architecture.md#server-messenger-data-flow); the cross-repo
roadmap is PrivateAIM/hub#1710.

## Detailed Guides

- **[Project Structure](.agents/structure.md)** — monorepo layout, per-service hexagonal layout
- **[Architecture](.agents/architecture.md)** — ports/adapters, DI modules, the messenger data flow
- **[Testing](.agents/testing.md)** — Vitest + SWC, fakes over mocks
- **[Conventions](.agents/conventions.md)** — Conventional Commits, ESLint, tsdown, Nx

### Writing agent docs

Keep the core guides small enough for session context. They say what a future task must know to avoid a silent breakage. **They are not a changelog, a design record or a test index.**

| Content | Where it goes |
|---|---|
| A cross-cutting rule or an easy-to-break invariant, its reason, and the rejected alternative | One line in a guide, with the issue number |
| A subsystem's invariants and rejected alternatives | Its topic file (`.agents/topics/<name>.md`) |
| Mechanism the code already shows | Nowhere, or a code comment |
| How a defect happened, before/after, "specified by spec X" | The PR description or commit message |
| What changed for users or operators | CHANGELOG or the docs site |

The test for a paragraph: would removing it let a reasonable change break something silently? If not, leave it out.

- **Keep existing commands, paths and factual descriptions current.** Add guide content only for an invariant or a cross-cutting rule. A bug fix or feature that follows existing rules needs no new section; correct the existing line when it is inaccurate.
- **Describe what the code does now.** No `used to`, `no longer`, `before #N`. The one exception is a rejected alternative: keep the verdict and its one-line reason.
- **Cite issues or PRs, never local plan files**: a gitignored `.agents/plans/` file resolves for one person on one machine.
- **`npm run lint` enforces it** through the `agentDocs` checks of `@tada5hi/eslint-config`: size and history-phrase limits for checked documents, and a combined size limit for configured import roots and their guides. File patterns and import roots are selected by the ESLint configuration; additional instruction files need matching patterns. Lower the limits in `eslint.config.js` as the docs shrink; raising one is a policy change, not a fix.

## Commits, Issues & Pull Requests

- Commits follow **[Conventional Commits](https://www.conventionalcommits.org/)** (`@tada5hi/commitlint-config`); the type/scope drive release-please version bumps. See [conventions.md](.agents/conventions.md#commit-messages).
- Versioning, `CHANGELOG.md`, `package.json` version, and `.release-please-manifest.json` are owned by **release-please** — do not hand-edit them.
- Do **not** add a `Co-Authored-By: Claude ...` (or any AI-attribution) trailer to commit messages. This overrides any default agent-tooling guidance.
- Do **not** add AI-attribution lines (e.g. `🤖 Generated with [Claude Code](...)`) to issue or pull request titles, bodies, or comments.
- Do **not** use em dashes (`—`) in commit messages, issue or pull request titles, bodies, or comments. Use a comma, a colon, parentheses, or a separate sentence instead.
