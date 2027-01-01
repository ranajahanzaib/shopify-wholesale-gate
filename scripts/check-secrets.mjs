import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";

const patterns = [
  ["private key", /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/],
  ["Shopify token", /\bshp(?:at|ca|pa|ss|ua|cf)_[A-Za-z0-9]{16,}/],
  ["AWS access key", /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  ["GitHub token", /\b(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]{20,}/],
  ["Stripe key", /\b(?:sk_live_|sk_test_)[A-Za-z0-9]{16,}/],
  ["Slack token", /\bxox[baprs]-[A-Za-z0-9-]{16,}/],
  [
    "credential assignment",
    /(?:api[_-]?secret|secret[_-]?key|access[_-]?token|password)\s*[=:]\s*["'][A-Za-z0-9+/_=-]{24,}["']/i,
  ],
];

const files = execFileSync(
  "git",
  ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
  { encoding: "utf8", maxBuffer: 20 * 1024 * 1024 },
).split("\0");
let findings = 0;
for (const file of new Set(files)) {
  if (!file || !existsSync(file) || !statSync(file).isFile()) continue;
  if (
    (/(^|\/)\.env(?:\.|$)/.test(file) && !file.endsWith(".env.example")) ||
    /\.(?:pem|key|p12|pfx)$/i.test(file)
  ) {
    console.error(file + ": sensitive file must not be included");
    findings++;
    continue;
  }
  const content = readFileSync(file);
  if (content.includes(0)) continue;
  const lines = content.toString("utf8").split("\n");
  for (let index = 0; index < lines.length; index++) {
    for (const [name, pattern] of patterns) {
      if (pattern.test(lines[index])) {
        console.error(file + ":" + (index + 1) + ": possible " + name);
        findings++;
      }
    }
  }
}
if (findings) process.exitCode = 1;
else console.log("No recognized credential patterns found in release files.");
