# Deployment

Build with `docker build --build-arg SHOPIFY_APP_URL=https://your-app.example -t wholesale-gate .`. Provide separate web and worker processes using the same image. The worker command is `pnpm worker`. Supply DATABASE_URL with verified TLS, Shopify credentials, public HTTPS URL, scopes, SMTP_URL, MAIL_FROM and private S3 credentials. Set NODE_ENV=production and WHOLESALE_DEMO=false.

Run `pnpm exec prisma migrate deploy` as a release job before starting the new version. Use a managed PostgreSQL service with backups and point-in-time recovery. Back up the private bucket separately. Restore into an isolated environment and check application/document references before switching traffic.

Configure TLS at the reverse proxy, forward the original host and protocol, and route to port 3000. Health endpoint: /health. Restrict infrastructure access and avoid logging query strings containing verification tokens.

Create a Shopify app version and deploy extensions with the linked Shopify CLI configuration only after release approval. Roll back application traffic to a compatible image; assess migration compatibility before any database rollback. Never automatically delete Shopify resources to undo provisioning.

The app URL host is included in the build-time action origin allowlist. Rebuild when the public host changes.

Production evidence uploads require a private ClamAV daemon configured through CLAMAV_HOST and CLAMAV_PORT. Keep its signatures updated and verify a clean and rejected test file before opening submissions. Configure both TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY if using the optional challenge. Monitor the worker heartbeat, outbox failures and storage deletion errors. Payment customization remains disabled until separately authorized and configured as described in [payment rules](payment-rules.md).

The initial reapproval migration tolerates absent legacy session tables on a fresh database. Databases that previously applied the earlier migration may have a different recorded checksum. Check migration history and validate the upgrade in an isolated copy before deploying to an existing installation.
