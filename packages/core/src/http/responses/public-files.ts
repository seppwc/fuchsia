import { readFile, realpath, stat } from "node:fs/promises";
import { extname, isAbsolute, relative, resolve } from "node:path";
import type { HttpResponse } from "../http-message";
import { jsonResponse } from "./responses";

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

function publicErrorResponse(
  status: number,
  error: "notFound" | "invalidInput" | "forbidden",
): HttpResponse {
  return jsonResponse(status, { ok: false, error });
}

export async function readPublicFile(
  rawSubpath: string,
  publicDir: string | undefined,
): Promise<HttpResponse> {
  if (!publicDir) {
    return publicErrorResponse(404, "notFound");
  }

  let decodedSubpath: string;
  try {
    decodedSubpath = decodeURIComponent(rawSubpath);
  } catch {
    return publicErrorResponse(400, "invalidInput");
  }

  if (
    decodedSubpath.length === 0 ||
    decodedSubpath.includes("\0") ||
    decodedSubpath.includes("\\")
  ) {
    return publicErrorResponse(403, "forbidden");
  }

  const normalizedSegments = decodedSubpath.split("/");
  if (normalizedSegments.some((segment) => segment === "..")) {
    return publicErrorResponse(403, "forbidden");
  }

  const publicRoot = resolve(publicDir);
  const candidatePath = resolve(publicRoot, decodedSubpath);
  const rel = relative(publicRoot, candidatePath);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
    return publicErrorResponse(403, "forbidden");
  }

  let realRoot: string;
  let realTarget: string;
  try {
    realRoot = await realpath(publicRoot);
    realTarget = await realpath(candidatePath);
  } catch {
    return publicErrorResponse(404, "notFound");
  }

  const realRel = relative(realRoot, realTarget);
  if (!realRel || realRel.startsWith("..") || isAbsolute(realRel)) {
    return publicErrorResponse(403, "forbidden");
  }

  try {
    const fileStat = await stat(realTarget);
    if (!fileStat.isFile()) {
      return publicErrorResponse(404, "notFound");
    }
    const content = await readFile(realTarget);
    const contentType =
      PUBLIC_CONTENT_TYPES[extname(realTarget).toLowerCase()] ?? "application/octet-stream";
    return {
      status: 200,
      headers: {
        "content-type": contentType,
        "content-length": String(content.byteLength),
      },
      body: content,
    };
  } catch {
    return publicErrorResponse(404, "notFound");
  }
}
