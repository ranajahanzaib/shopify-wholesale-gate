# Stack and API versions

The application uses the versions recorded in `package.json` and `pnpm-lock.yaml`. Install with `pnpm install --frozen-lockfile` for reproducible dependencies.

| Component            | Version |
| -------------------- | ------- |
| Node container       | 26.15.1 |
| pnpm                 | 10.6.3  |
| PostgreSQL container | 19      |
| TypeScript           | 6.0.3   |
| React Router         | 7.18.8  |
| Shopify React Router | 4.0.7   |
| Shopify API SDK      | 15.1.5  |
| Shopify CLI          | 5.2.8   |
| Prisma               | 7.10.1  |
| pg-boss              | 12.43.0 |

TypeScript 6 is within the React Router development package's supported peer range. PostgreSQL session storage is provided by Shopify's PostgreSQL adapter. Prisma uses its PostgreSQL driver adapter.

Admin GraphQL operations target 2026-10 and are validated against the checked-in schema with `pnpm graphql:validate`. Regenerate application types with `pnpm graphql:codegen`. Schema validation does not establish store eligibility or access permissions.

The optional payment customization uses the 2026-07 Functions schema from Shopify's payment customization extension template. See [payment rules](payment-rules.md) for activation requirements.
