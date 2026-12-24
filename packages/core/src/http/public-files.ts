import { readFile, realpath, stat } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { extname, isAbsolute, relative, resolve } from "node:path";

const PUBLIC_CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

function sendPublicError(res: ServerResponse, status: number, error: string): void {
  const payload = JSON.stringify({ ok: false, error });
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

export async function servePublicFile(
  res: ServerResponse,
  rawSubpath: string,
  publicDir: string | undefined,
): Promise<void> {
  if (!publicDir) {
    sendPublicError(res, 404, "notFound");
    return;
  }

  let decodedSubpath: string;
  try {
    decodedSubpath = decodeURIComponent(rawSubpath);
  } catch {
    sendPublicError(res, 400, "invalidInput");
    return;
  }

  if (
    decodedSubpath.length === 0 ||
    decodedSubpath.includes("\0") ||
    decodedSubpath.includes("\\")
  ) {
    sendPublicError(res, 403, "forbidden");
    return;
  }

  const normalizedSegments = decodedSubpath.split("/");
  if (normalizedSegments.some((segment) => segment === "..")) {
    sendPublicError(res, 403, "forbidden");
    return;
  }

  const publicRoot = resolve(publicDir);
  const candidatePath = resolve(publicRoot, decodedSubpath);
  const rel = relative(publicRoot, candidatePath);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
    sendPublicError(res, 403, "forbidden");
    return;
  }

  let realRoot: string;
  let realTarget: string;
  try {
    realRoot = await realpath(publicRoot);
    realTarget = await realpath(candidatePath);
  } catch {
    sendPublicError(res, 404, "notFound");
    return;
  }

  const realRel = relative(realRoot, realTarget);
  if (!realRel || realRel.startsWith("..") || isAbsolute(realRel)) {
    sendPublicError(res, 403, "forbidden");
    return;
  }

  try {
    const fileStat = await stat(realTarget);
    if (!fileStat.isFile()) {
      sendPublicError(res, 404, "notFound");
      return;
    }
    const content = await readFile(realTarget);
    const contentType =
      PUBLIC_CONTENT_TYPES[extname(realTarget).toLowerCase()] ?? "application/octet-stream";
    res.writeHead(200, {
      "content-type": contentType,
      "content-length": content.byteLength,
    });
    res.end(content);
  } catch {
    sendPublicError(res, 404, "notFound");
  }
}
