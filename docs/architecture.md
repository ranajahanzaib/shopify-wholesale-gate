# Architecture

React Router serves the embedded merchant workspace, public application and authenticated app proxy. Shopify's SDK manages OAuth, online staff sessions and offline access tokens using PostgreSQL session storage. Local staff roles are enforced on the server; the authenticated store owner initializes the owner record.

Prisma persists tenant-scoped applications, documents, decisions, workflow checkpoints, audit records, tokens and outbox events. Public submission consumes a single-use token and commits the application and outbox together. The worker relays outbox entries to pg-boss and claims provisioning work with a conditional database update. Private documents use S3-compatible storage and short-lived downloads.

The demo adapter is enabled only outside production and uses distinct fictional tenants. Its provisioning result is simulated. It does not contact Shopify.

GraphQL operations live in graphql/operations and are validated against the October 2026 schema. Generated types live in app/generated. The schema was obtained by introspection from Shopify's versioned public schema proxy.
