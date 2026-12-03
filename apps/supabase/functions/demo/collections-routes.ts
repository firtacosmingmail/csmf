import type { Context, Hono } from "hono";
import { createScopedClient } from "../_shared/client.ts";
import { statusForPostgresError } from "../_shared/http.ts";
import type { Json } from "../../types/database.ts";
import { errorBody } from "./errors.ts";
import { fail, readJsonBody } from "./http.ts";
import { LIMITS } from "./limits.ts";
import { deletedMessage, toCollectionInfos, toResource } from "./serialize.ts";
import type { DemoObjectRow } from "./serialize.ts";
import { forbidsBody, resolveStatusOverride } from "./status-override.ts";
import { isUuid, isValidCollectionName, validateCreate, validatePatch, validateReplace } from "./validation.ts";

const COLUMNS = "id, name, data, collection_name, owner_id, created_at, updated_at";

// deno-lint-ignore no-explicit-any
type AnyContext = Context<any, any, any>;

type Caller = {
  supabase: ReturnType<typeof createScopedClient>;
  ownerId: string;
};

/**
 * Resolves the caller from the bearer token. The function validates the token
 * itself (rather than letting the platform's verify_jwt reject the request) so
 * a bad token comes back in this API's own error envelope.
 */
async function resolveCaller(c: AnyContext): Promise<Caller | null> {
  const authHeader = c.req.header("Authorization");
  if (!authHeader) return null;

  const supabase = createScopedClient(authHeader);
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;

  return { supabase, ownerId: data.user.id };
}

/**
 * The delivered spec's `?status=` override, so clients can exercise their error
 * handling against a real response.
 *
 * A non-2xx override short-circuits the route entirely — no auth check, no
 * database work — and returns the envelope for that code. A 2xx override is
 * handed back to the route to use as its success status instead.
 */
function overrideFor(c: AnyContext): { short: Response | null; successStatus: number | null } {
  const code = resolveStatusOverride(c.req.query("status"));
  if (code === null) return { short: null, successStatus: null };
  if (forbidsBody(code)) return { short: c.body(null, code as 204), successStatus: null };
  if (code >= 200 && code < 300) return { short: null, successStatus: code };
  return { short: c.json(errorBody(code), code as 400), successStatus: null };
}

