import { STATUS_NAMES } from "./errors.ts";

const CODES_BY_NAME = new Map<string, number>(
  Object.entries(STATUS_NAMES).map(([code, name]) => [name, Number(code)]),
);

/**
 * Resolves the `?status=` override the delivered spec puts on every
 * authenticated endpoint, so clients can exercise their error handling against
 * a real response. Accepts a numeric code (`401`) or a symbolic name
 * (`NOT_FOUND`).
 *
 * Anything unrecognised resolves to `null`, meaning "no override" — a typo in
 * a test harness should leave the route behaving normally rather than silently
 * changing the response in a way that looks like a server bug.
 */
export function resolveStatusOverride(raw: string | null | undefined): number | null {
  const value = raw?.trim();
  if (!value) return null;

  if (/^\d+$/.test(value)) {
    const code = Number(value);
    return code >= 100 && code <= 599 ? code : null;
  }

  return CODES_BY_NAME.get(value.toUpperCase()) ?? null;
}
