# Demo Objects API Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Re-implement the delivered demo "Objects API" as a single Supabase
Edge Function at `/functions/v1/demo`, backed by a new `demo_objects` table.

**Architecture:** One Deno + Hono function (`apps/supabase/functions/demo/`)
with `basePath("/demo")`, mounting three routers: a public unauthenticated
CRUD tier (`/demo/objects`), a JWT-authenticated per-owner collections tier
(`/demo/collections/...`), and a GoTrue login proxy (`/demo/login`). All
database access goes through the repo's request-scoped client so RLS applies
as the caller. All non-I/O logic lives in pure modules in the same folder,
each with a Deno test file beside it.

**Tech Stack:** Deno 2, Hono 4, `@supabase/supabase-js` 2, zod 3, Postgres +
RLS, Deno's built-in test runner.

**Spec:** `docs/superpowers/specs/2026-09-11-objects-api-design.md`

## Global Constraints

- Everything for this feature lives in `apps/supabase/functions/demo/`. Do not
  add files to `functions/_shared/`. The only `_shared/` imports allowed are
  `client.ts` (`createScopedClient`) and `auth.ts` (login helpers).
- Table name is `demo_objects`. Constraints, indexes, trigger and policies all
  carry the `demo_objects` prefix.
- Every route is under `/demo`. Full URL shape:
  `https://<project>.supabase.co/functions/v1/demo/<path>`.
