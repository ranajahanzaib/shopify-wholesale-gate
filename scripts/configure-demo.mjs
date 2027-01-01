import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";

const configuration = [
  "DEMO_S3_ACCESS_KEY=" + randomBytes(12).toString("hex"),
  "DEMO_S3_SECRET_KEY=" + randomBytes(32).toString("hex"),
  "",
].join("\n");

try {
  writeFileSync(".env.compose", configuration, { flag: "wx", mode: 0o600 });
  console.log("Created .env.compose for local demo storage.");
} catch (error) {
  if (error?.code !== "EEXIST") throw error;
  console.log(
    ".env.compose already exists. Existing configuration was preserved.",
  );
}
