-- Operations features: tasks, vendors & bills, rent agreements, property interest, ownership history, notifications, Google Tasks.
-- Adds new tables only; no existing data is changed except two new rows in the permission matrix.

CREATE TABLE "Task" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "details" TEXT NOT NULL DEFAULT '',
    "kind" TEXT NOT NULL DEFAULT 'General',
    "priority" TEXT NOT NULL DEFAULT 'Normal',
    "status" TEXT NOT NULL DEFAULT 'Open',
    "propertyId" TEXT NOT NULL DEFAULT '',
    "vendorId" TEXT NOT NULL DEFAULT '',
    "requestedFor" TEXT NOT NULL DEFAULT '',
    "requestedBy" TEXT NOT NULL,
    "assignee" TEXT NOT NULL DEFAULT '',
    "due" TEXT NOT NULL DEFAULT '',
    "remindDays" INTEGER NOT NULL DEFAULT 1,
    "estCost" DOUBLE PRECISION,
    "log" JSONB NOT NULL DEFAULT '[]',
    "completedAt" TIMESTAMP(3),
    "completedBy" TEXT NOT NULL DEFAULT '',
    "gTaskId" TEXT NOT NULL DEFAULT '',
    "gTaskUserId" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Task_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Task_assignee_status_idx" ON "Task"("assignee", "status");
CREATE INDEX "Task_propertyId_idx" ON "Task"("propertyId");

CREATE TABLE "Vendor" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'Vendor',
    "trade" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "gstin" TEXT NOT NULL DEFAULT '',
    "address" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Vendor_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "VendorBill" (
    "id" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL DEFAULT '',
    "propertyId" TEXT NOT NULL DEFAULT '',
    "number" TEXT NOT NULL DEFAULT '',
    "billDate" TEXT NOT NULL DEFAULT '',
    "dueDate" TEXT NOT NULL DEFAULT '',
    "amount" DOUBLE PRECISION NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdBy" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VendorBill_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "VendorBill_vendorId_idx" ON "VendorBill"("vendorId");

CREATE TABLE "VendorPayment" (
    "id" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "date" TEXT NOT NULL DEFAULT '',
    "amount" DOUBLE PRECISION NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'UPI',
    "reference" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "by" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VendorPayment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "VendorPayment_billId_idx" ON "VendorPayment"("billId");

CREATE TABLE "Agreement" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL DEFAULT '',
    "tenantName" TEXT NOT NULL,
    "tenantPhone" TEXT NOT NULL DEFAULT '',
    "ownerName" TEXT NOT NULL DEFAULT '',
    "ownerPhone" TEXT NOT NULL DEFAULT '',
    "startDate" TEXT NOT NULL DEFAULT '',
    "endDate" TEXT NOT NULL,
    "rent" DOUBLE PRECISION,
    "remindDays" INTEGER[] DEFAULT ARRAY[60, 30, 7]::INTEGER[],
    "status" TEXT NOT NULL DEFAULT 'Active',
    "notes" TEXT NOT NULL DEFAULT '',
    "createdBy" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Agreement_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PropertyInterest" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "prospectId" TEXT NOT NULL DEFAULT '',
    "name" TEXT NOT NULL,
    "stage" TEXT NOT NULL DEFAULT 'Offered',
    "note" TEXT NOT NULL DEFAULT '',
    "by" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PropertyInterest_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PropertyInterest_propertyId_idx" ON "PropertyInterest"("propertyId");

CREATE TABLE "OwnershipTransfer" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "dealId" TEXT NOT NULL,
    "fromName" TEXT NOT NULL DEFAULT '',
    "fromPhone" TEXT NOT NULL DEFAULT '',
    "toName" TEXT NOT NULL DEFAULT '',
    "toPhone" TEXT NOT NULL DEFAULT '',
    "toProspectId" TEXT NOT NULL DEFAULT '',
    "price" DOUBLE PRECISION,
    "soldOn" TEXT NOT NULL DEFAULT '',
    "by" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OwnershipTransfer_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OwnershipTransfer_dealId_key" ON "OwnershipTransfer"("dealId");
CREATE INDEX "OwnershipTransfer_propertyId_idx" ON "OwnershipTransfer"("propertyId");

CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "userName" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL DEFAULT '',
    "link" TEXT NOT NULL DEFAULT '',
    "readAt" TIMESTAMP(3),
    "dedupeKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Notification_dedupeKey_key" ON "Notification"("dedupeKey");
CREATE INDEX "Notification_userName_readAt_idx" ON "Notification"("userName", "readAt");

CREATE TABLE "GoogleLink" (
    "userId" TEXT NOT NULL,
    "refreshToken" TEXT NOT NULL,
    "listId" TEXT NOT NULL DEFAULT '',
    "lastSyncAt" TIMESTAMP(3),
    "lastError" TEXT NOT NULL DEFAULT '',
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GoogleLink_pkey" PRIMARY KEY ("userId")
);

-- Give existing installations the two new permission modules (columns: Admin, Manager, Agent, Field staff).
UPDATE "Organization"
SET "perms" = jsonb_set(
      jsonb_set("perms", '{mods}', ("perms"->'mods') || '[["tasks","Tasks & maintenance"],["vendors","Vendors & bills"]]'::jsonb),
      '{lv}', ("perms"->'lv') || '{"tasks":["write","write","write","write"],"vendors":["write","write","read","none"]}'::jsonb)
WHERE "perms" ? 'mods' AND "perms" ? 'lv' AND NOT (("perms"->'lv') ? 'tasks');
