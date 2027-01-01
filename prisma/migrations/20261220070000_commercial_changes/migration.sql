CREATE TABLE "CompanySync" (
  "applicationId" TEXT PRIMARY KEY REFERENCES "Application"("id"),
  "snapshot" JSONB NOT NULL,
  "fingerprint" TEXT NOT NULL,
  "drift" BOOLEAN NOT NULL DEFAULT false,
  "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE "CommercialChange" (
  "id" TEXT PRIMARY KEY,
  "applicationId" TEXT NOT NULL REFERENCES "Application"("id"),
  "locationId" TEXT NOT NULL,
  "previous" JSONB NOT NULL,
  "proposed" JSONB NOT NULL,
  "fingerprint" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "requestedBy" TEXT NOT NULL,
  "approvedBy" TEXT,
  "authorizedScopes" TEXT,
  "state" TEXT NOT NULL DEFAULT 'Proposed',
  "error" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "CommercialChange_applicationId_createdAt_idx" ON "CommercialChange"("applicationId", "createdAt");
CREATE UNIQUE INDEX "CommercialChange_one_open" ON "CommercialChange"("applicationId")
  WHERE "state" IN ('Proposed','Approved','Applying','Repair required');
