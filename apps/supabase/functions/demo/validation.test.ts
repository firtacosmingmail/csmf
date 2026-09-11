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
  assertEquals(validateCreate({ data: { a: 1 } }).success, false);
  assertEquals(validateCreate({}).success, false);
});

Deno.test("validateCreate defaults data to an empty object", () => {
  assertEquals(validateCreate({ name: "Apple MacBook Pro 16" }), {
    success: true,
    data: { name: "Apple MacBook Pro 16", data: {} },
  });
});

Deno.test("validateCreate keeps arbitrary nested data untouched", () => {
  const data = { year: 2019, price: 1849.99, "CPU model": "Intel Core i9", nested: { a: [1, 2] } };
  assertEquals(validateCreate({ name: "n", data }), { success: true, data: { name: "n", data } });
});

Deno.test("validateCreate rejects a name longer than the limit", () => {
  assertEquals(validateCreate({ name: "x".repeat(201) }).success, false);
  assertEquals(validateCreate({ name: "x".repeat(200) }).success, true);
});

Deno.test("validateCreate rejects a blank name", () => {
  assertEquals(validateCreate({ name: "   " }).success, false);
});

Deno.test("validateCreate rejects a data that is not a JSON object", () => {
  assertEquals(validateCreate({ name: "n", data: [1, 2] }).success, false);
  assertEquals(validateCreate({ name: "n", data: "str" }).success, false);
  assertEquals(validateCreate({ name: "n", data: null }).success, false);
});

Deno.test("validateCreate rejects unknown top-level fields", () => {
  assertEquals(validateCreate({ name: "n", id: "7" }).success, false);
});

Deno.test("validateCreate rejects data over the size limit before it reaches the DB", () => {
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
  assertEquals(isValidCollectionName("x".repeat(64)), true);
  assertEquals(isValidCollectionName(""), false);
  assertEquals(isValidCollectionName("has space"), false);
  assertEquals(isValidCollectionName("x".repeat(65)), false);
});

Deno.test("isUuid accepts a uuid and rejects the spec's example ids", () => {
  assertEquals(isUuid(UUID_A), true);
  assertEquals(isUuid("7"), false);
  assertEquals(isUuid("not-a-uuid"), false);
});

Deno.test("parseIdFilter drops non-uuids, dedupes, and preserves first-seen order", () => {
  assertEquals(parseIdFilter([]), []);
  assertEquals(parseIdFilter([UUID_B, "7", UUID_A, UUID_B]), [UUID_B, UUID_A]);
  assertEquals(parseIdFilter(["7", "banana"]), []);
});
