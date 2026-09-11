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
    // Lower bound is 200, not 100: `Response` cannot be constructed with an
    // informational status, so honouring `?status=100` would crash the route
    // rather than simulate anything.
    return code >= 200 && code <= 599 ? code : null;
  }

  return CODES_BY_NAME.get(value.toUpperCase()) ?? null;
}

/**
 * Statuses that must not carry a response body. Constructing one with a body
 * throws, so the override path answers these with an empty body instead.
 */
const NULL_BODY_STATUSES = new Set([204, 205, 304]);

export function forbidsBody(status: number): boolean {
  return NULL_BODY_STATUSES.has(status);
}
