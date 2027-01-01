# Shopify setup

1. Create an app in the Shopify Dev Dashboard and link it with `pnpm exec shopify app config link`.
2. Set SHOPIFY_API_KEY, SHOPIFY_API_SECRET, SHOPIFY_APP_URL, SCOPES and DATABASE_URL. Set WHOLESALE_DEMO=false.
3. Run `pnpm shopify:dev` against a development store. Configure an HTTPS app URL and matching OAuth redirects for deployment.
4. Request protected customer data access for contact names and email. Shopify approval and native B2B eligibility are prerequisites. Review each requested scope against the current Shopify requirements.
5. Configure the app proxy and add the Wholesale application block in the theme editor. Set the block path to the installed proxy path.
6. Verify compliance webhooks and installation, scope change and uninstall handling in a development store.

The configuration requests company writes, customer reads, product and market access for catalog and market operations, and app proxy access. Reduce scopes where the deployed feature set allows. Public distribution, protected customer data approval and Shopify App Review remain external requirements.
