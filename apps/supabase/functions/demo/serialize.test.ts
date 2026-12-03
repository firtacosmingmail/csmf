import { assertEquals } from "jsr:@std/assert@1";
import { deletedMessage, toCollectionInfos, toResource } from "./serialize.ts";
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

Deno.test("toResource turns a null or non-object data blob into an empty object", () => {
  assertEquals(toResource(row({ data: null })).data, {});
  assertEquals(toResource(row({ data: [1, 2] })).data, {});
  assertEquals(toResource(row({ data: "nope" })).data, {});
});

Deno.test("toCollectionInfos groups rows, counts them, and sorts by name", () => {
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

Deno.test("toCollectionInfos dates a collection from its earliest object", () => {
  const infos = toCollectionInfos([
    row({ collection_name: "gear", created_at: "2026-09-05T00:00:00Z" }),
    row({ collection_name: "gear", created_at: "2026-09-03T00:00:00Z" }),
    row({ collection_name: "gear", created_at: "2026-09-09T00:00:00Z" }),
  ]);
  assertEquals(infos, [{ name: "gear", objectCount: 3, createdAt: "2026-09-03T00:00:00Z" }]);
});

Deno.test("toCollectionInfos ignores rows with no collection", () => {
  assertEquals(toCollectionInfos([row({ collection_name: null })]), []);
  assertEquals(toCollectionInfos([]), []);
});

Deno.test("deletedMessage matches the delivered spec's wording", () => {
  assertEquals(deletedMessage("7"), { message: "Object with id '7' has been deleted." });
});
