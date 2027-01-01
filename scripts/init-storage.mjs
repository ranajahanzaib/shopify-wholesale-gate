import {
  CreateBucketCommand,
  HeadBucketCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import "dotenv/config";
if (
  process.env.NODE_ENV === "production" ||
  process.env.WHOLESALE_DEMO !== "true"
)
  throw new Error("Local storage initialization requires demo mode");
const client = new S3Client({
  region: process.env.S3_REGION || "us-east-1",
  endpoint: process.env.S3_ENDPOINT,
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY,
    secretAccessKey: process.env.S3_SECRET_KEY,
  },
});
const Bucket = process.env.S3_BUCKET;
if (!Bucket || !process.env.S3_ENDPOINT)
  throw new Error("Local storage configuration missing");
for (let i = 0; i < 30; i++) {
  try {
    try {
      await client.send(new HeadBucketCommand({ Bucket }));
    } catch {
      await client.send(new CreateBucketCommand({ Bucket }));
    }
    client.destroy();
    process.exit(0);
  } catch (e) {
    if (i === 29) throw e;
    await new Promise((r) => setTimeout(r, 1000));
  }
}
