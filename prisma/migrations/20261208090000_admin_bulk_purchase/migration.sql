-- CreateEnum
CREATE TYPE "BulkUnit" AS ENUM ('MANN', 'KG', 'GRAM', 'PCS', 'DOZEN');

-- CreateEnum
CREATE TYPE "RawMoveType" AS ENUM ('PURCHASE', 'PURCHASE_EDIT', 'PURCHASE_RETURN', 'PURCHASE_VOID', 'ISSUE', 'ISSUE_CANCEL', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "RawIssueDestination" AS ENUM ('PROCESSING', 'BRANCH');

-- AlterEnum
ALTER TYPE "StockMovementType" ADD VALUE 'RAW_ISSUE';

-- AlterTable
ALTER TABLE "BusinessAccount" ADD COLUMN     "archivedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "StockMovement" ADD COLUMN     "rawIssueId" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "email" TEXT,
ADD COLUMN     "phone" TEXT;

-- CreateTable
CREATE TABLE "RawItem" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" "BulkUnit" NOT NULL DEFAULT 'KG',
    "quantity" DECIMAL(16,3) NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RawItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BulkPurchase" (
    "id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "purchasedAt" TIMESTAMP(3) NOT NULL,
    "supplier" TEXT,
    "quantity" DECIMAL(14,3) NOT NULL,
    "unit" "BulkUnit" NOT NULL,
    "baseQuantity" DECIMAL(16,3) NOT NULL,
    "rate" DECIMAL(12,2) NOT NULL,
    "subtotal" DECIMAL(14,2) NOT NULL,
    "expenses" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "grandTotal" DECIMAL(14,2) NOT NULL,
    "returnedQty" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "returnedAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "notes" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,
    "editCount" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BulkPurchase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RawIssue" (
    "id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "unit" "BulkUnit" NOT NULL,
    "baseQuantity" DECIMAL(16,3) NOT NULL,
    "destination" "RawIssueDestination" NOT NULL,
    "branchId" TEXT,
    "productId" TEXT,
    "variantId" TEXT,
    "outputQuantity" DECIMAL(14,3),
    "notes" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RawIssue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RawMovement" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "type" "RawMoveType" NOT NULL,
    "quantity" DECIMAL(16,3) NOT NULL,
    "balanceAfter" DECIMAL(16,3) NOT NULL,
    "purchaseId" TEXT,
    "issueId" TEXT,
    "reason" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RawMovement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RawItem_name_key" ON "RawItem"("name");

-- CreateIndex
CREATE UNIQUE INDEX "BulkPurchase_number_key" ON "BulkPurchase"("number");

-- CreateIndex
CREATE UNIQUE INDEX "BulkPurchase_idempotencyKey_key" ON "BulkPurchase"("idempotencyKey");

-- CreateIndex
CREATE INDEX "BulkPurchase_purchasedAt_idx" ON "BulkPurchase"("purchasedAt");

-- CreateIndex
CREATE INDEX "BulkPurchase_itemId_purchasedAt_idx" ON "BulkPurchase"("itemId", "purchasedAt");

-- CreateIndex
CREATE INDEX "BulkPurchase_supplier_idx" ON "BulkPurchase"("supplier");

-- CreateIndex
CREATE UNIQUE INDEX "RawIssue_number_key" ON "RawIssue"("number");

-- CreateIndex
CREATE UNIQUE INDEX "RawIssue_idempotencyKey_key" ON "RawIssue"("idempotencyKey");

-- CreateIndex
CREATE INDEX "RawIssue_issuedAt_idx" ON "RawIssue"("issuedAt");

-- CreateIndex
CREATE INDEX "RawIssue_itemId_issuedAt_idx" ON "RawIssue"("itemId", "issuedAt");

-- CreateIndex
CREATE INDEX "RawMovement_itemId_createdAt_idx" ON "RawMovement"("itemId", "createdAt");

-- CreateIndex
CREATE INDEX "RawMovement_purchaseId_idx" ON "RawMovement"("purchaseId");

-- CreateIndex
CREATE INDEX "RawMovement_issueId_idx" ON "RawMovement"("issueId");

-- AddForeignKey
ALTER TABLE "BulkPurchase" ADD CONSTRAINT "BulkPurchase_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "RawItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BulkPurchase" ADD CONSTRAINT "BulkPurchase_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RawIssue" ADD CONSTRAINT "RawIssue_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "RawItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RawIssue" ADD CONSTRAINT "RawIssue_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RawIssue" ADD CONSTRAINT "RawIssue_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RawIssue" ADD CONSTRAINT "RawIssue_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RawMovement" ADD CONSTRAINT "RawMovement_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "RawItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RawMovement" ADD CONSTRAINT "RawMovement_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "BulkPurchase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RawMovement" ADD CONSTRAINT "RawMovement_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "RawIssue"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RawMovement" ADD CONSTRAINT "RawMovement_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

