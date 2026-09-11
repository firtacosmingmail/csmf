import { assertEquals } from "jsr:@std/assert@1";
import { exceedsDataSize, exceedsRequestBody, LIMITS, serializedByteLength } from "./limits.ts";

Deno.test("serializedByteLength measures UTF-8 bytes, not characters", () => {
  // "é" is one character but two UTF-8 bytes; JSON.stringify adds the quotes.
  assertEquals(serializedByteLength("é"), 4);
});

Deno.test("exceedsDataSize is false at the limit and true one byte over", () => {
  // JSON.stringify({k: "<N x's>"}) is `{"k":"..."}` — 8 bytes of scaffolding
  // around the N-byte string, so N = dataMaxBytes - 8 lands exactly on the cap.
  const atLimit = { k: "x".repeat(LIMITS.dataMaxBytes - 8) };
  assertEquals(serializedByteLength(atLimit), LIMITS.dataMaxBytes);
  assertEquals(exceedsDataSize(atLimit), false);

  const overLimit = { k: "x".repeat(LIMITS.dataMaxBytes - 7) };
  assertEquals(exceedsDataSize(overLimit), true);
});

Deno.test("exceedsRequestBody reads Content-Length and ignores a missing one", () => {
  assertEquals(exceedsRequestBody(null), false);
  assertEquals(exceedsRequestBody("not-a-number"), false);
  assertEquals(exceedsRequestBody(String(LIMITS.requestBodyMaxBytes)), false);
  assertEquals(exceedsRequestBody(String(LIMITS.requestBodyMaxBytes + 1)), true);
});

Deno.test("the caps match the values the spec fixed", () => {
  assertEquals(LIMITS.nameMaxLength, 200);
  assertEquals(LIMITS.dataMaxBytes, 16384);
  assertEquals(LIMITS.publicStoreMaxRows, 10000);
  assertEquals(LIMITS.collectionsPerOwner, 50);
  assertEquals(LIMITS.objectsPerCollection, 200);
  assertEquals(LIMITS.requestBodyMaxBytes, 1048576);
});
