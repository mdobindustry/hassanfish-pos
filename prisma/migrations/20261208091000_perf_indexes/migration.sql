-- CreateIndex
CREATE INDEX "DeliveryOrder_createdAt_idx" ON "DeliveryOrder"("createdAt");

-- CreateIndex
CREATE INDEX "StockMovement_saleId_idx" ON "StockMovement"("saleId");

-- CreateIndex
CREATE INDEX "StockMovement_deliveryOrderId_idx" ON "StockMovement"("deliveryOrderId");

-- CreateIndex
CREATE INDEX "StockMovement_accountOrderId_idx" ON "StockMovement"("accountOrderId");

-- CreateIndex
CREATE INDEX "StockMovement_rawIssueId_idx" ON "StockMovement"("rawIssueId");

-- CreateIndex
CREATE INDEX "StockMovement_createdAt_idx" ON "StockMovement"("createdAt");

