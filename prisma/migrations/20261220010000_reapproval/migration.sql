-- DropTable
DROP TABLE IF EXISTS "shopify_sessions";

-- DropTable
DROP TABLE IF EXISTS "shopify_sessions_migrations";

-- CreateTable
CREATE TABLE "ReapprovalRequest" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'Open',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "ReapprovalRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReapprovalRequest_documentId_key" ON "ReapprovalRequest"("documentId");

-- AddForeignKey
ALTER TABLE "ReapprovalRequest" ADD CONSTRAINT "ReapprovalRequest_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "Application"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

