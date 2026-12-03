# Objects API — design

**Date:** 2026-09-11
**Source:** a delivered OpenAPI spec and description document (a
re-implementation of [restful-api.dev](https://restful-api.dev/)). Those two
files were removed from the repo once this was built — the as-built contract
lives in `apps/api-docs/openapi.yaml`, and this document records where it
departs from what was delivered.
**Status:** approved for implementation planning

## Goal

Add a schema-flexible CRUD store for arbitrary JSON "objects" to the csmf.ro
backend, in two tiers:

- **Public** — `/demo/objects`, no auth, one shared store.
- **Private** — `/demo/collections/{name}/objects`, authenticated, scoped to
  the caller, with collections created implicitly on first write.

The delivered spec is the contract. Where it conflicts with this repo's
architecture, the deviations are enumerated under *Deviations from the
delivered spec* and each one has a reason.

## Decisions taken during brainstorming

| Question | Decision |
|---|---|
| Where does it live? | Supabase Edge Functions, not Next.js Route Handlers |
| Path layout | A single `demo` function; every route is namespaced under `/demo` |
| Code layout | Everything in `apps/supabase/functions/demo/`, including helpers |
| Table name | `demo_objects`, namespaced like the routes |
| Auth for the private tier | Supabase Auth JWT, `Authorization: Bearer` |
| API keys | **Removed.** No `x-api-key`, no key table, no key issuance |
| `/register` | **Removed** — see *Deviations* |
| `?status=` override | Included |
| Public-tier abuse | Open, with size and row-count guardrails |
| Error envelope | The spec's `{error, message, statusCode}`, inside this API only |

## Deviations from the delivered spec

Each one is a deliberate call, not an oversight.

| Spec says | This build | Why |
|---|---|---|
| Next.js Route Handlers | Supabase Edge Functions | `CLAUDE.md`: `apps/web` never touches the database directly |
| Top-level `/objects`, `/collections`, `/login` | All namespaced under `/demo` | One deploy unit; keeps a demo API from claiming generic top-level function names next to the blog's own |
| `x-api-key` header | `Authorization: Bearer` | The credential is a JWT; naming it an API key would be misleading |
| `/register` creates accounts | Removed | Open signup would mint blog admins — see *Why `/register` is gone* |
| `AuthResponse.apiKey` | `AuthResponse.token` | Same reason; the field no longer holds an API key |
| `id` like `"7"` | uuid rendered as a string | Spec requires "a string, not int" and explicitly discourages leaking sequential integers; uuid matches every other table here |
| Public tier fully open | Open, with caps | Guardrails are the only limit on an unauthenticated write surface |

Kept as-is despite conflicting with house style: the `{error, message, statusCode}`
envelope, and `POST` returning `200` rather than `201`.

## Architecture

### Why not the spec's suggested layout

The delivered description document suggests Next.js Route Handlers. `CLAUDE.md` is
explicit that `apps/web` never queries the database directly — every read and
write goes through an Edge Function, with RLS as the real enforcement layer.
This API follows the repo, not the suggestion.

### One function, one folder

Supabase routes by function name (`/functions/v1/<name>/...`), so the whole
API lives behind a single `demo` function and every path carries the `/demo`
prefix:

```
https://<project>.supabase.co/functions/v1/demo/objects
https://<project>.supabase.co/functions/v1/demo/collections/{name}/objects
https://<project>.supabase.co/functions/v1/demo/login
```

A Hono app with `basePath("/demo")` mounts three routers. The function gets
`verify_jwt = false` in `config.toml`: `/demo/objects` and `/demo/login` are
unauthenticated by design, and the collections routes validate the JWT
themselves so a missing or bad token returns this API's own `401` envelope
rather than the platform's.

Everything — routers, validation, helpers, tests — lives in
`apps/supabase/functions/demo/`. Nothing is added to `functions/_shared/`.
That folder is for helpers shared *between* functions; this API is one
function and one self-contained feature, and keeping it whole means it can be
deleted in one `rm -rf` when the demo has served its purpose. The one thing it
does import from `_shared/` is `client.ts`, which is the repo-wide rule for
database access.

### Authentication

`POST /demo/login` proxies Supabase Auth (GoTrue) password grant and returns
the demo spec's `AuthResponse` shape with the JWT in place of an API key:

```json
{ "token": "<supabase access token>", "expiresAt": "2026-09-11T12:00:00Z" }
```

It reuses `functions/_shared/auth.ts` (`validateSignInInput`,
`gotrueErrorMessage`, `statusForGotrueError`, `sessionResponse`) — the same
helpers behind the existing `POST /auth`. `/demo/login` is deliberately a
thin, demo-shaped alias of `/auth`; the duplication is three lines of response
mapping, not a second auth implementation.

Callers then send `Authorization: Bearer <token>` to every
`/demo/collections` route.

### Why there is no service-role escape hatch

An earlier draft of this design had the private tier owned by API-key accounts
that Supabase Auth knew nothing about. `auth.uid()` would have been `null` for
those rows, so RLS could not scope them, and the function would have needed
the service role — a direct violation of `CLAUDE.md`.

Anchoring the private tier to Supabase Auth removes that entirely.
`owner_id` is a real `auth.users` reference, `auth.uid()` works, RLS does the
scoping, and every query goes through the ordinary
`createScopedClient(authHeader)`. **No new architectural exception is
introduced by this feature.**

### Why `/register` is gone

The rejected alternative is worth recording. This repo's RLS model treats *any*
authenticated session as the admin (`to authenticated ... using (true)` on
`posts`, `comments`, `about_me`, and the rest). An open `/register` that
created Supabase Auth users would therefore hand every registrant full write
access to the blog — it would not be a sandboxed demo account, it would be a
second admin.

"Admin-only register" was also considered and is meaningless here: it would
only let the single admin mint more admins.

So `/register` is dropped. In practice `/demo/login` is the admin signing in,
and the private tier is the admin's own set of named collections.

## Data model

One table. `collection_name` and `owner_id` are both null for public-tier rows
and both set for private-tier rows, per the delivered spec's implementation
note.

```sql
create table demo_objects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  data jsonb not null default '{}'::jsonb,
  collection_name text,
  owner_id uuid references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint demo_objects_name_length
    check (char_length(name) between 1 and 200),

  constraint demo_objects_data_is_object
    check (jsonb_typeof(data) = 'object'),

  constraint demo_objects_data_size
    check (octet_length(data::text) <= 16384),

  constraint demo_objects_collection_name_format
    check (collection_name is null
           or collection_name ~ '^[a-zA-Z0-9_-]{1,64}$'),

  -- Public rows have neither owner nor collection; private rows have both.
  constraint demo_objects_tier_consistent
    check ((collection_name is null and owner_id is null)
           or (collection_name is not null and owner_id is not null))
);
```

`id` is a uuid surfaced to clients as a string — the spec requires a string
id and explicitly does not want sequential integers, and uuid matches every
other table in this repo.

Indexes:

```sql
create index demo_objects_public_created_at_idx
  on demo_objects (created_at desc) where owner_id is null;

create index demo_objects_owner_collection_idx
  on demo_objects (owner_id, collection_name, created_at desc);
```

Plus the standard `demo_objects_set_updated_at` trigger on `set_updated_at()`.

### RLS

Policies are OR'd, so an authenticated caller can reach public rows *and*
their own private rows. The collections routes additionally filter by
`owner_id` and `collection_name` explicitly, so the two tiers never bleed
into each other even though both are reachable by the same session.

```sql
alter table demo_objects enable row level security;

-- Public tier: anyone, but only rows that have no owner.
create policy "public tier read demo_objects"   on demo_objects for select to anon, authenticated
  using (owner_id is null);
create policy "public tier insert demo_objects" on demo_objects for insert to anon, authenticated
  with check (owner_id is null and collection_name is null);
create policy "public tier update demo_objects" on demo_objects for update to anon, authenticated
  using (owner_id is null) with check (owner_id is null);
create policy "public tier delete demo_objects" on demo_objects for delete to anon, authenticated
  using (owner_id is null);

-- Private tier: the owner, and only the owner.
create policy "owner read demo_objects"   on demo_objects for select to authenticated
  using (owner_id = auth.uid());
create policy "owner insert demo_objects" on demo_objects for insert to authenticated
  with check (owner_id = auth.uid() and collection_name is not null);
create policy "owner update demo_objects" on demo_objects for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "owner delete demo_objects" on demo_objects for delete to authenticated
  using (owner_id = auth.uid());
```

Note the asymmetry with the rest of the repo: these are *not*
`to authenticated using (true)` admin policies. The private tier is scoped by
`auth.uid()` so the table stays correct if a second user ever exists.

### Guardrails

The public tier is unauthenticated by design, so the limits are the only thing
standing between it and an unbounded write surface. Enforced in the DB where a
constraint can express it, in the function where it needs a count.

| Limit | Value | Enforced | On breach |
|---|---|---|---|
| `name` length | 1–200 chars | DB check + zod | `422` |
| `data` serialized size | 16 KB | DB check + zod | `422` |
| `data` must be a JSON object | — | DB check + zod | `422` |
| Public store total rows | 10,000 | function (count before insert) | `507` |
| Collections per owner | 50 | function | `507` |
| Objects per collection | 200 | function | `507` |
| Request body size | 1 MB | function (pre-parse) | `413` |

## Endpoints

### Public tier

| Method | Path | Notes |
|---|---|---|
| GET | `/demo/objects` | Repeatable `?id=` filter. Public rows only (`owner_id is null`) |
| GET | `/demo/objects/{id}` | `404` if missing |
| POST | `/demo/objects` | `{name, data}` → created object, `200` (spec says 200, not 201) |
| PUT | `/demo/objects/{id}` | Full replace; omitted `data` resets to `{}` |
| PATCH | `/demo/objects/{id}` | Only supplied fields change |
| DELETE | `/demo/objects/{id}` | `{ "message": "Object with id '…' has been deleted." }` |

An `?id=` value that is not a valid uuid is ignored rather than erroring, so a
mixed filter still returns the rows that do match.

### Private tier

All require `Authorization: Bearer <token>`; missing or invalid → `401`.
All accept `?status=`.

| Method | Path | Notes |
|---|---|---|
| GET | `/demo/collections` | `[{name, objectCount, createdAt}]`, derived by grouping `demo_objects` |
| GET | `/demo/collections/{name}/objects` | |
| GET | `/demo/collections/{name}/objects/{id}` | |
| POST | `/demo/collections/{name}/objects` | Creates the collection implicitly |
| PUT | `/demo/collections/{name}/objects/{id}` | |
| PATCH | `/demo/collections/{name}/objects/{id}` | |
| DELETE | `/demo/collections/{name}/objects/{id}` | |

Collections are not a table — a collection exists exactly as long as it has at
least one object. `GET /demo/collections` is a group-by over the caller's rows,
and deleting the last object in a collection makes it disappear. This matches
the spec's "created implicitly on first write" and avoids a table that can
drift out of sync with its contents.

### Login

| Method | Path | Notes |
|---|---|---|
| POST | `/demo/login` | `{email, password}` → `{token, expiresAt}`; `401` on bad credentials |

## Status-code override

`?status=` on any `/demo/collections` route forces the response status, so
clients can exercise their error paths against a real response. Accepts a
numeric code (`?status=401`) or a symbolic name (`?status=NOT_FOUND`).

Semantics:

- Unrecognised or out-of-range values are **ignored** — the route behaves
  normally. A typo in a test harness should not silently change behaviour in a
  way that looks like a server bug.
- A `2xx` override returns the route's normal success body at that status.
- A non-`2xx` override short-circuits the route — no database work happens —
  and returns the error envelope for that code.

This is a pure function of the query string, which is where its tests live.

## Error envelope

This API uses the delivered spec's envelope:

```json
{ "error": "NOT_FOUND", "message": "Object with id '99' not found.", "statusCode": 404 }
```

Every other function in this repo returns `{ "error": "<message>" }`. The
deviation is contained: it applies only to the `demo` function, which exists to
mirror restful-api.dev's contract.

## CORS

The spec calls for open CORS, and nothing in this repo does CORS today. Hono's
`cors()` middleware, origin `*`, on the `demo` function only.

## Files

```
apps/supabase/
  migrations/20260911HHMMSS_demo_objects_api.sql     new
  setup/08_demo_objects.sql                          new
  types/database.ts                             + demo_objects entry
  config.toml                                   + [functions.demo]
  functions/demo/
    deno.json                                   hono, supabase-js, zod
    index.ts                                    Deno.serve(app.fetch)
    app.ts                                      Hono basePath("/demo"), CORS, routers
    objects-routes.ts                           public tier
    collections-routes.ts                       private tier
    login-routes.ts                             GoTrue proxy
    errors.ts          errors.test.ts           error envelope, status names
    status-override.ts status-override.test.ts  ?status= resolution
    validation.ts      validation.test.ts       zod schemas, id-filter parsing
    limits.ts          limits.test.ts           caps and size checks
    serialize.ts       serialize.test.ts        row -> ObjectResource

apps/api-docs/openapi.yaml                      + demo tag and its routes
```

`index.ts` is kept to `Deno.serve(app.fetch)` so `app.ts` stays importable —
it is the seam that makes route-level tests possible later without a running
edge runtime.

## Testing

Per `CLAUDE.md`, the non-I/O logic is extracted into the pure modules above and
tested with Deno's runner (`deno test functions/` already picks up any
`*.test.ts` under `functions/`), rather than testing handlers.

| Module | Covered |
|---|---|
| `errors.ts` | Envelope shape; status → symbolic name; unknown status fallback |
| `status-override.ts` | Numeric, symbolic, unknown, out-of-range, absent; 2xx vs non-2xx branch |
| `validation.ts` | `name` required/length; `data` must be an object; PUT resets `data`, PATCH does not; collection-name pattern; `?id=` filter drops non-uuids, dedupes, handles absent |
| `limits.ts` | Each cap at, below, and above its boundary; 16 KB measured in bytes not chars |
| `serialize.ts` | Row → `{id, name, data, createdAt, updatedAt}`; null `data` → `{}` |

Then `pnpm test` at the repo root — both workspaces — before the work is
called done.

## Out of scope

- `/register` and any signup surface (see above).
- Pagination on `/demo/objects`. The spec has none, and the 10,000-row cap
  keeps the response bounded.
- A `collections` table. Collections stay derived.
- Any `apps/web` UI. This is a backend-only API.
