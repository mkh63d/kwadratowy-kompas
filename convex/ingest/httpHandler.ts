import { internal } from "../_generated/api";
import { httpAction, type ActionCtx } from "../_generated/server";
import {
  hashIngestToken,
  parseIngestToken,
  timingSafeEqualHex,
} from "../lib/ingestToken";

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

// Counts while reading: Content-Length may be absent or false.
async function exceedsByteLimit(request: Request): Promise<boolean> {
  if (request.body === null) return false;
  const reader = (request.body as ReadableStream<Uint8Array>).getReader();
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return false;
    received += value.byteLength;
    if (received > MAX_BODY_BYTES) {
      await reader.cancel();
      return true;
    }
  }
}

async function stubAfterAuthAndSize(
  ctx: Pick<ActionCtx, "runQuery">,
  request: Request,
): Promise<Response> {
  if ((await authenticate(ctx, request)) === null) {
    return errorResponse(401, "unauthorized");
  }
  if (await exceedsByteLimit(request)) return errorResponse(413, "too_large");
  return errorResponse(501, "not_implemented");
}

// Stub: stops after auth and the size check until the ingest slice.
export const ingestHandler = httpAction((ctx, request) =>
  stubAfterAuthAndSize(ctx, request),
);

// Stub: same checks and order as ingestHandler; the run reports come later.
export const ingestRunHandler = httpAction((ctx, request) =>
  stubAfterAuthAndSize(ctx, request),
);
