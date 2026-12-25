import type { IncomingMessage } from "node:http";

export class PayloadTooLargeError extends Error {
  constructor(maxBodyBytes: number) {
    super(`Request body exceeded maximum size of ${maxBodyBytes} bytes.`);
    this.name = "PayloadTooLargeError";
  }
}

export function readRequestBody(
  req: IncomingMessage,
  maxBodyBytes: number,
): Promise<string> {
  return new Promise((resolveBody, rejectBody) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    req.on("data", (chunk: Buffer | string) => {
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
    req.on("end", () => resolveBody(Buffer.concat(chunks).toString("utf8")));
    req.on("error", rejectBody);
  });
}
