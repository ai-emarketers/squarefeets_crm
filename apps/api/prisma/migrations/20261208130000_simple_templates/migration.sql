-- Simpler follow-up templates: name, email subject, email body, WhatsApp text.
-- Removes the untouched starter templates; templates added or edited by the team keep their text.

DELETE FROM "MessageTemplate" WHERE "id" IN ('tpl_followup', 'tpl_property', 'tpl_visit', 'tpl_thanks') AND "updatedBy" = '';

ALTER TABLE "MessageTemplate" RENAME COLUMN "subject" TO "emailSubject";
ALTER TABLE "MessageTemplate" ADD COLUMN "emailBody" TEXT NOT NULL DEFAULT '', ADD COLUMN "whatsapp" TEXT NOT NULL DEFAULT '';
UPDATE "MessageTemplate" SET
  "emailBody" = CASE WHEN "channel" <> 'whatsapp' THEN "body" ELSE '' END,
  "whatsapp" = CASE WHEN "channel" <> 'email' THEN "body" ELSE '' END;
ALTER TABLE "MessageTemplate" DROP COLUMN "channel", DROP COLUMN "category", DROP COLUMN "active", DROP COLUMN "body";
