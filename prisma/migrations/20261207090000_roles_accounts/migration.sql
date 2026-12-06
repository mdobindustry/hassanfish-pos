-- CreateEnum
CREATE TYPE "TicketStatus" AS ENUM ('OPEN', 'BILLED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "TicketKind" AS ENUM ('IN_STORE', 'DELIVERY');

-- CreateEnum
CREATE TYPE "AccountKind" AS ENUM ('HOTEL', 'RESTAURANT', 'SHOP', 'OTHER');

-- CreateEnum
CREATE TYPE "AccountOrderStatus" AS ENUM ('PENDING', 'FULFILLED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'ORDER_TAKER';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "StockMovementType" ADD VALUE 'ACCOUNT_ORDER';
ALTER TYPE "StockMovementType" ADD VALUE 'ACCOUNT_ORDER_CANCEL';
ALTER TYPE "StockMovementType" ADD VALUE 'ACCOUNT_ORDER_EDIT';

-- AlterTable
ALTER TABLE "StockMovement" ADD COLUMN     "accountOrderId" TEXT,
ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "grantedPermissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "revokedPermissions" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "OrderTicket" (
    "id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "kind" "TicketKind" NOT NULL DEFAULT 'IN_STORE',
    "status" "TicketStatus" NOT NULL DEFAULT 'OPEN',
    "customerName" TEXT,
    "customerPhone" TEXT,
    "address" TEXT,
    "note" TEXT,
    "lines" JSONB NOT NULL,
    "itemCount" INTEGER NOT NULL,
    "estimatedTotal" DECIMAL(12,2) NOT NULL,
    "saleId" TEXT,
    "deliveryOrderId" TEXT,
    "billedById" TEXT,
    "billedAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrderTicket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BusinessAccount" (
    "id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "AccountKind" NOT NULL DEFAULT 'RESTAURANT',
    "contactName" TEXT,
    "phone" TEXT,
    "whatsapp" TEXT,
    "address" TEXT,
    "location" TEXT,
    "mapsUrl" TEXT,
    "openedOn" DATE NOT NULL,
    "openingBalance" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "branchId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BusinessAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountOrder" (
    "id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "orderDate" DATE NOT NULL,
    "status" "AccountOrderStatus" NOT NULL DEFAULT 'FULFILLED',
    "subtotal" DECIMAL(12,2) NOT NULL,
    "extraCharges" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "extraNote" TEXT,
    "total" DECIMAL(12,2) NOT NULL,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "fulfilledAt" TIMESTAMP(3),
    "fulfilledById" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelReason" TEXT,
    "editCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccountOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountOrderItem" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "variantId" TEXT,
    "productName" TEXT NOT NULL,
    "categoryName" TEXT,
    "unit" "Unit" NOT NULL,
    "unitLabel" TEXT,
    "quantity" DECIMAL(12,3) NOT NULL,
    "unitPrice" DECIMAL(12,2) NOT NULL,
    "lineTotal" DECIMAL(12,2) NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "AccountOrderItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountPayment" (
    "id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "orderId" TEXT,
    "amount" DECIMAL(12,2) NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "paidOn" DATE NOT NULL,
    "reference" TEXT,
    "notes" TEXT,
    "receivedById" TEXT NOT NULL,
    "voidedAt" TIMESTAMP(3),
    "voidedById" TEXT,
    "voidReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccountPayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OrderTicket_number_key" ON "OrderTicket"("number");

-- CreateIndex
CREATE UNIQUE INDEX "OrderTicket_idempotencyKey_key" ON "OrderTicket"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "OrderTicket_saleId_key" ON "OrderTicket"("saleId");

-- CreateIndex
CREATE UNIQUE INDEX "OrderTicket_deliveryOrderId_key" ON "OrderTicket"("deliveryOrderId");

-- CreateIndex
CREATE INDEX "OrderTicket_branchId_status_createdAt_idx" ON "OrderTicket"("branchId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "OrderTicket_createdById_createdAt_idx" ON "OrderTicket"("createdById", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "BusinessAccount_number_key" ON "BusinessAccount"("number");

-- CreateIndex
CREATE INDEX "BusinessAccount_name_idx" ON "BusinessAccount"("name");

-- CreateIndex
CREATE INDEX "BusinessAccount_isActive_idx" ON "BusinessAccount"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "AccountOrder_number_key" ON "AccountOrder"("number");

-- CreateIndex
CREATE UNIQUE INDEX "AccountOrder_idempotencyKey_key" ON "AccountOrder"("idempotencyKey");

-- CreateIndex
CREATE INDEX "AccountOrder_accountId_orderDate_idx" ON "AccountOrder"("accountId", "orderDate");

-- CreateIndex
CREATE INDEX "AccountOrder_orderDate_idx" ON "AccountOrder"("orderDate");

-- CreateIndex
CREATE INDEX "AccountOrder_branchId_orderDate_idx" ON "AccountOrder"("branchId", "orderDate");

-- CreateIndex
CREATE INDEX "AccountOrderItem_orderId_idx" ON "AccountOrderItem"("orderId");

-- CreateIndex
CREATE INDEX "AccountOrderItem_productId_idx" ON "AccountOrderItem"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "AccountPayment_number_key" ON "AccountPayment"("number");

-- CreateIndex
CREATE UNIQUE INDEX "AccountPayment_idempotencyKey_key" ON "AccountPayment"("idempotencyKey");

-- CreateIndex
CREATE INDEX "AccountPayment_accountId_paidOn_idx" ON "AccountPayment"("accountId", "paidOn");

-- CreateIndex
CREATE INDEX "AccountPayment_paidOn_idx" ON "AccountPayment"("paidOn");

-- CreateIndex
CREATE UNIQUE INDEX "StockMovement_type_accountOrderId_productId_variantKey_revi_key" ON "StockMovement"("type", "accountOrderId", "productId", "variantKey", "revision");

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_accountOrderId_fkey" FOREIGN KEY ("accountOrderId") REFERENCES "AccountOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderTicket" ADD CONSTRAINT "OrderTicket_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderTicket" ADD CONSTRAINT "OrderTicket_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessAccount" ADD CONSTRAINT "BusinessAccount_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountOrder" ADD CONSTRAINT "AccountOrder_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "BusinessAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountOrder" ADD CONSTRAINT "AccountOrder_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountOrder" ADD CONSTRAINT "AccountOrder_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountOrderItem" ADD CONSTRAINT "AccountOrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "AccountOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountOrderItem" ADD CONSTRAINT "AccountOrderItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountOrderItem" ADD CONSTRAINT "AccountOrderItem_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountPayment" ADD CONSTRAINT "AccountPayment_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "BusinessAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountPayment" ADD CONSTRAINT "AccountPayment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "AccountOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountPayment" ADD CONSTRAINT "AccountPayment_receivedById_fkey" FOREIGN KEY ("receivedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

