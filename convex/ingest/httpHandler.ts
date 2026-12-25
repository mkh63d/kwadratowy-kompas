import { ConvexError } from "convex/values";
import type { z } from "zod";
import { internal } from "../_generated/api";
import { httpAction, type ActionCtx } from "../_generated/server";
import {
  hashIngestToken,
  parseIngestToken,
  timingSafeEqualHex,
} from "../lib/ingestToken";
import { IngestRequest, IngestRunRequest } from "./contract";

const MAX_BODY_BYTES = 65_536;
const BEARER = "Bearer ";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function errorResponse(status: number, error: string): Response {
  return jsonResponse(status, { error });
}

async function authenticate(
  ctx: Pick<ActionCtx, "runQuery">,
  request: Request,
): Promise<string | null> {
  const header = request.headers.get("Authorization");
  if (!header?.startsWith(BEARER)) return null;
  const token = header.slice(BEARER.length);
  const parsed = parseIngestToken(token);
  if (parsed === null) return null;
  const stored = await ctx.runQuery(
    internal.sources.queries.getIngestTokenHash,
    { sourceKey: parsed.sourceKey },
  );
  if (stored === null) return null;
  const matches = timingSafeEqualHex(await hashIngestToken(token), stored);
  return matches ? parsed.sourceKey : null;
}

// Counts while reading: Content-Length may be absent or false. `null` means over the limit.
async function readBodyWithinLimit(
  request: Request,
): Promise<Uint8Array | null> {
  if (request.body === null) return new Uint8Array();
  const reader = (request.body as ReadableStream<Uint8Array>).getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

function invalidPayload(issues: unknown[]): Response {
  return jsonResponse(400, { error: "invalid_payload", issues });
}

function parseJson(body: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
  } catch {
    return undefined;
  }
}

// The checks both routes share. The returned `source` is the authenticated one.
async function readRequest<T extends { source: string }>(
  ctx: Pick<ActionCtx, "runQuery">,
  request: Request,
  schema: z.ZodType<T>,
): Promise<T | Response> {
  const sourceKey = await authenticate(ctx, request);
  if (sourceKey === null) return errorResponse(401, "unauthorized");
  const body = await readBodyWithinLimit(request);
  if (body === null) return errorResponse(413, "too_large");

  const json = parseJson(body);
  if (json === undefined) return invalidPayload([]);
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    return invalidPayload(
      parsed.error.issues.map(({ path, code, message }) => ({
        path,
        code,
        message,
      })),
    );
  }
  if (parsed.data.source !== sourceKey) {
    return errorResponse(403, "source_mismatch");
  }
  return parsed.data;
}

function isSwitchOff(error: unknown): boolean {
  return (
    error instanceof ConvexError &&
    (error.data as { code?: unknown } | null)?.code === "switch_off"
  );
}

type HttpCtx = Parameters<Parameters<typeof httpAction>[0]>[0];

function withInternalError(
  handler: (ctx: HttpCtx, request: Request) => Promise<Response>,
) {
  return httpAction(async (ctx, request) => {
    try {
      return await handler(ctx, request);
    } catch (error) {
      const name = error instanceof Error ? error.name : typeof error;
      console.error(`ingest: unexpected error (${name})`);
      return errorResponse(500, "internal_error");
    }
  });
}

export const ingestHandler = withInternalError(async (ctx, request) => {
  const data = await readRequest(ctx, request, IngestRequest);
  if (data instanceof Response) return data;

  let results;
  try {
    results = await ctx.runMutation(internal.ingest.mutations.ingestBatch, {
      sourceKey: data.source,
      items: data.items,
    });
  } catch (error) {
    if (!isSwitchOff(error)) throw error;
    return jsonResponse(202, { status: "ignored", reason: "switch_off" });
  }
  return jsonResponse(200, { results });
});

export const ingestRunHandler = withInternalError(async (ctx, request) => {
  const data = await readRequest(ctx, request, IngestRunRequest);
  if (data instanceof Response) return data;

  const { kind, enabled } = await ctx.runQuery(
    internal.sources.queries.getRunState,
    { sourceKey: data.source },
  );
  if (kind !== "scraper") return errorResponse(403, "not_a_scraper");
  if (data.phase === "start") return jsonResponse(200, { enabled });

  await ctx.runMutation(internal.sources.mutations.reportRun, {
    sourceKey: data.source,
    foundCount: data.foundCount,
    error: data.error,
  });
  return jsonResponse(200, { ok: true });
});
