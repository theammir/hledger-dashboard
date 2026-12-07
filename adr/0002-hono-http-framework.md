> 🤖 Drafted by AI from [tasks/task1/ai/03-stack-answers.md](/tasks/task1/ai/03-stack-answers.md) and [tasks/task1/ai/04-sync-and-prices-answers.md](/tasks/task1/ai/04-sync-and-prices-answers.md); reviewed by the author.

# 0002. Hono as the HTTP framework

- Status: accepted
- Date: 2026-12-06
- Assignment: task1

## Context

The backend needs HTTP routes (queries, settings, widget definitions, journal saves),
a webhook endpoint, server-sent events for live updates, and a WebSocket that relays
the language server. There is one user, so request volume is negligible.

## Decision Drivers

- End-to-end types between the server routes and the Svelte client (ADR 0001).
- Built-in support for server-sent events and WebSockets on Node.
- Small dependency footprint.

## Considered Options

### Option A: Hono

- Pro: typed RPC client (`hc<AppType>`): the frontend calls routes with checked
  parameters and response types, without code generation.
- Pro: built on the standard `Request`/`Response` API; small (about 15 KB); has
  `streamSSE` built in and validator middleware (e.g. zod).
- Pro: routes are testable in-process with `app.request()`, without opening a port
  (used by the smoke test).
- Con: fewer ready-made plugins than Fastify; the Node WebSocket adapter
  (`@hono/node-ws`) is younger.

### Option B: Fastify

- Pro: mature plugin ecosystem (`@fastify/websocket`, static files, rate limiting),
  encapsulated plugin system, built-in pino logging.
- Pro: JSON-schema validation and fast serialisation.
- Con: typed client needs extra tooling (OpenAPI generation or a schema library).
- Con: Node-specific API; larger dependency tree.

### Option C: Express

- Pro: best known, most examples.
- Con: callback-era API, weak typing, no built-in validation, SSE or WebSocket.

## Decision

Chosen: **Option A, Hono**. The typed client covers the main driver directly. The
plugin maturity Fastify offers matters less for a single-user app with a handful of
routes.

## Consequences

- Positive: `server/src/app.ts` exports `AppType`; `web/` imports it as a type only,
  so no server code reaches the bundle.
- Negative: if the WebSocket adapter turns out unreliable for the language-server
  relay, that one endpoint may need the plain `ws` package next to Hono.
