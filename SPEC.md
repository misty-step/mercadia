# SPEC — how MERCADIA v3 realises PRODUCT.md / DESIGN.md

The folio owns the rules; this file records the implementation decisions it leaves open.

## Core (`src/shared`)
- `resolveTurn(game, canonicalOrders) → {game, summary, committed}` is pure: structuredClone + seeded streams
  `stream(seed, turn, purpose)`; no Date/Math.random/timers. `canonicalOrders` prunes human drafts with the same
  checks used at planning and computes AI orders with `planAI` (a function of seed + frozen state only).
- State hash = canonical (sorted-key) JSON folded to 16 hex chars; short form `#abcd·ef01`.
- Phases at rest are `planning | ended`; RESOLVE_TURN and TURN_SUMMARY happen inside `resolveTurn`.
- Initiative rotates (`first = (N−1) mod seats`); each step orders Houses by Initiative, then unit/lot id, then queue sequence.
- Draft = ordered `Order[]`. `pruneDraft` replays it against the frozen state; undo removes the order and prunes dependents.
- Budgets: Actions 5/6/7 (+1 Heralds charter, +1 District Sovereign); treasury ≤ cash + queued borrowing.
- Construction reach: orthogonally adjacent to existing property, or within one tile of a Factor at its projected position.
  Queued (not yet built) property never extends reach, so build order cannot change legality.
- Movement: shortest legal path; a unit passes through its own units, never stops on one, paths around rivals when it can,
  otherwise halts before a held tile (`Blocked`). Barges pass under bridges but stop only on canal tiles.
- Contest: Chebyshev-adjacent after Movement, deal Strength, survivor strikes back (+1 defending a bridge or own frontage).
- Barge route: one-way water distance from the harbor mouth (x7,y10) ≤ 3 × move; blocked if a rival unit sits on the route.
- Footfall: sources (homes, Station, Pier, city and owned Tram Stops) emit citizens per Era/daypart/event; each is allocated to the
  best-scoring reachable shop; losses are attributed to the top-ranked shop with a reason (too pricey / queue full / out of stock / blockaded).
- Treasury: `Opening + Income − Costs − Upkeep + Financing = Closing`; forced sale, disband and `Forgiven` follow PRODUCT.md.
- Start tiles (`START_TILES`, Factor/Watch Company): all four Houses begin beside Grand Station (PRODUCT.md "Match start") on eight distinct street tiles with y ≤ 3, and no unit is boxed in on Turn 1: Vermilion (7,1)(8,1) opens (6,1)(9,1); Cobalt (10,1)(11,1) opens (9,1)(11,2); Marigold (4,1)(3,1) opens (5,1)(2,1); Emerald (10,3)(11,3) opens (9,3)(11,2)(11,4). `START_TILES` is indexed by House (PRODUCT.md "Houses and heraldry" order), and the default seats take Houses in that order (seat 1 Vermilion, seat 2 Cobalt, seat 3 Marigold, seat 4 Emerald: solo, hotseat and room lobbies alike), so each House keeps its own start whichever seat it sits in (seats fall back to seat-indexed tiles only if a config repeats a House). Every Factor starts orthogonally adjacent to a vacant buildable lot.
- Export format: `MATCH_EXPORT_VERSION = 5` (`src/shared/replay.ts`). Version 3 exports predate the Station-side start tiles and version 4 exports predate House-keyed start placement (Marigold (4,1)/(3,1), Emerald (10,3)/(11,3)); both change the initial world and every state hash, so each is rejected with an explicit incompatible-ruleset version error and is never replayed.
- Council turns: `game.council.offers[player]`; End Turn is blocked (`readyBlock`) until a `charter` order is in the draft.

## Room authority (`src/shared/room.ts`)
One message at a time. Per player and turn: draft+revision, Ready flag, readiness epoch (+1 per accepted Ready/Cancel Ready).
Off-turn Ready/Cancel Ready → one `state` for the CURRENT turn (own draft/flag/epoch, that state's own latest summary) to that seat only.
Resolution runs when the last human seat's Ready is recorded, guarded by `lastResolved`; `resolved` carries state + summary together.
The Durable Object persists room + game in one `transactionSync` per handled message; pings never reach the core.

## Health (`src/health.ts`)
`GET /api/health` → 200 `application/json`, `Cache-Control: no-store`, `{status:"ok", ok, service, game, version, environment, release}`;
`HEAD` → same status and headers, empty body; other methods → 405 JSON (`Allow: GET, HEAD`). The route runs Worker-first, never the SPA fallback.
`environment` = `APP_ENV` ?? `ENVIRONMENT` mapped onto `production|preview|staging|development|test|local` (`prod`/`dev` aliases), anything else
`development`. `release` = first of `RELEASE`, `GIT_SHA`, `COMMIT_SHA` that is a 7–40 hex SHA (lowercased) or clean semver, else `VERSION`.
Raw env strings are never echoed. `wrangler.jsonc` sets `ENVIRONMENT=production`; `npm run dev` passes `ENVIRONMENT:local`; `npm run deploy` passes `GIT_SHA`.

## Client
`Session` (solo/hotseat via `LocalMatch`, room via WebSocket + `RoomClient` reconciler), `Board` (still canvas, one rAF per dirty flag),
`HUD`, `screens`. `window.__mercadia` is a read-only inspector on localhost / `?dev=1`.

## Known limits
- Balance is workable, not tuned: all four Houses open on the same station frontage, but Marigold and Emerald start further from the Station door than Vermilion and Cobalt.
- Acceptance 10-repeat and 16 (dropped readyAck+resolution; pending work across resolution) are covered by session/DST unit tests but their browser flows are not green in `scripts/smoke.mjs`.
- Acceptance 14b–e and 12/13 in a browser are not scripted (replay and AI determinism are unit-tested; replay of an exported browser match is verified in node).
