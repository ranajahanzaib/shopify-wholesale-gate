import type { CodegenConfig } from "@graphql-codegen/cli";
const config: CodegenConfig = {
  schema: "graphql/admin-2026-10.graphql",
  documents: "graphql/operations/*.graphql",
  generates: {
    "app/generated/admin.ts": {
      plugins: ["typescript-operations"],
      config: { onlyOperationTypes: true, skipTypename: true },
    },
  },
};
export default config;
