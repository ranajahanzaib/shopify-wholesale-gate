CREATE TABLE "PrivacyRequest" (
  "id" TEXT PRIMARY KEY,
  "shopId" TEXT NOT NULL REFERENCES "Shop"("id"),
  "requestId" TEXT NOT NULL,
  "email" TEXT,
  "preparedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "PrivacyRequest_shopId_requestId_key" ON "PrivacyRequest"("shopId", "requestId");
