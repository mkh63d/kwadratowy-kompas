import { z } from "zod";

const SourceKey = z.string().regex(/^[a-z0-9-]+$/);

// Convex refuses a string with a lone surrogate, which would be a 500 the sender retries forever.
const isWellFormed = (value: string) => !/\p{Surrogate}/u.test(value);
const WELL_FORMED = "must not contain a lone surrogate";

export const IngestRequest = z
  .object({
    source: SourceKey,
    items: z
      .array(
        z
          .object({
            externalId: z
              .string()
              .min(1)
              .max(200)
              .refine(isWellFormed, WELL_FORMED),
            text: z
              .string()
              .min(1)
              .max(20_000)
              .refine(isWellFormed, WELL_FORMED),
            postedAt: z.number().int().positive().optional(),
            url: z
              .url({ protocol: /^https$/ })
              .refine(isWellFormed, WELL_FORMED)
              .optional(),
          })
          .strict(),
      )
      .min(1)
      .max(50),
  })
  .strict();

export const IngestRunRequest = z.discriminatedUnion("phase", [
  z.object({ phase: z.literal("start"), source: SourceKey }).strict(),
  z
    .object({
      phase: z.literal("finish"),
      source: SourceKey,
      foundCount: z.number().int().min(0).max(10_000),
      error: z
        .string()
        .min(1)
        .max(500)
        .refine(isWellFormed, WELL_FORMED)
        .optional(),
    })
    .strict(),
]);
