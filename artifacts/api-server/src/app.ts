import path from "path";
import fs from "fs";
import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { sessionMiddleware } from "./middlewares/auth";

const app: Express = express();
// Behind Replit's / Azure's proxy: trust it for https and the client address (secure session cookie).
app.set("trust proxy", 1);

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(cors());
// Attachment and picture uploads arrive as the raw file and are streamed to Azure Blob Storage,
// so the JSON and form parsers must leave those requests alone.
const isAttachmentUpload = (req: express.Request) =>
  req.method === "PUT" && /^\/api\/(proposals\/\d+\/attachments|part-images)\/upload\//.test(req.path);
const jsonParser = express.json({ limit: "35mb" });
const formParser = express.urlencoded({ extended: true });
app.use((req, res, next) => (isAttachmentUpload(req) ? next() : jsonParser(req, res, next)));
app.use((req, res, next) => (isAttachmentUpload(req) ? next() : formParser(req, res, next)));

// Microsoft sign-in sessions (see lib/auth.ts and middlewares/auth.ts).
app.use("/api", sessionMiddleware());
app.use("/api", router);

// Any /api/* path not matched by the router above must 404 as JSON, not fall
// through to the SPA-fallback below (which would otherwise wrongly return a
// 200 with index.html for an unknown API route).
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Not found" });
});

// Every /api error answers as JSON with a message the screens can show (never Express's HTML error page,
// which the browser can only report as "Could not …"), and is logged with the request it came from.
app.use("/api", ((err, req, res, next) => {
  const e = err as { status?: number; statusCode?: number; message?: string; type?: string };
  const status = [e.status, e.statusCode].find((s) => typeof s === "number" && s >= 400 && s < 600) ?? 500;
  logger.error({ err, method: req.method, path: req.path, status }, "API request failed");
  if (res.headersSent) { next(err); return; }
  const message = e.message?.trim() || "Unknown error";
  res.status(status).json({
    error: status >= 500 ? `The server could not complete this request: ${message}` : message,
    code: status >= 500 ? "SERVER_ERROR" : e.type ?? "BAD_REQUEST",
  });
}) as express.ErrorRequestHandler);

// Single-container Azure deployment: serve the built SPA for everything else.
// STATIC_DIR is only set in the production container image (see Dockerfile);
// in local/dev the Vite dev server handles the frontend instead.
const staticDir = process.env.STATIC_DIR;
if (staticDir) {
  const indexHtml = path.join(staticDir, "index.html");
  if (!fs.existsSync(indexHtml)) {
    throw new Error(`STATIC_DIR is set but ${indexHtml} does not exist`);
  }
  app.use(express.static(staticDir));
  // Express 5 / path-to-regexp v8 requires a named wildcard parameter.
  app.get("/*splat", (_req, res) => {
    res.sendFile(indexHtml);
  });
}

export default app;
