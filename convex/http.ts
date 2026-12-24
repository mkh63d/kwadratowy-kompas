import { httpRouter } from "convex/server";
import { auth } from "./auth";
import { ingestHandler } from "./ingest/httpHandler";

const http = httpRouter();

auth.addHttpRoutes(http);

http.route({ path: "/ingest", method: "POST", handler: ingestHandler });

export default http;
