function notImplemented(): Response {
  return Response.json({ error: "not_implemented" }, { status: 501 });
}

export function GET(): Response {
  return notImplemented();
}

export function POST(): Response {
  return notImplemented();
}
