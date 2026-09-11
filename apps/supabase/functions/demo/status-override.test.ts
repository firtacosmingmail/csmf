import { assertEquals } from "jsr:@std/assert@1";
import { forbidsBody, resolveStatusOverride } from "./status-override.ts";

Deno.test("resolveStatusOverride accepts a numeric code", () => {
  assertEquals(resolveStatusOverride("401"), 401);
  assertEquals(resolveStatusOverride("200"), 200);
});

Deno.test("resolveStatusOverride accepts a symbolic name, case-insensitively", () => {
  assertEquals(resolveStatusOverride("NOT_FOUND"), 404);
  assertEquals(resolveStatusOverride("not_found"), 404);
});

Deno.test("resolveStatusOverride ignores absent values", () => {
  assertEquals(resolveStatusOverride(undefined), null);
  assertEquals(resolveStatusOverride(null), null);
  assertEquals(resolveStatusOverride(""), null);
});

Deno.test("resolveStatusOverride ignores unrecognised and out-of-range values", () => {
  assertEquals(resolveStatusOverride("banana"), null);
  assertEquals(resolveStatusOverride("99"), null);
  assertEquals(resolveStatusOverride("600"), null);
  assertEquals(resolveStatusOverride("404.5"), null);
});

Deno.test("resolveStatusOverride ignores informational codes it could not construct", () => {
  assertEquals(resolveStatusOverride("100"), null);
  assertEquals(resolveStatusOverride("199"), null);
  assertEquals(resolveStatusOverride("200"), 200);
});

Deno.test("forbidsBody flags the statuses that cannot carry one", () => {
  assertEquals(forbidsBody(204), true);
  assertEquals(forbidsBody(205), true);
  assertEquals(forbidsBody(304), true);
  assertEquals(forbidsBody(200), false);
  assertEquals(forbidsBody(404), false);
});
