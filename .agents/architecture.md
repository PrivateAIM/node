# Architecture

## Hexagonal (ports & adapters)

Every service is organised into three layers, identical to the Hub services:

```
src/
├── core/      # Domain logic — ports, services, validators (no typeorm/routup/infra)
├── adapters/  # External system implementations — http, hub client, delivery
└── app/       # Orchestration — DI modules, wiring, factory
```

Each service has `app/builder.ts` (`ServiceXApplicationBuilder extends BaseApplicationBuilder`)
with fluent `withConfig()/…/withHTTP()`, and `app/factory.ts` exposing `createApplication()`.
DI modules implement `IModule` from `orkos`; injection keys are `TypedToken<T>` from `eldin`.

## server-messenger data flow

The node messenger is a thin encrypt/decrypt + local-delivery adapter in front of the Hub's
durable mailbox. It is **analysis-aware** (unlike the Hub).

```
send:    Container ──REST──▶ Node Messenger ──[encrypt per recipient, analysisId-bound HKDF]──▶ Hub /messages (durable)
notify:  Hub ──SSE "messagePending" (payload-free)──▶ Node Messenger   (long-poll pull is the fallback)
pull:    Node Messenger ──GET /messages (after, long-poll)──▶ Hub
deliver: Node Messenger ──[decrypt]──▶ webhook POST to the analysis container
```

### Ports (core/)

| Port                     | Responsibility                                                            |
|--------------------------|--------------------------------------------------------------------------|
| `IHubClient`             | REST `send`/`pull`/`ack` against the Hub mailbox + SSE wakeup (`onWakeup`)|
| `ICryptoService`         | `seal`/`open` — node-to-node E2E (ECDH + per-message HKDF + AES-256-GCM)  |
| `IDeliveryService`       | Webhook-subscription registry + fan-out of decrypted messages            |
| `IWebhookSubscriptionStore` | Durable subscriptions (SQLite, `node:sqlite`)                          |
| `IWebhookSender`         | One webhook POST, rejecting unless answered 2xx                           |
| `IParticipantResolver`   | Resolve analysis node-client participants (+ their public keys) via server-core |
| `IAnalysisClientLookup`  | Resolve the Authup client that owns an analysis (server-core)            |
| `IPermissionCheckGateway`| Check the `ANALYSIS_SELF_MESSAGE_BROKER_USE` capability against Authup over HTTP |

Outbound send/broadcast orchestration lives in `core/messaging`; the inbound pull → decrypt →
deliver → ack batch step in `core/inbound`, run by the `inbound-delivery` hubwire component. The analysis-scope rule is the pure function
`assertClientOwnsAnalysis` (`core/analysis`), not a port.

### Authorization

- **Inbound (container → node):** JWT of the Hub's Authup (`KEYCLOAK_TOKEN`), verified locally
  against the signing realm's `/jwks` key. Not by introspection: Authup answers it only to a
  client allowed to introspect, and the node client is not (#66).
- **Capability:** every analysis-scoped route asserts `ANALYSIS_SELF_MESSAGE_BROKER_USE`
  via the request permission evaluator, evaluated against Authup over HTTP
  (`IPermissionCheckGateway` → `POST /permissions/:name/check`, short-TTL cached) with the
  **caller's own token** — **not** from grants in the token. Rejected: `POST /authorization/check`,
  which omits grants of realm scope `none`, the scope the Hub gives analysis clients (#66). The authorization middleware gets a `permissionEvaluator` factory over the HTTP gateway
  (`adapters/http/middleware/built-in/permission-evaluator.ts`, PrivateAIM/hub#2131), so it reads
  no catalog and ignores token grants. `HttpPermissionProvider` asks only for the permissions a
  route enforces: the kit's rate limiter evaluates every permission name per caller.
- **Analysis scope:** `assertClientOwnsAnalysis` requires the caller's client to own the
  analysis (server-core `analysis → client` lookup). One dedicated Authup client per
  analysis, so a client match is exact analysis-level isolation. The Hub knows nothing of
  analyses.
- **Outbound (node → Hub):** the node authenticates as its **node client**
  (`client_credentials`); the Hub authorizes only "authenticated identity may send/pull".

### Delivery

- While messages are left unacked, pulls read past them with `after` (the last message id), so they
  hide nothing, and start at the oldest again for a retry and at least every 10 s. Never page with
  `after` alone: the Hub can store a message late with a smaller id, which `after` never returns.
- Only UUIDv7 ids are read past. Messages of a Hub before 0.24.1 have others; with those the loop
  waits until a retry is due.
- Messages skipped because their analysis is busy hold back the later ones of that analysis until
  the next read from the start, which keeps them in order.
- The sender is checked before the subscriptions: anyone with a Hub login can send to any node, and a
  message without a subscriber is held, so junk would stay in the mailbox until it expires. A sender
  that has not approved holds its own messages only; the outcome `wait` would let it stall the
  approved ones.
- `AnalysisNodeProvider` answers a malformed analysis id itself: server-core's 400 would read as an
  outage and hold the message.
- Only webhook failures count toward the drop limit. A message without a subscriber (peers send
  before this node's container has subscribed) or without a reachable server-core is held (#60).
- Analyses are processed concurrently and the loop does not wait for a slow one, so a hanging
  webhook holds up its own analysis only.
- A wakeup never aborts a pull: the Hub ends a parked one itself, and frequent wakeups would
  keep every pull from finishing.
- The body-less `DELETE` is the orchestrator's stop signal. Messages created before it are dropped,
  so a restarted analysis never reads those of the stopped run.
- Otherwise a subscription is removed only on `ENOTFOUND` of its host, which is named after the analysis
  run and never returns. Any other failure may be a restart.

### Outbound HTTP

Requests go through a hapic client, never a hand-written `fetch` or `node:http`. The proxy is
Node's own, set process-wide in `cli/proxy.ts`, which hides the variables from hapic: its proxy
dispatcher fails on Node 26 (#64).

Webhooks must bypass that proxy, and `NO_PROXY` cannot match `nginx-analysis-<id>-<restart>`.
Their hapic client runs on the `fetch` and an `Agent` of the undici package; the global `fetch`
follows the proxy and refuses an agent of another undici version.

### Crypto

Node-to-node ECDH (P-256) + AES-256-GCM via `@privateaim/kit`'s `crypto/message`
(`sealMessage`/`openMessage`), wrapped with a **per-message HKDF** to avoid static-key
nonce reuse. Each node holds **one** ECDH keypair; the operator keeps the private key
(`NODE_PRIVATE_KEY`), the Hub never sees it. The Hub stores ciphertext only.

`analysisId` is bound into the HKDF `info` on **both** `seal` and `open`, so a
`metadata.analysisId` relabelled in transit by the untrusted Hub fails to decrypt instead of
being mis-routed to another analysis's webhooks. The two call sites are coupled — keep them
in sync.

## Configuration

One `CONFIG_SCHEMA` on `@authup/server-config-kit` (environment only), validated through `mountSchema` (validup + Zod), managed by `ConfigModule`.
See the service README for the variable table.
