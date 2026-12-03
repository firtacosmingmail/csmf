import type { ObjectData } from "./validation.ts";

/** A `demo_objects` row as it comes back from PostgREST. */
export type DemoObjectRow = {
  id: string;
  name: string;
  data: unknown;
  collection_name: string | null;
  owner_id: string | null;
  created_at: string;
  updated_at: string;
};

/** The object shape the delivered spec puts on the wire. */
export type ObjectResource = {
  id: string;
  name: string;
  data: ObjectData;
  createdAt: string;
  updatedAt: string;
};

export type CollectionInfo = {
  name: string;
  objectCount: number;
  createdAt: string;
};

function asObjectData(value: unknown): ObjectData {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return {};
  return value as ObjectData;
}

/**
 * Maps a row to the wire shape. This is also the boundary that keeps
 * `owner_id` and `collection_name` — the tier columns — out of every response.
 */
export function toResource(row: DemoObjectRow): ObjectResource {
  return {
    id: row.id,
    name: row.name,
    data: asObjectData(row.data),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Collections are derived, not stored: one exists exactly as long as it holds
 * at least one object, and is dated from its earliest one. That is what makes
 * "created implicitly on first write" true without a table that could drift
 * out of sync with its contents.
 */
export function toCollectionInfos(rows: DemoObjectRow[]): CollectionInfo[] {
  const byName = new Map<string, CollectionInfo>();

  for (const row of rows) {
    const name = row.collection_name;
    if (name === null) continue;

    const existing = byName.get(name);
    if (!existing) {
      byName.set(name, { name, objectCount: 1, createdAt: row.created_at });
      continue;
    }
    existing.objectCount += 1;
    if (row.created_at < existing.createdAt) existing.createdAt = row.created_at;
  }

  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** The delivered spec's DELETE confirmation body. */
export function deletedMessage(id: string): { message: string } {
  return { message: `Object with id '${id}' has been deleted.` };
}
