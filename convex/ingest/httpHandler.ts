import { ConvexError } from "convex/values";
import { internal } from "../_generated/api";
import { httpAction, type ActionCtx } from "../_generated/server";
import {
  hashIngestToken,
  parseIngestToken,
  timingSafeEqualHex,
} from "../lib/ingestToken";
import { IngestRequest } from "./contract";

const MAX_BODY_BYTES = 65_536;
const BEARER = "Bearer ";

function errorResponse(status: number, error: string): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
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

async function stubAfterAuthAndSize(
  ctx: Pick<ActionCtx, "runQuery">,
  request: Request,
): Promise<Response> {
  if ((await authenticate(ctx, request)) === null) {
    return errorResponse(401, "unauthorized");
  }
  if ((await readBodyWithinLimit(request)) === null) {
    return errorResponse(413, "too_large");
  }
  return errorResponse(501, "not_implemented");
}

function invalidPayload(issues: unknown[]): Response {
  return new Response(JSON.stringify({ error: "invalid_payload", issues }), {
    status: 400,
    headers: { "Content-Type": "application/json" },
  });
}

function parseJson(body: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
  } catch {
    return undefined;
  }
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
  const sourceKey = await authenticate(ctx, request);
  if (sourceKey === null) return errorResponse(401, "unauthorized");
  const body = await readBodyWithinLimit(request);
  if (body === null) return errorResponse(413, "too_large");

  const json = parseJson(body);
  if (json === undefined) return invalidPayload([]);
  const parsed = IngestRequest.safeParse(json);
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

  let results;
  try {
    results = await ctx.runMutation(internal.ingest.mutations.ingestBatch, {
      sourceKey,
      items: parsed.data.items,
    });
  } catch (error) {
    if (!isSwitchOff(error)) throw error;
    return new Response(
      JSON.stringify({ status: "ignored", reason: "switch_off" }),
      { status: 202, headers: { "Content-Type": "application/json" } },
    );
  }
  return new Response(JSON.stringify({ results }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
});

// Stub: same checks and order as ingestHandler; the run reports come later.
export const ingestRunHandler = withInternalError((ctx, request) =>
  stubAfterAuthAndSize(ctx, request),
);
