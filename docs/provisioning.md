# Provisioning

An authorized review records a decision and outbox event in one transaction. The worker claims the workflow, checks Shopify plan and terms, checks duplicate company and customer matches, then creates the company and location. It assigns the selected role and catalog or market membership and reads the resources back before marking the application active.

Plus uses direct company location catalog context. Other plans require an existing active market with a single active catalog and explicit shared impact confirmation. Capacity counts active catalog and active market pairs. Incomplete market pagination fails closed.

A timeout after a mutation is uncertain. The worker records the uncertainty boundary before company creation and never automatically repeats a potentially successful create. Review the workflow in Operations. Preflight can be retried. After remote changes, repair resources in Shopify and request verification. Reconciliation requires a unique external ID and matching role, terms and catalog.

Existing customers without company profiles can be linked after explicit review. Additional locations use approved settings. Company synchronization checks live settings and records changes for review. Commercial changes require a proposal and separate approval before the worker applies and verifies them. Review detected drift and acknowledge the current snapshot in the company workspace.

Live plan restrictions and mutation behavior require development-store verification. The optional payment function is independent of provisioning. See [payment rules](payment-rules.md).
