ALTER TABLE "Document"
  ADD COLUMN "mimeType" TEXT NOT NULL DEFAULT 'application/pdf',
  ADD COLUMN "sizeBytes" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "checksum" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "scanStatus" TEXT NOT NULL DEFAULT 'Quarantined',
  ADD COLUMN "category" TEXT NOT NULL DEFAULT 'Resale certificate',
  ADD COLUMN "jurisdiction" TEXT,
  ADD COLUMN "certificateNumber" TEXT,
  ADD COLUMN "issuedAt" TIMESTAMP(3),
  ADD COLUMN "reviewedBy" TEXT,
  ADD COLUMN "reviewedAt" TIMESTAMP(3);

UPDATE "Document" d SET "scanStatus" = 'Demo'
FROM "Application" a JOIN "Shop" s ON s.id = a."shopId"
WHERE d."applicationId" = a.id
  AND s.domain IN ('demo.invalid', 'plus.demo.invalid', 'unsupported.demo.invalid');
