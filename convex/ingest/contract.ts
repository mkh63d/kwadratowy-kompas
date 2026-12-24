import { z } from "zod";

export const IngestRequest = z
  .object({
    source: z.string().regex(/^[a-z0-9-]+$/),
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
