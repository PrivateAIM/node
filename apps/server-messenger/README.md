<p align="center">
  <a href="https://github.com/PrivateAIM/node" target="_blank" rel="noopener noreferrer">
    <img src="https://raw.githubusercontent.com/PrivateAIM/node/master/.github/assets/icon.svg" alt="FLAME Node" height="100">
  </a>
</p>

<h1 align="center">@privateaim/server-messenger 💬</h1>

<p align="center">
  <b>The node-side messenger for the FLAME platform.</b><br>
  Container-facing REST API, end-to-end crypto, and local delivery, relaying to the Hub durable mailbox.
</p>

<p align="center">
  <a href="https://github.com/PrivateAIM/node/actions/workflows/main.yml"><img src="https://github.com/PrivateAIM/node/actions/workflows/main.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/node-%E2%89%A526-3c873a?logo=node.js&logoColor=fff" alt="node >=26">
  <a href="https://github.com/PrivateAIM/node/blob/master/LICENSE"><img src="https://img.shields.io/badge/license-Apache%202.0-blue.svg" alt="license"></a>
</p>

<p align="center">
  <a href="https://docs.privateaim.net"><b>Documentation</b></a> &nbsp;·&nbsp;
  <a href="https://github.com/PrivateAIM/node">Monorepo</a> &nbsp;·&nbsp;
  <a href="https://github.com/PrivateAIM/hub">Hub</a>
</p>

---