export function registerCollectionsRoutes(app: Hono): void {
  /**
   * Wraps a handler with the override check and the auth check, in that order,
   * so every collections route shares one definition of both.
   */
  const authed = (handler: (c: AnyContext, caller: Caller, successStatus: number | null) => Promise<Response>) =>
    async (c: AnyContext): Promise<Response> => {
      const { short, successStatus } = overrideFor(c);
      if (short) return short;

      const caller = await resolveCaller(c);
      if (!caller) return fail(c, 401, "Missing or invalid bearer token.");

      return handler(c, caller, successStatus);
    };

  // Scopes a query to the caller. RLS enforces the same thing; these filters
  // are what keep the public tier's ownerless rows out of every response here.
  const ok = (c: AnyContext, body: unknown, successStatus: number | null) =>
    c.json(body, (successStatus ?? 200) as 200);

  app.get(
    "/collections",
    authed(async (c, { supabase, ownerId }, successStatus) => {
      const { data, error } = await supabase
        .from("demo_objects")
        .select(COLUMNS)
        .eq("owner_id", ownerId)
        .not("collection_name", "is", null);

      if (error) return fail(c, statusForPostgresError(error.code), error.message);
      return ok(c, toCollectionInfos(data as DemoObjectRow[]), successStatus);
    }),
  );

  app.get(
    "/collections/:name/objects",
    authed(async (c, { supabase, ownerId }, successStatus) => {
      const name = c.req.param("name") ?? "";
      if (!isValidCollectionName(name)) return fail(c, 422, `'${name}' is not a valid collection name.`);

      const { data, error } = await supabase
        .from("demo_objects")
        .select(COLUMNS)
        .eq("owner_id", ownerId)
        .eq("collection_name", name)
        .order("created_at", { ascending: false });

      if (error) return fail(c, statusForPostgresError(error.code), error.message);
      return ok(c, (data as DemoObjectRow[]).map(toResource), successStatus);
    }),
  );

  app.get(
    "/collections/:name/objects/:id",
    authed(async (c, { supabase, ownerId }, successStatus) => {
      const name = c.req.param("name") ?? "";
      const id = c.req.param("id") ?? "";
      if (!isValidCollectionName(name)) return fail(c, 422, `'${name}' is not a valid collection name.`);
      if (!isUuid(id)) return fail(c, 404, `Object with id '${id}' not found.`);

      const { data, error } = await supabase
        .from("demo_objects")
        .select(COLUMNS)
        .eq("owner_id", ownerId)
        .eq("collection_name", name)
        .eq("id", id)
        .maybeSingle();

      if (error) return fail(c, statusForPostgresError(error.code), error.message);
      if (!data) return fail(c, 404, `Object with id '${id}' not found.`);
      return ok(c, toResource(data as DemoObjectRow), successStatus);
    }),
  );

  app.post(
    "/collections/:name/objects",
    authed(async (c, { supabase, ownerId }, successStatus) => {
      const name = c.req.param("name") ?? "";
      if (!isValidCollectionName(name)) return fail(c, 422, `'${name}' is not a valid collection name.`);

      const body = await readJsonBody(c, validateCreate);
      if (!body.ok) return body.response;

      // The collection is created implicitly by the first object landing in
      // it, so both caps are checked here rather than at a create-collection
      // step that does not exist.
      const { data: owned, error: ownedError } = await supabase
        .from("demo_objects")
        .select("collection_name")
        .eq("owner_id", ownerId)
        .not("collection_name", "is", null);

      if (ownedError) return fail(c, statusForPostgresError(ownedError.code), ownedError.message);

      const names = owned as { collection_name: string | null }[];
      const distinct = new Set(names.map((row) => row.collection_name));
      if (!distinct.has(name) && distinct.size >= LIMITS.collectionsPerOwner) {
        return fail(c, 507, `You have reached the limit of ${LIMITS.collectionsPerOwner} collections.`);
      }

      const inCollection = names.filter((row) => row.collection_name === name).length;
      if (inCollection >= LIMITS.objectsPerCollection) {
        return fail(
          c,
          507,
          `Collection '${name}' is full (${LIMITS.objectsPerCollection} objects).`,
        );
      }

      const { data, error } = await supabase
        .from("demo_objects")
        .insert({
          name: body.data.name,
          data: body.data.data as Json,
          collection_name: name,
          owner_id: ownerId,
        })
        .select(COLUMNS)
        .single();

      if (error) return fail(c, statusForPostgresError(error.code), error.message);
      return ok(c, toResource(data as DemoObjectRow), successStatus);
    }),
  );

  app.put(
    "/collections/:name/objects/:id",
    authed(async (c, { supabase, ownerId }, successStatus) => {
      const name = c.req.param("name") ?? "";
      const id = c.req.param("id") ?? "";
      if (!isValidCollectionName(name)) return fail(c, 422, `'${name}' is not a valid collection name.`);
      if (!isUuid(id)) return fail(c, 404, `Object with id '${id}' not found.`);

      const body = await readJsonBody(c, validateReplace);
      if (!body.ok) return body.response;

      const { data, error } = await supabase
        .from("demo_objects")
        .update({ name: body.data.name, data: body.data.data as Json })
        .eq("owner_id", ownerId)
        .eq("collection_name", name)
        .eq("id", id)
        .select(COLUMNS)
        .maybeSingle();

      if (error) return fail(c, statusForPostgresError(error.code), error.message);
      if (!data) return fail(c, 404, `Object with id '${id}' not found.`);
      return ok(c, toResource(data as DemoObjectRow), successStatus);
    }),
  );

  app.patch(
    "/collections/:name/objects/:id",
    authed(async (c, { supabase, ownerId }, successStatus) => {
      const name = c.req.param("name") ?? "";
      const id = c.req.param("id") ?? "";
      if (!isValidCollectionName(name)) return fail(c, 422, `'${name}' is not a valid collection name.`);
      if (!isUuid(id)) return fail(c, 404, `Object with id '${id}' not found.`);

      const body = await readJsonBody(c, validatePatch);
      if (!body.ok) return body.response;

      const patch: { name?: string; data?: Json } = {};
      if (body.data.name !== undefined) patch.name = body.data.name;
      if (body.data.data !== undefined) patch.data = body.data.data as Json;

      // An empty patch is a read: PostgREST rejects update({}).
      const query = Object.keys(patch).length === 0
        ? supabase.from("demo_objects").select(COLUMNS)
        : supabase.from("demo_objects").update(patch).select(COLUMNS);

      const { data, error } = await query
        .eq("owner_id", ownerId)
        .eq("collection_name", name)
        .eq("id", id)
        .maybeSingle();

      if (error) return fail(c, statusForPostgresError(error.code), error.message);
      if (!data) return fail(c, 404, `Object with id '${id}' not found.`);
      return ok(c, toResource(data as DemoObjectRow), successStatus);
    }),
  );

  app.delete(
    "/collections/:name/objects/:id",
    authed(async (c, { supabase, ownerId }, successStatus) => {
      const name = c.req.param("name") ?? "";
      const id = c.req.param("id") ?? "";
      if (!isValidCollectionName(name)) return fail(c, 422, `'${name}' is not a valid collection name.`);
      if (!isUuid(id)) return fail(c, 404, `Object with id '${id}' not found.`);

      const { data, error } = await supabase
        .from("demo_objects")
        .delete()
        .eq("owner_id", ownerId)
        .eq("collection_name", name)
        .eq("id", id)
        .select("id");

      if (error) return fail(c, statusForPostgresError(error.code), error.message);
      if (!data || data.length === 0) return fail(c, 404, `Object with id '${id}' not found.`);
      return ok(c, deletedMessage(id), successStatus);
    }),
  );
}
