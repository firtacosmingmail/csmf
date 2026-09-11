import { z } from "npm:zod@3";
import { exceedsDataSize, LIMITS } from "./limits.ts";

export type Validated<T> = { success: true; data: T } | { success: false; error: string };

export type ObjectData = Record<string, unknown>;

const COLLECTION_NAME_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const nameSchema = z
  .string()
  .trim()
  .min(1, "name is required")
  .max(LIMITS.nameMaxLength, `name must be at most ${LIMITS.nameMaxLength} characters`);

/**
 * The spec's free-form `data` blob: any JSON *object*, arbitrarily nested.
 * `z.record` alone would accept an array (arrays are objects in JS), so the
 * shape is refined explicitly. The size cap is refined here as well as being a
 * CHECK constraint on the table, so an oversized blob comes back as a 422 from
 * validation rather than a 500 from a constraint violation.
 */
const dataSchema = z
  .record(z.unknown())
  .refine((value) => !Array.isArray(value), { message: "data must be a JSON object" })
  .refine((value) => !exceedsDataSize(value), {
    message: `data must serialize to at most ${LIMITS.dataMaxBytes} bytes`,
  });

const createSchema = z
  .object({ name: nameSchema, data: dataSchema.optional().default({}) })
  .strict();

// `.partial()` on the pre-default shape, so an omitted field stays omitted
// rather than being filled in with {} — that difference is what separates
// PATCH (leave `data` alone) from PUT (reset `data`).
const patchSchema = z.object({ name: nameSchema, data: dataSchema }).partial().strict();

export type ObjectInput = { name: string; data: ObjectData };
export type ObjectPatch = { name?: string; data?: ObjectData };

// Generic over the schema, not over its output type: `.default({})` makes
// createSchema's input and output types differ, which `z.ZodType<T>` cannot
// express.
function validate<S extends z.ZodTypeAny>(schema: S, input: unknown): Validated<z.infer<S>> {
  const result = schema.safeParse(input);
  if (!result.success) {
    return { success: false, error: result.error.issues.map((issue) => issue.message).join(", ") };
  }
  return { success: true, data: result.data };
}

export function validateCreate(input: unknown): Validated<ObjectInput> {
  return validate(createSchema, input);
}

/** PUT is a full replace, so an omitted `data` resets the blob to `{}`. */
export function validateReplace(input: unknown): Validated<ObjectInput> {
  return validate(createSchema, input);
}

export function validatePatch(input: unknown): Validated<ObjectPatch> {
  return validate(patchSchema, input);
}

export function isValidCollectionName(name: string): boolean {
  return COLLECTION_NAME_PATTERN.test(name);
}

export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

/**
 * The repeatable `?id=` filter. Ids that are not uuids are dropped rather than
 * rejected, so a mixed filter still returns the rows that do match — and so a
 * malformed id never reaches Postgres, which would answer with a 22P02 error
 * instead of an empty result.
 */
export function parseIdFilter(values: string[]): string[] {
  return [...new Set(values.filter(isUuid))];
}
