import { assertEquals } from "jsr:@std/assert@1";
import { errorBody, statusName } from "./errors.ts";

Deno.test("statusName maps known codes to their symbolic name", () => {
  assertEquals(statusName(404), "NOT_FOUND");
  assertEquals(statusName(422), "VALIDATION_ERROR");
  assertEquals(statusName(507), "INSUFFICIENT_STORAGE");
});

Deno.test("statusName falls back to ERROR for unknown codes", () => {
  assertEquals(statusName(499), "ERROR");
});

Deno.test("errorBody builds the delivered spec's envelope", () => {
  assertEquals(errorBody(404, "Object with id '99' not found."), {
    error: "NOT_FOUND",
    message: "Object with id '99' not found.",
    statusCode: 404,
  });
});

Deno.test("errorBody supplies a default message when none is given", () => {
  const body = errorBody(401);
  assertEquals(body.error, "UNAUTHORIZED");
  assertEquals(body.statusCode, 401);
  assertEquals(typeof body.message, "string");
  assertEquals(body.message.length > 0, true);
});