- Error responses use `{ error, message, statusCode }` — this API only.
- `POST` returns `200`, not `201` (delivered spec's contract).
- Limits, exact values: `name` 1–200 chars; `data` ≤ 16384 bytes serialized;
  public store ≤ 10000 rows; ≤ 50 collections per owner; ≤ 200 objects per
  collection; request body ≤ 1048576 bytes.
- zod is imported by full specifier (`import { z } from "npm:zod@3";`), matching
  every other function in this repo — it is not an import-map entry.
- Tests are `*.test.ts` beside the module. `deno test functions/` finds them.
- TDD: write the failing test, watch it fail, implement, watch it pass, commit.
- Commit messages get a Linear ticket ID when one exists; this is unticketed
  demo work, so no ID is required.

---

### Task 1: Database — `demo_objects` table

**Files:**
- Create: `apps/supabase/migrations/<timestamp>_demo_objects.sql`
- Create: `apps/supabase/setup/08_demo_objects.sql`
- Modify: `apps/supabase/types/database.ts` (add `demo_objects` to `Tables`)

**Interfaces:**
- Consumes: nothing.
- Produces: table `demo_objects(id uuid, name text, data jsonb,
  collection_name text|null, owner_id uuid|null, created_at timestamptz,
  updated_at timestamptz)` and the matching
  `Database["public"]["Tables"]["demo_objects"]` Row/Insert/Update types.

- [ ] **Step 1: Write the migration**

Timestamp the filename `YYYYMMDDHHMMSS_demo_objects.sql` with `date -u
+%Y%m%d%H%M%S`, matching the existing files in `migrations/`.

```sql
-- demo_objects: backing store for the demo Objects API
-- (apps/supabase/functions/demo/), a re-implementation of restful-api.dev.
--
-- Two tiers in one table: public rows have neither owner nor collection and
-- are readable/writable by anyone; private rows have both and are scoped to
-- their owner by RLS.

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
    check (collection_name is null or collection_name ~ '^[a-zA-Z0-9_-]{1,64}$'),
  constraint demo_objects_tier_consistent
    check ((collection_name is null and owner_id is null)
           or (collection_name is not null and owner_id is not null))
);

create index demo_objects_public_created_at_idx
  on demo_objects (created_at desc) where owner_id is null;

create index demo_objects_owner_collection_idx
  on demo_objects (owner_id, collection_name, created_at desc);

create trigger demo_objects_set_updated_at
  before update on demo_objects
  for each row
  execute function set_updated_at();

alter table demo_objects enable row level security;

-- Public tier: anyone, but only rows that have no owner.
create policy "public tier read demo_objects" on demo_objects for select
  to anon, authenticated using (owner_id is null);
create policy "public tier insert demo_objects" on demo_objects for insert
  to anon, authenticated with check (owner_id is null and collection_name is null);
create policy "public tier update demo_objects" on demo_objects for update
  to anon, authenticated using (owner_id is null) with check (owner_id is null);
create policy "public tier delete demo_objects" on demo_objects for delete
  to anon, authenticated using (owner_id is null);

-- Private tier: the owner, and only the owner.
create policy "owner read demo_objects" on demo_objects for select
  to authenticated using (owner_id = auth.uid());
create policy "owner insert demo_objects" on demo_objects for insert
  to authenticated with check (owner_id = auth.uid() and collection_name is not null);
create policy "owner update demo_objects" on demo_objects for update
  to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "owner delete demo_objects" on demo_objects for delete
  to authenticated using (owner_id = auth.uid());
```

- [ ] **Step 2: Copy it to the setup folder**

`apps/supabase/setup/08_demo_objects.sql` is the same SQL with the setup-folder
header comment (`-- Depends on: 00_extensions_and_functions.sql`), per the
convention in `setup/README.md`. `install.sh` globs `*.sql` in numeric order,
so no script change is needed.

- [ ] **Step 3: Add the table to the generated types**

`types/database.ts` is normally produced by `pnpm --filter @csmf/supabase
gen-types`, which needs a live database. Hand-add the entry now, in the same
shape `gen-types` emits, alphabetically before `posts`. A later regen produces
the identical block.

```ts
      demo_objects: {
        Row: {
          collection_name: string | null
          created_at: string
          data: Json
          id: string
          name: string
          owner_id: string | null
          updated_at: string
        }
        Insert: {
          collection_name?: string | null
          created_at?: string
          data?: Json
          id?: string
          name: string
          owner_id?: string | null
          updated_at?: string
        }
        Update: {
          collection_name?: string | null
          created_at?: string
          data?: Json
          id?: string
          name?: string
          owner_id?: string | null
          updated_at?: string
        }
        Relationships: []
      }
```

- [ ] **Step 4: Verify**

Run: `pnpm --filter @csmf/supabase typecheck`
Expected: PASS (tsconfig includes `types/` only).

- [ ] **Step 5: Commit**

```bash
git add apps/supabase/migrations apps/supabase/setup apps/supabase/types
git commit -m "Add demo_objects table for the demo Objects API"
```

---

### Task 2: Error envelope and status-code override

**Files:**
- Create: `apps/supabase/functions/demo/errors.ts`
- Create: `apps/supabase/functions/demo/errors.test.ts`
- Create: `apps/supabase/functions/demo/status-override.ts`
- Create: `apps/supabase/functions/demo/status-override.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `type ErrorBody = { error: string; message: string; statusCode: number }`
  - `STATUS_NAMES: Record<number, string>`
  - `statusName(status: number): string`
  - `errorBody(status: number, message?: string): ErrorBody`
  - `resolveStatusOverride(raw: string | null | undefined): number | null`

- [ ] **Step 1: Write the failing tests**

`errors.test.ts`:

```ts
import { assertEquals } from "jsr:@std/assert@1";
import { errorBody, statusName } from "./errors.ts";

Deno.test("statusName maps known codes to their symbolic name", () => {
  assertEquals(statusName(404), "NOT_FOUND");
  assertEquals(statusName(422), "VALIDATION_ERROR");
  assertEquals(statusName(507), "INSUFFICIENT_STORAGE");
});

Deno.test("statusName falls back to ERROR for unknown codes", () => {
  assertEquals(statusName(499), "ERROR");
});

Deno.test("errorBody builds the delivered spec's envelope", () => {
  assertEquals(errorBody(404, "Object with id '99' not found."), {
    error: "NOT_FOUND",
    message: "Object with id '99' not found.",
    statusCode: 404,
  });
});

Deno.test("errorBody supplies a default message when none is given", () => {
  const body = errorBody(401);
  assertEquals(body.error, "UNAUTHORIZED");
  assertEquals(body.statusCode, 401);
  assertEquals(typeof body.message, "string");
  assertEquals(body.message.length > 0, true);
});
```

`status-override.test.ts`:

```ts
import { assertEquals } from "jsr:@std/assert@1";
import { resolveStatusOverride } from "./status-override.ts";

Deno.test("resolveStatusOverride accepts a numeric code", () => {
  assertEquals(resolveStatusOverride("401"), 401);
  assertEquals(resolveStatusOverride("200"), 200);
});

Deno.test("resolveStatusOverride accepts a symbolic name, case-insensitively", () => {
  assertEquals(resolveStatusOverride("NOT_FOUND"), 404);
  assertEquals(resolveStatusOverride("not_found"), 404);
});

Deno.test("resolveStatusOverride ignores absent values", () => {
  assertEquals(resolveStatusOverride(undefined), null);
  assertEquals(resolveStatusOverride(null), null);
  assertEquals(resolveStatusOverride(""), null);
});

Deno.test("resolveStatusOverride ignores unrecognised and out-of-range values", () => {
  assertEquals(resolveStatusOverride("banana"), null);
  assertEquals(resolveStatusOverride("99"), null);
  assertEquals(resolveStatusOverride("600"), null);
  assertEquals(resolveStatusOverride("404.5"), null);
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd apps/supabase && deno test functions/demo/`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `errors.ts`**

`STATUS_NAMES` covers 400, 401, 403, 404, 405, 409, 413, 415, 422, 429, 500,
501, 502, 503, 504, 507. `statusName` returns `"ERROR"` for anything else.
`errorBody(status, message?)` returns `{ error: statusName(status), message:
message ?? <default sentence for that status>, statusCode: status }`.

- [ ] **Step 4: Implement `status-override.ts`**

`resolveStatusOverride` trims the input; returns `null` for empty. If the value
is all digits, parse it and return it only when it is in `[100, 599]`.
Otherwise upper-case it and look it up in the reverse of `STATUS_NAMES`;
return the code or `null`.

- [ ] **Step 5: Run the tests to verify they pass**

Run: `cd apps/supabase && deno test functions/demo/`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/supabase/functions/demo
git commit -m "Add error envelope and status-override helpers for the demo API"
```

---

### Task 3: Validation, limits and serialization

**Files:**
- Create: `apps/supabase/functions/demo/limits.ts` + `limits.test.ts`
- Create: `apps/supabase/functions/demo/validation.ts` + `validation.test.ts`
- Create: `apps/supabase/functions/demo/serialize.ts` + `serialize.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `LIMITS` — `{ nameMaxLength: 200, dataMaxBytes: 16384, publicStoreMaxRows: 10000, collectionsPerOwner: 50, objectsPerCollection: 200, requestBodyMaxBytes: 1048576 }`
  - `serializedByteLength(value: unknown): number`
  - `exceedsDataSize(data: unknown): boolean`
  - `exceedsRequestBody(contentLength: string | null): boolean`
  - `type Validated<T> = { success: true; data: T } | { success: false; error: string }`
  - `validateCreate(input: unknown): Validated<{ name: string; data: Record<string, unknown> }>`
  - `validateReplace(input: unknown): Validated<{ name: string; data: Record<string, unknown> }>`
  - `validatePatch(input: unknown): Validated<{ name?: string; data?: Record<string, unknown> }>`
  - `isValidCollectionName(name: string): boolean`
  - `isUuid(value: string): boolean`
  - `parseIdFilter(values: string[]): string[]`
  - `type DemoObjectRow`, `type ObjectResource`, `type CollectionInfo`
  - `toResource(row: DemoObjectRow): ObjectResource`
  - `toCollectionInfos(rows: DemoObjectRow[]): CollectionInfo[]`

- [ ] **Step 1: Write the failing tests**

`limits.test.ts` — each cap at, below and above its boundary, and the byte-vs-char
distinction:

```ts
import { assertEquals } from "jsr:@std/assert@1";
import { exceedsDataSize, exceedsRequestBody, LIMITS, serializedByteLength } from "./limits.ts";

Deno.test("serializedByteLength measures UTF-8 bytes, not characters", () => {
  // "é" is one character but two UTF-8 bytes; JSON.stringify adds the quotes.
  assertEquals(serializedByteLength("é"), 4);
});

Deno.test("exceedsDataSize is false at the limit and true one byte over", () => {
  // JSON.stringify({k: "<N x's>"}) is `{"k":"..."}` — 8 bytes of scaffolding
  // around the N-byte string, so N = dataMaxBytes - 8 lands exactly on the cap.
  const atLimit = { k: "x".repeat(LIMITS.dataMaxBytes - 8) };
  assertEquals(serializedByteLength(atLimit), LIMITS.dataMaxBytes);
  assertEquals(exceedsDataSize(atLimit), false);

  const overLimit = { k: "x".repeat(LIMITS.dataMaxBytes - 7) };
  assertEquals(exceedsDataSize(overLimit), true);
});

Deno.test("exceedsRequestBody reads Content-Length and ignores a missing one", () => {
  assertEquals(exceedsRequestBody(null), false);
  assertEquals(exceedsRequestBody("not-a-number"), false);
  assertEquals(exceedsRequestBody(String(LIMITS.requestBodyMaxBytes)), false);
  assertEquals(exceedsRequestBody(String(LIMITS.requestBodyMaxBytes + 1)), true);
});
```

`validation.test.ts`:

```ts
import { assertEquals } from "jsr:@std/assert@1";
import {
  isUuid,
  isValidCollectionName,
  parseIdFilter,
  validateCreate,
  validatePatch,
  validateReplace,
} from "./validation.ts";

const UUID_A = "11111111-1111-4111-8111-111111111111";
const UUID_B = "22222222-2222-4222-8222-222222222222";

Deno.test("validateCreate requires a name", () => {
  const result = validateCreate({ data: { a: 1 } });
  assertEquals(result.success, false);
});

Deno.test("validateCreate defaults data to an empty object", () => {
  const result = validateCreate({ name: "Apple MacBook Pro 16" });
  assertEquals(result, { success: true, data: { name: "Apple MacBook Pro 16", data: {} } });
});

Deno.test("validateCreate rejects a name longer than the limit", () => {
  assertEquals(validateCreate({ name: "x".repeat(201) }).success, false);
  assertEquals(validateCreate({ name: "x".repeat(200) }).success, true);
});

Deno.test("validateCreate rejects a data that is not a JSON object", () => {
  assertEquals(validateCreate({ name: "n", data: [1, 2] }).success, false);
  assertEquals(validateCreate({ name: "n", data: "str" }).success, false);
});

Deno.test("validateCreate rejects data over the size limit", () => {
  assertEquals(validateCreate({ name: "n", data: { k: "x".repeat(17000) } }).success, false);
});

Deno.test("validateReplace resets data to {} when it is omitted", () => {
  assertEquals(validateReplace({ name: "n" }), { success: true, data: { name: "n", data: {} } });
});

Deno.test("validatePatch keeps only the supplied fields", () => {
  assertEquals(validatePatch({ name: "n" }), { success: true, data: { name: "n" } });
  assertEquals(validatePatch({ data: { a: 1 } }), { success: true, data: { data: { a: 1 } } });
  assertEquals(validatePatch({}), { success: true, data: {} });
});

Deno.test("validatePatch still enforces the field rules it does apply", () => {
  assertEquals(validatePatch({ name: "" }).success, false);
  assertEquals(validatePatch({ data: 5 }).success, false);
});

Deno.test("isValidCollectionName matches the spec's pattern", () => {
  assertEquals(isValidCollectionName("my-stuff_1"), true);
  assertEquals(isValidCollectionName(""), false);
  assertEquals(isValidCollectionName("has space"), false);
  assertEquals(isValidCollectionName("x".repeat(65)), false);
});

Deno.test("isUuid accepts a uuid and rejects the spec's example ids", () => {
  assertEquals(isUuid(UUID_A), true);
  assertEquals(isUuid("7"), false);
});

Deno.test("parseIdFilter drops non-uuids, dedupes, and handles an empty filter", () => {
  assertEquals(parseIdFilter([]), []);
  assertEquals(parseIdFilter([UUID_A, "7", UUID_B, UUID_A]), [UUID_A, UUID_B]);
  assertEquals(parseIdFilter(["7", "banana"]), []);
});
```

`serialize.test.ts`:

```ts
import { assertEquals } from "jsr:@std/assert@1";
import { toCollectionInfos, toResource } from "./serialize.ts";
import type { DemoObjectRow } from "./serialize.ts";

function row(over: Partial<DemoObjectRow> = {}): DemoObjectRow {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Apple MacBook Pro 16",
    data: { year: 2019 },
    collection_name: null,
    owner_id: null,
    created_at: "2026-09-11T10:00:00Z",
    updated_at: "2026-09-11T11:00:00Z",
    ...over,
  };
}

Deno.test("toResource exposes only the client-facing fields", () => {
  assertEquals(toResource(row()), {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Apple MacBook Pro 16",
    data: { year: 2019 },
    createdAt: "2026-09-11T10:00:00Z",
    updatedAt: "2026-09-11T11:00:00Z",
  });
});

Deno.test("toResource never leaks the tier columns", () => {
  const resource = toResource(row({ collection_name: "gear", owner_id: "abc" }));
  assertEquals("collection_name" in resource, false);
  assertEquals("owner_id" in resource, false);
});

Deno.test("toResource turns a null data blob into an empty object", () => {
  assertEquals(toResource(row({ data: null })).data, {});
});

Deno.test("toCollectionInfos groups rows and counts them", () => {
  const infos = toCollectionInfos([
    row({ collection_name: "gear", created_at: "2026-09-02T00:00:00Z" }),
    row({ collection_name: "gear", created_at: "2026-09-01T00:00:00Z" }),
    row({ collection_name: "books", created_at: "2026-09-03T00:00:00Z" }),
  ]);
  assertEquals(infos, [
    { name: "books", objectCount: 1, createdAt: "2026-09-03T00:00:00Z" },
    { name: "gear", objectCount: 2, createdAt: "2026-09-01T00:00:00Z" },
  ]);
});

Deno.test("toCollectionInfos ignores rows with no collection", () => {
  assertEquals(toCollectionInfos([row({ collection_name: null })]), []);
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd apps/supabase && deno test functions/demo/`
Expected: FAIL — modules not found.

- [ ] **Step 3: Implement `limits.ts`**

`serializedByteLength` is `new TextEncoder().encode(JSON.stringify(value) ?? "").length`.
`exceedsDataSize(data)` compares it against `LIMITS.dataMaxBytes`.
`exceedsRequestBody(contentLength)` returns `false` for a null or unparseable
header — the body-size cap is a cheap pre-filter, not the real guard — and
otherwise compares the parsed number against `LIMITS.requestBodyMaxBytes`.

- [ ] **Step 4: Implement `validation.ts`**

A `jsonObject` zod schema (`z.record(z.unknown())` plus a `.refine` rejecting
arrays) shared by create/replace/patch, with a `.refine` for the size cap so
an oversized `data` is a `422` from validation rather than a `500` from the
DB check constraint. `validateCreate` and `validateReplace` are the same
schema with `data` defaulting to `{}`; `validatePatch` is `.partial()` with no
default, so an omitted field stays omitted. All three are `.strict()`.
`parseIdFilter` filters by `isUuid` then dedupes, preserving first-seen order.

- [ ] **Step 5: Implement `serialize.ts`**

`toResource` maps the row to `{ id, name, data, createdAt, updatedAt }`,
substituting `{}` for a null `data`. `toCollectionInfos` groups by
`collection_name`, skipping null ones, counting rows and keeping the *earliest*
`created_at` as the collection's creation time, sorted by name ascending.

- [ ] **Step 6: Run the tests to verify they pass**

Run: `cd apps/supabase && deno test functions/demo/`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add apps/supabase/functions/demo
git commit -m "Add validation, limits and serialization for the demo API"
```

---

### Task 4: Function scaffold and the public `/demo/objects` tier

**Files:**
- Create: `apps/supabase/functions/demo/deno.json`
- Create: `apps/supabase/functions/demo/index.ts`
- Create: `apps/supabase/functions/demo/app.ts`
- Create: `apps/supabase/functions/demo/objects-routes.ts`
- Modify: `apps/supabase/config.toml` (add `[functions.demo]`)

**Interfaces:**
- Consumes: `errorBody` (Task 2), `LIMITS`/`exceedsRequestBody`,
  `validateCreate`/`validateReplace`/`validatePatch`/`parseIdFilter`/`isUuid`,
  `toResource` (Task 3), `createScopedClient` from `../_shared/client.ts`.
- Produces: `createApp(): Hono` from `app.ts`, and
  `registerObjectsRoutes(app: Hono): void` from `objects-routes.ts`.

- [ ] **Step 1: Write `deno.json`**

```json
{
  "imports": {
    "hono": "npm:hono@4",
    "hono/cors": "npm:hono@4/cors",
    "@supabase/supabase-js": "npm:@supabase/supabase-js@2"
  }
}
```

- [ ] **Step 2: Write `app.ts` and `index.ts`**

`app.ts` exports `createApp()`, which builds `new Hono().basePath("/demo")`,
applies `cors({ origin: "*" })`, registers the routers, and installs a
`notFound` and an `onError` handler that both return the `errorBody` envelope.
`index.ts` is only:

```ts
import { createApp } from "./app.ts";

Deno.serve(createApp().fetch);
```

Keeping `index.ts` to one line is deliberate — it is the seam that leaves
`createApp()` importable for route-level tests without a running edge runtime.

- [ ] **Step 3: Implement `objects-routes.ts`**

Six routes on the public tier. Every one builds its client with
`createScopedClient(c.req.header("Authorization") ?? null)` and constrains
itself to public rows with `.is("owner_id", null)`, so an authenticated
session cannot reach its private rows through this tier.

- `GET /objects` — `parseIdFilter(c.req.queries("id") ?? [])`; when non-empty,
  add `.in("id", ids)`. Returns a bare array of `toResource(...)`, per the spec.
- `GET /objects/:id` — `404` when `isUuid` fails or no row comes back. Never
  let a malformed uuid reach Postgres, which would return a `22P02` error.
- `POST /objects` — `422` on validation failure; count public rows first and
  return `507` at or over `LIMITS.publicStoreMaxRows`; returns `200`.
- `PUT /objects/:id` — `validateReplace`, `404` if no row updated.
- `PATCH /objects/:id` — `validatePatch`; an empty patch returns the row
  unchanged rather than erroring.
- `DELETE /objects/:id` — `200` with
  `{ message: "Object with id '<id>' has been deleted." }`, `404` if nothing matched.

- [ ] **Step 4: Add the function to `config.toml`**

Append after `[functions.auth]`:

```toml
# The demo Objects API (a re-implementation of restful-api.dev) — everything
# under /demo. verify_jwt = false because /demo/objects and /demo/login are
# unauthenticated by design; the /demo/collections routes check the bearer
# token themselves so they can return this API's own 401 envelope.
[functions.demo]
enabled = true
verify_jwt = false
import_map = "./functions/demo/deno.json"
entrypoint = "./functions/demo/index.ts"
```

- [ ] **Step 5: Verify the function typechecks and the suite still passes**

Run: `cd apps/supabase && deno check functions/demo/index.ts && deno test functions/demo/`
Expected: both PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/supabase/functions/demo apps/supabase/config.toml
git commit -m "Add the demo Edge Function and its public /demo/objects tier"
```

---

### Task 5: `/demo/login`

**Files:**
- Create: `apps/supabase/functions/demo/login-routes.ts`
- Modify: `apps/supabase/functions/demo/app.ts` (register the router)

**Interfaces:**
- Consumes: `validateSignInInput`, `gotrueErrorMessage`, `statusForGotrueError`,
  `sessionResponse` from `../_shared/auth.ts`; `errorBody` from `./errors.ts`.
- Produces: `registerLoginRoutes(app: Hono): void`.

- [ ] **Step 1: Implement the route**

`POST /login` mirrors the password-grant half of `functions/auth/index.ts` —
`fetch` to `${SUPABASE_URL}/auth/v1/token?grant_type=password` with the anon
key — then maps the GoTrue session onto the demo spec's `AuthResponse`:

```ts
return c.json({
  token: session.access_token,
  expiresAt: new Date(session.expires_at * 1000).toISOString(),
});
```

Failures return the `errorBody` envelope at `statusForGotrueError(status)`.
A missing `SUPABASE_URL`/`SUPABASE_ANON_KEY` returns `500`.

Do not re-implement validation or error extraction — import the four helpers
from `_shared/auth.ts`. The only new logic is the response shape.

- [ ] **Step 2: Verify**

Run: `cd apps/supabase && deno check functions/demo/index.ts`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add apps/supabase/functions/demo
git commit -m "Add POST /demo/login, issuing a Supabase session token"
```

---

### Task 6: The authenticated `/demo/collections` tier

**Files:**
- Create: `apps/supabase/functions/demo/collections-routes.ts`
- Modify: `apps/supabase/functions/demo/app.ts` (register the router)

**Interfaces:**
- Consumes: everything from Tasks 2 and 3, plus `createScopedClient`.
- Produces: `registerCollectionsRoutes(app: Hono): void`.

- [ ] **Step 1: Implement the auth + override middleware**

A single `withOwner` helper resolves the caller once per request:

1. Read `Authorization`. Missing → `401` envelope.
2. `const { data, error } = await createScopedClient(authHeader).auth.getUser()`.
   Error or no user → `401` envelope.
3. Return `{ supabase, ownerId: data.user.id }`.

The `?status=` override runs *before* step 1 on every collections route: if
`resolveStatusOverride(c.req.query("status"))` returns a non-2xx code, return
`errorBody(code)` at that status immediately, doing no database work and not
even checking auth. A 2xx override is remembered and applied to the normal
success response instead of its usual status.

- [ ] **Step 2: Implement the routes**

Every query is scoped with `.eq("owner_id", ownerId)` and, where a collection
is named, `.eq("collection_name", name)`. RLS enforces the same thing; the
explicit filters are what keep the public tier's rows out of these responses.

- `GET /collections` — select the caller's rows, `toCollectionInfos(rows)`.
- `GET /collections/:name/objects` — `422` if `isValidCollectionName` fails.
- `GET /collections/:name/objects/:id` — `404` on a non-uuid id or no row.
- `POST /collections/:name/objects` — `422` on bad name or body; then the two
  caps: count the caller's distinct collections (`507` at
  `LIMITS.collectionsPerOwner` when this name is new) and the rows already in
  this collection (`507` at `LIMITS.objectsPerCollection`); insert with
  `owner_id` and `collection_name` set; `200`.
- `PUT` / `PATCH` `/collections/:name/objects/:id` — as the public tier, scoped.
- `DELETE /collections/:name/objects/:id` — the same confirmation message shape.

- [ ] **Step 3: Verify**

Run: `cd apps/supabase && deno check functions/demo/index.ts && deno test functions/demo/`
Expected: both PASS.

- [ ] **Step 4: Commit**

```bash
git add apps/supabase/functions/demo
git commit -m "Add the authenticated /demo/collections tier"
```

---

### Task 7: OpenAPI documentation and full verification

**Files:**
- Modify: `apps/api-docs/openapi.yaml`

**Interfaces:**
- Consumes: the final route list from Tasks 4–6.
- Produces: nothing consumed by later tasks.

- [ ] **Step 1: Add the `demo` tag**

Append to the `tags:` list, in the voice of the existing entries:

```yaml
  - name: demo
    description: >
      The `demo` Edge Function (`apps/supabase/functions/demo/`) — a
      re-implementation of restful-api.dev's Objects API, kept entirely
      behind `/demo` and backed by the `demo_objects` table. Unlike every
      other route here it answers with `{error, message, statusCode}`, and
      its `POST`s return `200` rather than `201`, because it mirrors that
      API's contract rather than this one's conventions.
```

- [ ] **Step 2: Add the schemas**

Under `components.schemas`, add `DemoObject`, `DemoObjectCreate`,
`DemoObjectPatch`, `DemoCollectionInfo`, `DemoAuthResponse` and `DemoError`,
matching the shapes in `apps/openapi-demo.yaml` with the deviations this build
made (`token` not `apiKey`; `id` a uuid string).

- [ ] **Step 3: Add the 14 paths**

`/demo/objects`, `/demo/objects/{id}`, `/demo/collections`,
`/demo/collections/{collectionName}/objects`,
`/demo/collections/{collectionName}/objects/{id}`, `/demo/login` — every
method from the spec, each carrying the `demo` tag. Collections operations get
the `status` query parameter and `bearerAuth` security; public operations get
`security: []` to opt out of the file's global requirement.

- [ ] **Step 4: Verify the spec parses**

Run: `cd apps/api-docs && node -e "const y=require('js-yaml');y.load(require('fs').readFileSync('openapi.yaml','utf8'));console.log('ok')"`
If `js-yaml` is not available, run `pnpm --filter @csmf/api-docs dev` and load
`http://localhost:4400` — Swagger UI reports a parse error if the file is bad.

- [ ] **Step 5: Run every gate**

Run, from the repo root:

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Expected: all PASS. `pnpm test` runs both workspaces via turbo, per `CLAUDE.md`
— the point is catching regressions elsewhere, not just the new tests.

- [ ] **Step 6: Commit**

```bash
git add apps/api-docs/openapi.yaml
git commit -m "Document the demo Objects API in the OpenAPI spec"
```

---

## Deployment notes (not part of the plan's tasks)

The migration is applied with `supabase db push` from `apps/supabase/`, and the
function deployed with `supabase functions deploy demo`. After the push, run
`pnpm --filter @csmf/supabase gen-types` to regenerate `types/database.ts` from
the live schema — it should produce a `demo_objects` block identical to the one
hand-written in Task 1.
