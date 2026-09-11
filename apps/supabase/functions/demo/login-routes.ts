import type { Hono } from "hono";
import {
  gotrueErrorMessage,
  sessionResponse,
  statusForGotrueError,
  validateSignInInput,
} from "../_shared/auth.ts";
import { fail } from "./http.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY");

/**
 * `POST /demo/login` — where a caller gets the token the /demo/collections
 * routes require.
 *
 * The delivered spec has this issue an API key; this build issues the Supabase
 * session token instead, so the private tier can be scoped by auth.uid() and
 * RLS does the real enforcement. The spec's companion `/register` is
 * deliberately absent: this repo's RLS model treats any authenticated session
 * as the admin, so open signup would mint blog admins rather than sandboxed
 * demo accounts.
 *
 * Validation and GoTrue error handling are reused wholesale from the existing
 * `auth` function — the only new logic here is the response shape.
 */
export function registerLoginRoutes(app: Hono): void {
  app.post("/login", async (c) => {
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
      return fail(c, 500, "Auth is not configured on this deployment.");
    }

    const input = await c.req.json().catch(() => null);
    const validated = validateSignInInput(input);
    if (!validated.success) return fail(c, 422, validated.error);

    let status: number;
    let body: unknown;
    try {
      const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
        method: "POST",
        headers: { apikey: SUPABASE_ANON_KEY, "Content-Type": "application/json" },
        body: JSON.stringify(validated.data),
      });
      status = res.status;
      body = await res.json().catch(() => ({}));
      if (!res.ok) return fail(c, statusForGotrueError(status), gotrueErrorMessage(body, status));
    } catch (err) {
      return fail(c, 502, err instanceof Error ? err.message : String(err));
    }

    const session = sessionResponse(body);
    if (!session) return fail(c, 502, "Sign-in succeeded but returned no session.");

    return c.json({
      token: session.access_token,
      expiresAt: new Date(session.expires_at * 1000).toISOString(),
    });
  });
}
