import { z } from "zod";

const SourceKey = z.string().regex(/^[a-z0-9-]+$/);

export const IngestRequest = z
  .object({
    source: SourceKey,
    items: z
      .array(
        z
          .object({
            externalId: z.string().min(1).max(200),
            text: z.string().min(1).max(20_000),
            postedAt: z.number().int().positive().optional(),
            url: z.url({ protocol: /^https$/ }).optional(),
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
      error: z.string().min(1).max(500).optional(),
    })
    .strict(),
]);
