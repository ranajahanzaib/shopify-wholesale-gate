CREATE TABLE "ApprovalPreset" (
  "id" TEXT PRIMARY KEY,
  "shopId" TEXT NOT NULL REFERENCES "Shop"("id"),
  "name" TEXT NOT NULL,
  "settings" JSONB NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "ApprovalPreset_shopId_enabled_idx" ON "ApprovalPreset"("shopId", "enabled");
