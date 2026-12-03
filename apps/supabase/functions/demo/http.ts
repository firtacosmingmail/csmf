import type { Context } from "hono";
import { errorBody } from "./errors.ts";
import { exceedsRequestBody } from "./limits.ts";
import type { Validated } from "./validation.ts";

// deno-lint-ignore no-explicit-any
type AnyContext = Context<any, any, any>;

/** Every non-2xx response in this API goes through here, so the envelope is uniform. */
// deno-lint-ignore no-explicit-any
export function fail(c: AnyContext, status: number, message?: string): any {
  return c.json(errorBody(status, message), status as 400);
}

/**
 * Reads and validates a JSON body, collapsing the three ways it can go wrong
 * — too large, unparseable, schema violation — into the right status each
 * time. Returns `null` when it has already written the error response.
 */
export async function readJsonBody<T>(
  c: AnyContext,
  validator: (input: unknown) => Validated<T>,
  // deno-lint-ignore no-explicit-any
): Promise<{ ok: true; data: T } | { ok: false; response: any }> {
  if (exceedsRequestBody(c.req.header("Content-Length") ?? null)) {
    return { ok: false, response: fail(c, 413) };
  }

  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return { ok: false, response: fail(c, 400, "Request body must be valid JSON.") };
  }

  const validated = validator(raw);
  if (!validated.success) {
    return { ok: false, response: fail(c, 422, validated.error) };
  }
  return { ok: true, data: validated.data };
}
