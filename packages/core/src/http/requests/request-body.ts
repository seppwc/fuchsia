import type { Readable } from "node:stream";
import type { HttpRequest } from "../http-message";

export class PayloadTooLargeError extends Error {
  constructor(maxBodyBytes: number) {
    super(`Request body exceeded maximum size of ${maxBodyBytes} bytes.`);
    this.name = "PayloadTooLargeError";
  }
}

export async function readRequestBody(
  body: HttpRequest["body"],
  maxBodyBytes: number,
): Promise<string> {
  if (!(body instanceof Uint8Array)) {
    return readStream(body, maxBodyBytes);
  }
  if (body.byteLength > maxBodyBytes) {
    throw new PayloadTooLargeError(maxBodyBytes);
  }
  return Buffer.from(body).toString("utf8");
}

function readStream(stream: Readable, maxBodyBytes: number): Promise<string> {
  return new Promise((resolveBody, rejectBody) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    stream.on("data", (chunk: Buffer | string) => {
      if (totalBytes > maxBodyBytes) {
        return;
      }
      const buffer = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
      totalBytes += buffer.length;
      if (totalBytes > maxBodyBytes) {
        chunks.length = 0;
        rejectBody(new PayloadTooLargeError(maxBodyBytes));
        return;
      }
      chunks.push(buffer);
    });
    stream.on("end", () => resolveBody(Buffer.concat(chunks).toString("utf8")));
    stream.on("error", rejectBody);
  });
}
