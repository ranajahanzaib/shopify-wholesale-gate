import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { createConnection } from "node:net";
import { dirname, join } from "node:path";

const demo = () =>
  process.env.WHOLESALE_DEMO === "true" &&
  process.env.NODE_ENV !== "production";
const local = () => demo() && process.env.STORAGE_DRIVER !== "s3";
const keyPattern = /^(?:[a-f0-9-]{36}\/)?[a-f0-9-]{36}\.(?:pdf|jpg|png)$/;
function checkKey(key: string) {
  if (!keyPattern.test(key)) throw new Error("Invalid object key");
}
function s3(publicUrl = false) {
  const endpoint = publicUrl
    ? process.env.S3_PUBLIC_ENDPOINT || process.env.S3_ENDPOINT
    : process.env.S3_ENDPOINT;
  if (
    !process.env.S3_BUCKET ||
    !process.env.S3_ACCESS_KEY ||
    !process.env.S3_SECRET_KEY
  )
    throw new Error("Storage not configured");
  return new S3Client({
    region: process.env.S3_REGION || "auto",
    endpoint,
    forcePathStyle: !!endpoint,
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY,
      secretAccessKey: process.env.S3_SECRET_KEY,
    },
  });
}
export function identifyEvidence(bytes: Buffer) {
  if (bytes.length < 8 || bytes.length > 5 * 1024 * 1024)
    throw new Error("Evidence must be between 8 bytes and 5 MB");
  if (bytes.subarray(0, 5).toString() === "%PDF-")
    return { mimeType: "application/pdf", extension: "pdf" };
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])))
    return { mimeType: "image/jpeg", extension: "jpg" };
  if (
    bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return { mimeType: "image/png", extension: "png" };
  throw new Error("Only PDF, JPEG and PNG evidence is accepted");
}
export async function scanEvidence(bytes: Buffer) {
  if (demo()) return "Demo";
  const host = process.env.CLAMAV_HOST;
  if (!host) throw new Error("Document scanner is unavailable");
  const port = Number(process.env.CLAMAV_PORT || 3310);
  await new Promise<void>((resolve, reject) => {
    const socket = createConnection({ host, port });
    let response = "";
    const finish = (error?: Error) => {
      socket.destroy();
      if (error) reject(error);
      else resolve();
    };
    socket.setTimeout(30000, () =>
      finish(new Error("Document scan timed out")),
    );
    socket.on("error", () =>
      finish(new Error("Document scanner is unavailable")),
    );
    socket.on("connect", () => {
      socket.write("zINSTREAM\0");
      for (let offset = 0; offset < bytes.length; offset += 65536) {
        const chunk = bytes.subarray(offset, offset + 65536);
        const size = Buffer.alloc(4);
        size.writeUInt32BE(chunk.length);
        socket.write(size);
        socket.write(chunk);
      }
      socket.write(Buffer.alloc(4));
    });
    socket.on("data", (data) => {
      response += data.toString();
      if (response.includes("\0") || response.length > 1024)
        finish(
          response.trim().replace(/\0/g, "") === "stream: OK"
            ? undefined
            : new Error("Document failed malware scanning"),
        );
    });
    socket.on("end", () =>
      finish(new Error("Document scanner closed unexpectedly")),
    );
  });
  return "Clean";
}
export async function storeEvidence(file: File, shopId: string) {
  if (!/^[a-f0-9-]{36}$/.test(shopId) || file.size > 5 * 1024 * 1024)
    throw new Error("Invalid evidence upload");
  const bytes = Buffer.from(await file.arrayBuffer());
  const { mimeType, extension } = identifyEvidence(bytes);
  const scanStatus = await scanEvidence(bytes);
  const objectKey = shopId + "/" + randomUUID() + "." + extension;
  const checksum = createHash("sha256").update(bytes).digest("hex");
  if (local()) {
    const path = join(".local-vault", objectKey);
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    await writeFile(path, bytes, { mode: 0o600 });
  } else {
    await s3().send(
      new PutObjectCommand({
        Bucket: process.env.S3_BUCKET,
        Key: objectKey,
        Body: bytes,
        ContentType: mimeType,
        ContentDisposition: "attachment",
        Metadata: { sha256: checksum },
      }),
    );
  }
  return { objectKey, mimeType, sizeBytes: bytes.length, checksum, scanStatus };
}
export async function rescanEvidence(key: string) {
  checkKey(key);
  const bytes = local()
    ? await readFile(join(".local-vault", key))
    : Buffer.from(
        await (
          await s3().send(
            new GetObjectCommand({
              Bucket: process.env.S3_BUCKET,
              Key: key,
            }),
          )
        ).Body!.transformToByteArray(),
      );
  const { mimeType } = identifyEvidence(bytes);
  const scanStatus = await scanEvidence(bytes);
  return {
    mimeType,
    sizeBytes: bytes.length,
    checksum: createHash("sha256").update(bytes).digest("hex"),
    scanStatus,
  };
}
export function evidenceUsable(status: string, shopDomain: string) {
  return (
    status === "Clean" ||
    (demo() && shopDomain.endsWith(".invalid") && status === "Demo")
  );
}
export async function downloadEvidence(key: string, mimeType: string) {
  checkKey(key);
  const extension = (
    {
      "application/pdf": "pdf",
      "image/jpeg": "jpg",
      "image/png": "png",
    } as Record<string, string>
  )[mimeType];
  if (!extension) throw new Error("Invalid document type");
  if (local())
    return new Response(await readFile(join(".local-vault", key)), {
      headers: {
        "Content-Type": mimeType,
        "Content-Disposition": "attachment; filename=certificate." + extension,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  const url = await getSignedUrl(
    s3(true),
    new GetObjectCommand({
      Bucket: process.env.S3_BUCKET,
      Key: key,
      ResponseContentDisposition:
        "attachment; filename=certificate." + extension,
      ResponseContentType: mimeType,
    }),
    { expiresIn: 60 },
  );
  return Response.redirect(url, 302);
}
export async function removeEvidence(key: string) {
  checkKey(key);
  if (local())
    await unlink(join(".local-vault", key)).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      },
    );
  else
    await s3().send(
      new DeleteObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key }),
    );
}
export async function storageReady() {
  if (local()) return true;
  try {
    await s3().send(new HeadBucketCommand({ Bucket: process.env.S3_BUCKET }));
    return true;
  } catch {
    return false;
  }
}
