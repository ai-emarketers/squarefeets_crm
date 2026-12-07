# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

A small Indian real-estate brokerage: a broker-owner with a few agents and field staff, on mixed devices.

- **Owner / Admin / Manager** mostly work at a laptop: they set up inventory and masters, review the pipeline, approve exports, manage the team and permissions, and track brokerage and invoices.
- **Agents and field staff** mostly work on a phone, between site visits and calls: they capture leads, check requirements and matches, schedule visits, log outcomes and follow-ups, and send properties to clients.

Roles in the product: Owner, Admin, Manager, Agent, Field staff (role × module permissions: none / read / write, plus action permissions).

## Product Purpose

A CRM that runs a brokerage's whole sales loop in one place: projects and property inventory, leads and prospects, client requirements, matching, visits and calendar, follow-ups, deals, brokerage and invoices, a document vault, import/export, and team permissions. Success means agents keep records current from the field and the owner can trust the pipeline and the money.

## Positioning

**Requirement matching is the heart of the product.** A client's requirement is matched against the brokerage's own inventory, and the agent sends the matched properties to the client in one step: a single PDF (price, size, amenities, photo, why each fits) plus each property's shareable documents, over WhatsApp or email. Every other module feeds or follows from that loop. Future work must never make matching harder to reach or slower to act on.

## Operating Context

- Indian market: prices in ₹ with lakh/crore, RERA details on projects, leads from 99acres, Magicbricks and Housing.com, plus a WordPress lead form plugin (`wordpress/sf-crm-leads`, `wordpress/sf-crm-sync`) and AI capture (text, call, screenshot into a lead).
- WhatsApp is the main channel to clients (`wa.me` links to PDFs and documents); email is the second channel.
- Phone use is one-handed and on the move; laptop use is desk review and administration.
- Document-request links let outside parties upload deal documents.

## Capabilities and Constraints

- Stack: Next.js 14 (App Router) web app, NestJS 10 + Prisma 5 API, PostgreSQL 16, deployed on Railway.
- The UI is currently the approved prototype's engine (`apps/web/src/engine/crm-engine.ts`, rendering HTML strings), being migrated one screen at a time into React under `apps/web/src/features/`. `docs/prototype/squarefeets-prototype.html` is the behavioural reference; no screen may be lost in migration.
- One organisation per deployment (no multi-tenancy).
- Business rules (deal stages, brokerage maths, import analysis) run in the browser engine; the API stores results and enforces permissions.
- Screens and routes are listed in `docs/SCREENS.md`.

## Brand Commitments

- This is a **client project**: built for a client brokerage under the SquareFeets Realty name. It is not sold to other brokers; no marketing site or multi-tenant SaaS is planned.
- Shared PDFs print ₹ correctly (embedded DejaVu Sans subset).

## Evidence on Hand

- Demo data from the prototype: `apps/api/prisma/seed-data.json`.
- No testimonials, metrics, or customer stories exist; do not invent any.

## Product Principles

1. **Matching first.** The requirement → match → send-to-client loop is the product's reason to exist; keep it short and reachable from wherever an agent is.
2. **Two working modes, one product.** Field work on a phone and desk administration on a laptop are both primary; neither is a degraded version of the other.
3. **The owner stays in control of client data.** Masked phone numbers by role, export approval, shareable-only documents and the audit log are features, not friction to design away.
4. **Nothing is lost in migration.** Every prototype screen and behaviour survives the move to React.

## Accessibility & Inclusion

- Touch-sized controls for one-handed phone use.
- English UI; the prototype references Hindi and Gujarati as client languages. No full localisation is decided yet (open decision).
