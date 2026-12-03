/**
 * The public tier is unauthenticated by design, so these caps are the only
 * thing between it and an unbounded write surface. The size limits are
 * mirrored by CHECK constraints on `demo_objects`; the count limits need a
 * query, so they are enforced in the route handlers.
 */
export const LIMITS = {
  nameMaxLength: 200,
  dataMaxBytes: 16384,
  publicStoreMaxRows: 10000,
  collectionsPerOwner: 50,
  objectsPerCollection: 200,
  requestBodyMaxBytes: 1048576,
} as const;

const encoder = new TextEncoder();

/** Size of a value once serialized, in bytes — `octet_length` in Postgres. */
export function serializedByteLength(value: unknown): number {
  return encoder.encode(JSON.stringify(value) ?? "").length;
}

export function exceedsDataSize(data: unknown): boolean {
  return serializedByteLength(data) > LIMITS.dataMaxBytes;
}

/**
 * A cheap pre-filter on `Content-Length`, not a real guard — a caller can lie
 * or omit the header, which is why the per-field size limits exist too. An
 * absent or unparseable header is therefore treated as "not over the limit"
 * rather than rejected.
 */
export function exceedsRequestBody(contentLength: string | null): boolean {
  if (contentLength === null) return false;
  const bytes = Number(contentLength);
  if (!Number.isFinite(bytes)) return false;
  return bytes > LIMITS.requestBodyMaxBytes;
}
