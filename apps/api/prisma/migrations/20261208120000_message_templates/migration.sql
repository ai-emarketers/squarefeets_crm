-- Template master: WhatsApp / email message templates. Adds one table with four starter templates; nothing else changes.

CREATE TABLE "MessageTemplate" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'both',
    "category" TEXT NOT NULL DEFAULT 'General',
    "subject" TEXT NOT NULL DEFAULT '',
    "body" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT NOT NULL DEFAULT '',
    "updatedBy" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MessageTemplate_pkey" PRIMARY KEY ("id")
);

INSERT INTO "MessageTemplate" ("id", "name", "channel", "category", "subject", "body", "updatedAt") VALUES
('tpl_followup', 'General follow-up', 'both', 'Follow-up', 'Following up on your property search',
 E'Hi {{first_name}},\n\nJust checking in on your property search. Is there anything you would like me to find or clarify?\n\nRegards,\n{{my_name}}\n{{company}}', CURRENT_TIMESTAMP),
('tpl_property', 'Property details', 'both', 'Property details', 'Details of {{property}}',
 E'Hi {{first_name}},\n\nHere are the details of the property we discussed:\n\n{{property}}\nLocation: {{location}}\nPrice: {{price}}\n\nWould you like to arrange a visit?\n\nRegards,\n{{my_name}}\n{{company}}', CURRENT_TIMESTAMP),
('tpl_visit', 'Visit reminder', 'both', 'Site visit', 'Your site visit on {{visit_time}}',
 E'Hi {{first_name}},\n\nA reminder of your site visit on {{visit_time}}. Please let me know if you need to change the time.\n\nRegards,\n{{my_name}}\n{{company}}', CURRENT_TIMESTAMP),
('tpl_thanks', 'Thank you after visit', 'both', 'Site visit', 'Thank you for visiting',
 E'Hi {{first_name}},\n\nThank you for taking the time to visit. What did you think of the property? I am happy to answer any questions.\n\nRegards,\n{{my_name}}\n{{company}}', CURRENT_TIMESTAMP);
