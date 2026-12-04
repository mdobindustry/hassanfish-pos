-- AlterEnum
ALTER TYPE "PaymentMethod" ADD VALUE 'EASYPAISA';
ALTER TYPE "PaymentMethod" ADD VALUE 'JAZZCASH';

-- AlterTable
ALTER TABLE "DeliveryOrder" ADD COLUMN     "cashOnDelivery" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "collectAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "deliveryFare" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- Existing orders: cash on delivery = the rider collected the bill total (no fare was recorded before).
UPDATE "DeliveryOrder" SET "cashOnDelivery" = true, "collectAmount" = "grandTotal" WHERE "paymentStatus" = 'COLLECT';
