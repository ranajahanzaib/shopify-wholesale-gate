# Security

Administrative requests authenticate through Shopify and use local staff permissions. Queries resolve the tenant from the authenticated session. Proxy requests authenticate the Shopify signature before resolving the tenant. A signature does not identify the anonymous applicant.

Submission uses expiring single-use tokens, bounded request bodies, a honeypot and database-backed tenant rate limits. Configure both Turnstile environment variables to enable the optional challenge. The server verifies the challenge and expected action. Configure the widget hostname for the storefront and application origins.

Evidence is private and limited to 5 MB PDF, JPEG or PNG files. Signature checks precede ClamAV streaming scans. Production uploads fail closed when the scanner is unavailable or reports a problem. Legacy documents without a clean scan require a rescan before approval. Demo scans are simulated and cannot authorize production evidence.

Keep credentials in a secret manager. Use TLS, restrict bucket and scanner access, maintain current scanner definitions, rotate credentials and monitor failed jobs. Avoid recording token URLs in logs. Independent security review and live Shopify permission testing remain necessary before public distribution.
