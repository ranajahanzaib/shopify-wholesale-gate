import { createServer, type Server } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { scanEvidence } from "../../app/services/storage.server";

let server: Server | undefined;
afterEach(async () => {
  if (server)
    await new Promise<void>((resolve) => server!.close(() => resolve()));
  server = undefined;
  vi.unstubAllEnvs();
});

async function scanner(response: string) {
  server = createServer((socket) => {
    let received = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      received = Buffer.concat([received, Buffer.from(chunk)]);
      if (received.length < 14) return;
      const size = received.readUInt32BE(10);
      if (received.length >= 14 + size + 4) socket.end(response + "\0");
    });
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Invalid address");
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("CLAMAV_HOST", "127.0.0.1");
  vi.stubEnv("CLAMAV_PORT", String(address.port));
}

describe("evidence scanning", () => {
  it("accepts a clean streaming response", async () => {
    await scanner("stream: OK");
    await expect(scanEvidence(Buffer.from("sample"))).resolves.toBe("Clean");
  });
  it("rejects a detected file", async () => {
    await scanner("stream: Eicar-Test-Signature FOUND");
    await expect(scanEvidence(Buffer.from("sample"))).rejects.toThrow(
      "failed malware scanning",
    );
  });
  it("fails closed when no scanner is configured", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("CLAMAV_HOST", "");
    await expect(scanEvidence(Buffer.from("sample"))).rejects.toThrow(
      "scanner is unavailable",
    );
  });
});
