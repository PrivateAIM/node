# Cutover: Java node-message-broker to server-messenger

All sites switch on one agreed date. A node on the Java broker and a node on server-messenger
cannot exchange messages, and nothing reports the loss:

- **server-messenger to Java:** the message waits in the Hub mailbox, which the Java broker never
  reads, and expires after 24 hours.
- **Java to server-messenger:** the message goes through the Hub's old socket relay, to which
  server-messenger does not connect, and is dropped.

**From the date until the last site has switched, do not run analyses that span several nodes.**

## Before the date

Coordinator:

- [ ] The Hub runs 0.24.1 or later, for at least 24 hours. With an older one, or with messages from
      before its upgrade, 100 messages waiting for one analysis block the node's other analyses.
- [ ] `ghcr.io/privateaim/node` and the `flame-node` chart using it are released, and a pilot between
      two nodes passed: messages both ways, a broker restart during an analysis, analysis stop.
- [ ] Every registered node key is on P-256 (below).
- [ ] The date and a contact for questions are announced to every site.

Every site:

- [ ] The node's key is on P-256. server-messenger refuses to start with any other key:

      openssl pkey -in private_key.pem -noout -text | grep 'ASN1 OID'
      # expected: ASN1 OID: prime256v1

- [ ] A storage class can provide a small ReadWriteOnce volume for the subscriptions.
- [ ] With an HTTP proxy: it lets requests to the Hub's `auth`, `core` and `messenger` hosts through,
      and does not cut idle responses in under a minute (the Hub sends a heartbeat on the wakeup
      stream).
- [ ] With a private CA: it is configured in the chart. Certificates are verified, unlike in
      earlier development builds.
- [ ] No analysis sends messages over about 48 KB (`MESSAGE_MAX_BYTES`, answered with 413). Larger
      data goes through `send_intermediate_data`.

### Checking the registered public keys

The coordinator lists the curve of every node's public key with a Hub token that may read nodes:

```bash
curl -gfsS -H "Authorization: Bearer $TOKEN" "$HUB_CORE_URL/nodes?page[limit]=50" |
  jq -r '.data[] | [.name, .publicKey // ""] | @tsv' |
  while IFS=$'\t' read -r name key; do
    curve=$(printf '%s' "$key" | xxd -r -p | openssl pkey -pubin -noout -text 2>/dev/null | sed -n 's/^ASN1 OID: //p')
    printf '%s\t%s\n' "$name" "${curve:-no usable key}"
  done
```

Compare the number of lines with `.meta.total` and repeat with `page[offset]` when there are more.
A site whose key is not `prime256v1` generates a new pair, registers the public key in the Hub
and updates its Secret before the date.

## On the date

Every site:

1. Let running analyses finish or stop them. The subscriptions of the Java broker are not
   carried over, so an analysis running during the switch receives nothing afterwards.
2. Note the installed chart version, for a rollback.
3. Upgrade the `flame-node` chart.
4. Check that the broker pod is ready and its log shows no repeated
   `Inbound long-poll failed` or `Message wakeup stream disconnected`.
5. Report the switch to the coordinator.

The coordinator keeps the list of switched sites, since the Hub does not show which broker a node
runs. When it is complete, start a small analysis across all nodes, then lift the restriction.

## Rollback

Return to the noted chart version and restart the analyses started since the switch. A site that
rolls back can exchange messages only with sites that still run, or returned to, the Java broker,
so decide it together with the coordinator. Messages waiting in the Hub mailbox are lost.

## Afterwards

- Delete the MongoDB volume claim of the Java broker, which Helm leaves behind.
- Remove the `/actuator/health` alias (PrivateAIM/node#56) and the Hub's socket relay
  (PrivateAIM/hub#1707).
