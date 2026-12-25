import { httpRouter } from "convex/server";
import { auth } from "./auth";
import { ingestHandler, ingestRunHandler } from "./ingest/httpHandler";

const http = httpRouter();

auth.addHttpRoutes(http);

http.route({ path: "/ingest", method: "POST", handler: ingestHandler });
http.route({
  path: "/ingest/run",
  method: "POST",
  handler: ingestRunHandler,
});

export default http;