Part of the **[FLAME Node](https://github.com/PrivateAIM/node)** monorepo: node-side (data-station)
services for the [PrivateAIM](https://privateaim.net) platform, alongside the central [Hub](https://github.com/PrivateAIM/hub).

A thin TypeScript service, the successor to the legacy Java `node-message-broker`. It owns only:

1. **Container-facing REST API**: the SDK-compatible surface the FLAME `flamesdk`
   talks to (auth: the analysis presents its Hub Authup token, `KEYCLOAK_TOKEN`).
2. **End-to-end crypto**: encrypt outbound / decrypt inbound (node-to-node ECDH +
   AES-256-GCM via `@privateaim/kit`'s `crypto/message`; per-message HKDF). The Hub
   only ever sees ciphertext.
3. **Hub link**: REST `send` / `pull` / `ack` against the Hub durable mailbox via
   `@privateaim/messenger-http-kit`, plus the SSE wakeup stream that triggers pulls.
4. **Local delivery**: webhook fan-out to the analysis container.
5. **Node-side analysis policy**: capability check (`ANALYSIS_SELF_MESSAGE_BROKER_USE`)
   + participant resolution via server-core.

Durability and routing live in the **Hub** messenger; this service is an encrypt/decrypt
+ local-delivery adapter. See the design authority (Plan 013, Track B).

## Data flow

The messenger is a thin encrypt/decrypt + local-delivery adapter in front of the Hub's
durable, analysis-agnostic mailbox. `analysisId` rides in message `metadata`; the Hub never
interprets it.

```
send:    Container ──REST──▶ Messenger ──[seal per recipient, analysisId-bound]──▶ Hub /messages
notify:  Hub ──SSE "messagePending" (payload-free)──▶ Messenger        (long-poll pull is the fallback)
pull:    Messenger ──GET /messages (after, long-poll)──▶ Hub
deliver: Messenger ──[open, decrypt]──▶ webhook POST to the analysis container
```

- **Send**: resolve the analysis participants (server-core), seal the payload **once per
  recipient** under that node's ECDH public key, and relay one Hub message per recipient.
- **Inbound**: a payload-free wakeup (or the long-poll fallback) triggers a pull; each
  message's **sender** node key is resolved, the frame is decrypted, and the plaintext is
  fanned out verbatim to the analysis's registered webhooks, then acked (delete-on-ack,
  at-least-once). A message whose webhook fails is retried with a growing delay and dropped
  after 10 attempts (about 8.5 minutes).
- **Who may send**: anyone with a Hub login can put a message into a node's mailbox, so the
  receiving node decides. It drops a message whose sender is no participant of the analysis or
  rejected it, and holds one whose sender has not approved it yet (a rebuild of the analysis
  resets approvals), until that node approves or the message expires.
- **Waiting**: a message for an analysis without a subscription is not dropped: it waits in the
  Hub until the container subscribes or it expires (24 hours). The same holds while server-core
  is unreachable. Waiting messages do not hold up those of other analyses, however many there
  are. This needs a Hub of version 0.24.1 or later; with an older one, 100 waiting messages
  block the node's mailbox.
- **Stop**: the orchestrator's `DELETE` without a body marks the analysis as stopped. Messages
  sent before it are dropped, so a later run of the analysis does not read them. This compares
  the node's clock with the Hub's, so keep both synchronized. The orchestrator also stops and
  starts an analysis whose container is stuck; what peers sent until then is dropped as well.
- **Crypto**: node-to-node ECDH (P-256) + per-message HKDF + AES-256-GCM via
  `@privateaim/kit`. `analysisId` is bound into the HKDF `info` on both `seal` and `open`,
  so a relabelled `metadata.analysisId` fails to decrypt rather than mis-routing.

## HTTP API

The container-facing surface (auth: the Hub Authup token the analysis holds as
`KEYCLOAK_TOKEN`, verified against the realm's published key). Every `/analyses/:id/*` route additionally requires the
`ANALYSIS_SELF_MESSAGE_BROKER_USE` capability and that the caller's client owns the analysis.
The surface is kept compatible with the FLAME `flamesdk` (verified against
[`python-sdk`](https://github.com/PrivateAIM/python-sdk)).

| Method &amp; path | Body | Response |
|---|---|---|
| `POST /analyses/:id/messages` | `{ recipients: string[] /* node ids */, message: <JSON> }` | `202`, empty |
| `POST /analyses/:id/messages/broadcast` | `{ message: <JSON> }` | `202`, empty |
| `GET /analyses/:id/participants` | none | `[{ nodeId, nodeType }]` (bare array) |
| `GET /analyses/:id/participants/self` | none | `{ nodeId, nodeType }` (`404` if absent) |
| `POST /analyses/:id/messages/subscriptions` | `{ webhookUrl }` | registered subscription |
| `GET /analyses/:id/messages/subscriptions` | none | `{ data, meta: { total } }` |
| `DELETE /analyses/:id/messages/subscriptions` | `{ webhookUrl }` | unregistered |
| `DELETE /analyses/:id/messages/subscriptions` | none | `204`, the analysis stopped: every subscription removed, messages sent so far dropped |
| `GET /` | none | `{ version, uptime }`, uptime in seconds (unauthenticated) |
| `GET /livez` | none | liveness: `200`, or `503` until startup finished (unauthenticated) |
| `GET /readyz` | none | readiness: `503` until startup finished and from SIGTERM/SIGINT on (unauthenticated) |
| `GET /healthz` | none | alias of `GET /livez`, kept for existing probes |

`message` is an opaque JSON payload relayed verbatim: the SDK round-trips its own envelope
(`meta.id`, `sender`, …) inside it; the messenger never mints ids or wraps the payload. Inbound
delivery is **webhook-push only** (no pull endpoint). Request bodies must be JSON (`415`
otherwise) and are validated with validup + zod. A `message` over 49089 bytes of
JSON is rejected with `413` before anything is sent: sealed and encoded it would exceed the
Hub's limit. Exchange larger data through the storage service (`send_intermediate_data`).

## Configuration

| Variable            | Default                     | Purpose                                              |
|---------------------|-----------------------------|------------------------------------------------------|
| `PORT`              | `3000`                      | HTTP listen port (a malformed value fails startup)   |
| `TRUST_PROXY`       | `true`                      | Trusted `X-Forwarded-For` hops: `true`, `false`, a hop count or a comma-separated IP/CIDR allowlist. A hop count or allowlist also turns on the per-address failed-authentication limiter |
| `SHUTDOWN_DELAY`    | `0`                         | Seconds to keep serving after SIGTERM while `GET /readyz` answers `503` (drain); teardown is then bounded to 30 s |
| `AUTHUP_URL`        | `http://127.0.0.1:3010/`    | The Hub's Authup: verifies container tokens, issues the node client's token|
| `HUB_URL`           | `http://127.0.0.1:3000/`    | Hub messenger base URL (durable mailbox)        |
| `CORE_URL`          | `http://127.0.0.1:3001/`    | server-core base URL (participants + analysis creds) |
| `CLIENT_ID`         | `system`                    | Node client id (outbound `client_credentials`)       |
| `CLIENT_SECRET`     | `start123`                  | Node client secret                                   |
| `REALM`             | `master`                    | Node client realm                                    |
| `NODE_PRIVATE_KEY`  | none                        | Operator-held P-256 private key: PEM, or PEM encoded as hex. Any other key fails the startup |
| `WRITABLE_DIRECTORY_PATH` | `writable`           | Directory of the SQLite file with the webhook subscriptions; must survive a restart |
| `HTTP_PROXY`, `HTTPS_PROXY` | none               | Proxy URL, including `http://`, for requests to the Hub, server-core and Authup. Webhooks never use it |
| `NO_PROXY`          | none                        | Hosts requested directly: names, `.suffix`, `*.suffix`, single addresses, comma-separated. CIDR ranges are ignored |
| `NODE_EXTRA_CA_CERTS` | none                      | PEM file with additional trusted CAs. Certificates are always verified |

## Container image

`ghcr.io/privateaim/node` holds every app of this repository; `messenger cli start` is the
default command. It runs as uid and gid 1000 and writes only to `/data`
(`WRITABLE_DIRECTORY_PATH`), which needs a volume. Run one replica: the subscriptions live in
that volume.

## Scripts

```bash
npm run build      # rimraf dist + tsdown (js) + tsc (types)
npm run test       # vitest
npm run cli -- start
```

## Layout (hexagonal)

```
src/
├── core/              # ports + domain logic (no infra imports)
│   ├── hub/           #   IHubClient: send / pull / ack / onWakeup
│   ├── crypto/        #   ICryptoService: seal / open
│   ├── delivery/      #   DeliveryService: fan-out over the subscription store + webhook sender ports
│   ├── analysis/      #   participant resolver + analysis-scope policy
│   ├── authz/         #   capability-check gateway port
│   ├── messaging/     #   outbound send / broadcast orchestration
│   └── inbound/       #   inbound batch (decrypt → deliver → ack)
├── components/        # hubwire components (inbound-delivery)
├── adapters/          # external implementations
│   ├── http/          #   routup controllers + permission-evaluator factory (middleware/built-in)
│   ├── hub/           #   HubClient + reconnecting SSE wakeup source
│   ├── crypto/        #   CryptoService over @privateaim/kit
│   ├── core/          #   server-core participant resolver
│   ├── authz/         #   Authup permission gateway + provider
│   └── delivery/      #   SQLite subscription store, webhook sender
└── app/               # orchestration: builder, factory, DI modules
    └── modules/       #   config · hub · crypto · delivery · core-client · components · http
```

## License

Made with 💚

Published under [Apache 2.0](https://github.com/PrivateAIM/node/blob/master/LICENSE).
