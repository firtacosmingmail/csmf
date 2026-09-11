import type { Hono } from "hono";
import { createScopedClient } from "../_shared/client.ts";
import { statusForPostgresError } from "../_shared/http.ts";
import type { Json } from "../../types/database.ts";
import { fail, readJsonBody } from "./http.ts";
import { LIMITS } from "./limits.ts";
import { deletedMessage, toResource } from "./serialize.ts";
import type { DemoObjectRow } from "./serialize.ts";
import { isUuid, parseIdFilter, validateCreate, validatePatch, validateReplace } from "./validation.ts";

const COLUMNS = "id, name, data, collection_name, owner_id, created_at, updated_at";

function client(authHeader: string | null) {
  return createScopedClient(authHeader);
}

/**
 * The public, unauthenticated tier: one shared store, no owner, no collection.
 *
 * Every query here is pinned to `owner_id is null`. RLS enforces the same
 * thing, but the explicit filter is what stops an *authenticated* caller — who
 * can legitimately see their own private rows — from reaching them through
 * this tier.
 */
export function registerObjectsRoutes(app: Hono): void {
  app.get("/objects", async (c) => {
    const supabase = client(c.req.header("Authorization") ?? null);
    const ids = parseIdFilter(c.req.queries("id") ?? []);

    let query = supabase.from("demo_objects").select(COLUMNS).is("owner_id", null);
    if (ids.length > 0) query = query.in("id", ids);

    const { data, error } = await query.order("created_at", { ascending: false });
    if (error) return fail(c, statusForPostgresError(error.code), error.message);

    // A bare array, not an envelope — the delivered spec's contract.
    return c.json((data as DemoObjectRow[]).map(toResource));
  });

  app.get("/objects/:id", async (c) => {
    const id = c.req.param("id");
    if (!isUuid(id)) return fail(c, 404, `Object with id '${id}' not found.`);

    const supabase = client(c.req.header("Authorization") ?? null);
    const { data, error } = await supabase
      .from("demo_objects")
      .select(COLUMNS)
      .is("owner_id", null)
      .eq("id", id)
      .maybeSingle();

    if (error) return fail(c, statusForPostgresError(error.code), error.message);
    if (!data) return fail(c, 404, `Object with id '${id}' not found.`);
    return c.json(toResource(data as DemoObjectRow));
  });

  app.post("/objects", async (c) => {
    const body = await readJsonBody(c, validateCreate);
    if (!body.ok) return body.response;

    const supabase = client(c.req.header("Authorization") ?? null);

    // The store-wide cap: the only bound on an unauthenticated write surface.
    const { count, error: countError } = await supabase
      .from("demo_objects")
      .select("id", { count: "exact", head: true })
      .is("owner_id", null);

    if (countError) return fail(c, statusForPostgresError(countError.code), countError.message);
    if ((count ?? 0) >= LIMITS.publicStoreMaxRows) {
      return fail(c, 507, `The public store is full (${LIMITS.publicStoreMaxRows} objects).`);
    }

    const { data, error } = await supabase
      .from("demo_objects")
      .insert({ name: body.data.name, data: body.data.data as Json })
      .select(COLUMNS)
      .single();

    if (error) return fail(c, statusForPostgresError(error.code), error.message);
    // 200, not 201 — the delivered spec's contract.
    return c.json(toResource(data as DemoObjectRow));
  });

  app.put("/objects/:id", async (c) => {
    const id = c.req.param("id");
    if (!isUuid(id)) return fail(c, 404, `Object with id '${id}' not found.`);

    const body = await readJsonBody(c, validateReplace);
    if (!body.ok) return body.response;

    const supabase = client(c.req.header("Authorization") ?? null);
    const { data, error } = await supabase
      .from("demo_objects")
      .update({ name: body.data.name, data: body.data.data as Json })
      .is("owner_id", null)
      .eq("id", id)
      .select(COLUMNS)
      .maybeSingle();

    if (error) return fail(c, statusForPostgresError(error.code), error.message);
    if (!data) return fail(c, 404, `Object with id '${id}' not found.`);
    return c.json(toResource(data as DemoObjectRow));
  });

  app.patch("/objects/:id", async (c) => {
    const id = c.req.param("id");
    if (!isUuid(id)) return fail(c, 404, `Object with id '${id}' not found.`);

    const body = await readJsonBody(c, validatePatch);
    if (!body.ok) return body.response;

    const supabase = client(c.req.header("Authorization") ?? null);
    const patch: { name?: string; data?: Json } = {};
    if (body.data.name !== undefined) patch.name = body.data.name;
    if (body.data.data !== undefined) patch.data = body.data.data as Json;

    // An empty patch is a read: `update({})` would be rejected by PostgREST.
    const query = Object.keys(patch).length === 0
      ? supabase.from("demo_objects").select(COLUMNS)
      : supabase.from("demo_objects").update(patch).select(COLUMNS);

    const { data, error } = await query.is("owner_id", null).eq("id", id).maybeSingle();

    if (error) return fail(c, statusForPostgresError(error.code), error.message);
    if (!data) return fail(c, 404, `Object with id '${id}' not found.`);
    return c.json(toResource(data as DemoObjectRow));
  });

  app.delete("/objects/:id", async (c) => {
    const id = c.req.param("id");
    if (!isUuid(id)) return fail(c, 404, `Object with id '${id}' not found.`);

    const supabase = client(c.req.header("Authorization") ?? null);
    const { data, error } = await supabase
      .from("demo_objects")
      .delete()
      .is("owner_id", null)
      .eq("id", id)
      .select("id");

    if (error) return fail(c, statusForPostgresError(error.code), error.message);
    if (!data || data.length === 0) return fail(c, 404, `Object with id '${id}' not found.`);
    return c.json(deletedMessage(id));
  });
}
