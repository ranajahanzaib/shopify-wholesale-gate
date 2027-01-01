# WholesaleGate

WholesaleGate is a Shopify B2B onboarding workspace for reviewing trade applications, managing evidence and approving purchasing settings. Shopify remains the source of truth for companies, catalogs and checkout.

![WholesaleGate overview showing the application pipeline and review metrics](docs/screenshots/overview.png)

## What it does

- Collects trade applications through a storefront block and authenticated app proxy.
- Helps merchants review business details, certificates and purchasing requirements.
- Provisions Shopify companies, locations, contact roles and catalog access after approval.
- Tracks provisioning, commercial changes, expiring certificates and reapproval.
- Runs background notifications and synchronization through a PostgreSQL-backed worker.

## Workspace gallery

The screenshots show the running local demo with fictional businesses and simulated Shopify provisioning.

| Application queue                                                                                                           | Application review                                                                                                      |
| --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| <img src="docs/screenshots/application-queue.png" width="420" alt="Application queue with statuses and evidence summaries"> | <img src="docs/screenshots/application-review.png" width="420" alt="Application profile and purchasing decision panel"> |
| [View queue](docs/screenshots/application-queue.png)                                                                        | [View review](docs/screenshots/application-review.png)                                                                  |

| Company settings                                                                                                         | Certificate reapproval                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| <img src="docs/screenshots/company-settings.png" width="420" alt="Company purchasing settings and change proposal form"> | <img src="docs/screenshots/certificate-reapproval.png" width="420" alt="Open certificate reapproval requests"> |
| [View company settings](docs/screenshots/company-settings.png)                                                           | [View reapproval](docs/screenshots/certificate-reapproval.png)                                                 |

## Local demo

The demo requires Node.js, pnpm and PostgreSQL. The container configuration uses Node 26.15.1 and PostgreSQL 19. Install pnpm 10.6.3 before starting.

```sh
cp .env.example .env
pnpm install --frozen-lockfile
pnpm demo:configure
docker compose --env-file .env.compose up -d postgres storage mail
pnpm exec prisma migrate deploy
pnpm seed
pnpm dev
```

Open http://localhost:3000. Choose **Open trade form**, submit an application and verify it through **Demo mailbox**. Review the application in **Applications**. Run the worker in another terminal to process approvals.

```sh
pnpm worker
```

Alternatively, start the app and worker with `docker compose --env-file .env.compose up --build`. The configuration command generates local storage credentials in the ignored `.env.compose` file. The standalone demo uses a local private file directory. Mailpit is available at http://localhost:8025 when running Compose.

## Architecture

React Router serves the embedded Shopify workspace and public application. Prisma stores tenant-scoped records in PostgreSQL. A pg-boss worker processes the transactional outbox and provisioning workflows. Evidence is stored privately in S3-compatible storage and scanned with ClamAV in production.

See [architecture](docs/architecture.md) and [provisioning](docs/provisioning.md) for details.

## Verification

```sh
pnpm security:scan
pnpm graphql:validate
pnpm graphql:codegen
pnpm exec prisma validate
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm test:integration
pnpm exec playwright install chromium
pnpm test:e2e
pnpm build
```

Integration tests require a migrated test database. Browser tests require demo mode and seeded data. Use a separate test database.

## Deployment

Production requires Shopify app credentials and approved scopes, private object storage, a malware scanner, SMTP and an HTTPS application URL. Verify installation and provisioning on an eligible development store before deployment.

- [Shopify setup](docs/shopify-setup.md)
- [Deployment](docs/deployment.md)
- [Merchant guide](docs/merchant-guide.md)
- [Security](docs/security.md) and [data retention](docs/data-retention.md)
- [Optional payment rules](docs/payment-rules.md)
- [Stack and API versions](docs/version-audit.md)

## Contributing

See [Contributing](CONTRIBUTING.md), the [Code of Conduct](CODE_OF_CONDUCT.md) and the [security policy](.github/SECURITY.md).

## License & Custom Work

[![Hire me](https://img.shields.io/badge/Open%20to%20work-work%40withrana.com-brightgreen)](mailto:work@withrana.com) [![LinkedIn](https://img.shields.io/badge/LinkedIn-workwithrana-0A66C2?style=flat&logo=linkedin&logoColor=white)](https://www.linkedin.com/in/workwithrana)
[![Upwork](https://img.shields.io/badge/Upwork-Hire%20Me-14A800?style=flat&logo=upwork&logoColor=white)](https://www.upwork.com/freelancers/~01bbcf6edb91a8df5f)
[![Contra](https://img.shields.io/badge/Contra-Hire%20Me-000000?style=flat)](https://contra.com/ranajahanzaib/)

**License:** MIT, see [LICENSE](LICENSE). Free for personal, academic, and commercial use.

**Author:** Rana Jahanzaib

**Need this built for your stack?** Email me what you’re working on: work@withrana.com
