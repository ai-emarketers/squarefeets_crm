-- Vendors: second phone number and where to pay them.
ALTER TABLE "Vendor"
  ADD COLUMN "phone2" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "payee" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "bankName" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "account" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "ifsc" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "upi" TEXT NOT NULL DEFAULT '';
