
-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "StockMovementType" ADD VALUE 'SALE_EDIT';
ALTER TYPE "StockMovementType" ADD VALUE 'DELIVERY_EDIT';

-- AlterTable
ALTER TABLE "DeliveryOrder" ADD COLUMN     "editCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "editedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Sale" ADD COLUMN     "editCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "editedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "StockMovement" ADD COLUMN     "editId" TEXT;

-- CreateTable
CREATE TABLE "InvoiceEdit" (
    "id" TEXT NOT NULL,
    "saleId" TEXT,
    "deliveryOrderId" TEXT,
    "editNo" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "before" JSONB NOT NULL,
    "after" JSONB NOT NULL,
    "editedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvoiceEdit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InvoiceEdit_createdAt_idx" ON "InvoiceEdit"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "InvoiceEdit_saleId_editNo_key" ON "InvoiceEdit"("saleId", "editNo");

-- CreateIndex
CREATE UNIQUE INDEX "InvoiceEdit_deliveryOrderId_editNo_key" ON "InvoiceEdit"("deliveryOrderId", "editNo");

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_editId_fkey" FOREIGN KEY ("editId") REFERENCES "InvoiceEdit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceEdit" ADD CONSTRAINT "InvoiceEdit_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceEdit" ADD CONSTRAINT "InvoiceEdit_deliveryOrderId_fkey" FOREIGN KEY ("deliveryOrderId") REFERENCES "DeliveryOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceEdit" ADD CONSTRAINT "InvoiceEdit_editedById_fkey" FOREIGN KEY ("editedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

