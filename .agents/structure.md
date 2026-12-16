# Project Structure

## Monorepo Overview

npm-workspaces monorepo with two workspace roots: `apps/*` and `packages/*`. Nx
orchestrates build/test/lint with dependency-aware caching. Mirrors authup/authup.

## Applications

Runnable services, located in `apps/`.

| Application              | Purpose                                                      |
|-------------------------|-------------------------------------------------------------|
| `server-messenger` | Node-side messenger (container API, E2E crypto, local delivery, Hub link) |

## Packages

Shared libraries, located in `packages/`. Empty for now — add node-specific shared kits
here as services grow. Cross-cutting concerns (logging, DI base, HTTP helpers, domain
types, the Hub message client) come from the **published** `@privateaim/*` packages, not
from local copies.

## Per-Application Directory Layout (hexagonal)

```
apps/server-messenger/src/
├── core/                       # Domain logic — ports only, zero infra imports
│   ├── hub/                    # IHubClient — send / pull / ack / onWakeup
│   ├── crypto/                 # ICryptoService — seal / open (node-to-node E2E)
│   ├── delivery/               # DeliveryService + its store and sender ports — webhook registry, fan-out
│   ├── analysis/               # IParticipantResolver, IAnalysisClientLookup + assertClientOwnsAnalysis (scope policy)
│   ├── authz/                  # IPermissionCheckGateway — capability check
│   ├── messaging/              # outbound send / broadcast orchestration
│   └── inbound/                # batch decrypt → deliver → ack (InboundBatchProcessor)
├── adapters/                   # External system implementations
│   ├── http/controllers/       # Container-facing REST controllers (thin) + validup/zod validators
│   ├── http/middleware/built-in/ # permission-evaluator factory (Authup over HTTP)
│   ├── hub/                    # IHubClient impl (messenger-http-kit + SSE wakeup)
│   ├── crypto/                 # ICryptoService impl (@privateaim/kit crypto/message)
│   ├── core/                   # IParticipantResolver impl (server-core)
│   ├── authz/                  # Authup permission gateway + IPermissionProvider
│   └── delivery/               # SQLite subscription store, webhook sender
├── components/
│   └── inbound-delivery/       # hubwire interval component: wakeup/long-poll → batch processor
├── app/                        # Orchestration & DI wiring
│   ├── builder.ts              # ServerMessengerApplicationBuilder
│   ├── factory.ts              # createApplication()
│   └── modules/
│       ├── config/             # ConfigModule (env, validation, defaults)
│       ├── hub/                # HubModule (Hub client + wakeup source)
│       ├── crypto/             # CryptoModule (ICryptoService)
│       ├── delivery/           # DeliveryModule (IDeliveryService)
│       ├── core-client/        # CoreClientModule (server-core resolver + lookup)
│       ├── components/         # ComponentsModule (hubwire component group, inbound delivery)
│       └── http/               # HTTPModule (routup server + controllers)
├── cli/                        # CLI entry point (citty), process-wide proxy setup
└── constants.ts
```

## Dependency Rule

- **core/ → nothing** (only external domain packages: `@privateaim/kit`,
  `@privateaim/messenger-kit`, `@privateaim/server-kit`, `@privateaim/errors`, …)
- **adapters/ → core/ and app/**
- **app/ → core/ and adapters/**
