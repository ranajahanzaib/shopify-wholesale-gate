import { buildSchema, parse, validate } from "graphql";
import { readFileSync } from "node:fs";
const schema = buildSchema(
  readFileSync("graphql/admin-2026-10.graphql", "utf8"),
);
const errors = validate(
  schema,
  parse(readFileSync("graphql/operations/admin.graphql", "utf8")),
);
if (errors.length) {
  console.error(errors.map((e) => e.message).join("\n"));
  process.exit(1);
}
console.log("Shopify 2026-10 operations valid");
