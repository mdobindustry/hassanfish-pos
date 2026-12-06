-- CreateTable
CREATE TABLE "MenuSection" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameUr" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MenuSection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MenuItem" (
    "id" TEXT NOT NULL,
    "sectionId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "variantId" TEXT,
    "variantKey" TEXT NOT NULL DEFAULT '',
    "label" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "soldOutOn" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MenuItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MenuSection_name_key" ON "MenuSection"("name");

-- CreateIndex
CREATE INDEX "MenuItem_sectionId_sortOrder_idx" ON "MenuItem"("sectionId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "MenuItem_productId_variantKey_key" ON "MenuItem"("productId", "variantKey");

-- AddForeignKey
ALTER TABLE "MenuItem" ADD CONSTRAINT "MenuItem_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "MenuSection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MenuItem" ADD CONSTRAINT "MenuItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Starting sections of the Daily Menu (renamable / reorderable in Admin → Menu management).
INSERT INTO "MenuSection" ("id", "name", "nameUr", "sortOrder") VALUES
  ('menusec_fish', 'Fish', 'مچھلی', 10),
  ('menusec_chicken', 'Chicken', 'چکن', 20),
  ('menusec_beef', 'Beef', 'بیف', 30),
  ('menusec_mutton', 'Mutton', 'مٹن', 40),
  ('menusec_other', 'Other Products', 'دیگر اشیاء', 50)
ON CONFLICT ("name") DO NOTHING;
