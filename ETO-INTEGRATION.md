# New ETO Request inside the Quote Configurator

## What the user does

1. Opportunity → **Create Proposal** → **Create a New ETO Request**.
2. The ETO Request app's form opens inside the Quote Configurator, filled from the proposal:

| Field | Value |
|---|---|
| Customer Name | Proposal customer (editable) |
| Quote Number | Proposal number (fixed) |
| RFQ Date | Today |
| Sales Person | User who created the proposal |
| Distributor | Yes if the account's customer group (for the opportunity's US/UK/IN/CN) is REP, else No (editable) |

3. They fill in the rest (same fields, choices and required fields as the ETO app) and click **Save & submit to ART**.
4. The proposal is saved as a Draft; the ETO Request app creates the request for the sales person and submits it to ART:
   the ETO number is assigned, the request is in ART Review, and ART gets the usual email.
5. The proposal page shows **ETO Requests** with the number, stage and an **Open** link.
   Attachments are added in the ETO app (Open → sign in → the user comes back to that request).

If the quote already has an ETO request, the form lists it and offers **Create another ETO request anyway**.

## How it works

```
Browser ─▶ Quote Configurator server ──(ETO_APP_API_KEY)──▶ ETO app /api/integrations/quote-configurator/*
                                                              checks key, finds sales user by email,
                                                              creates + submits to ART, emails ART
```

- The Quote Configurator never writes to the ETO tables; the ETO app does, with its own rules.
- The shared key is only on the two servers. Browsers never see it.
- The sales person is found in `crm.eto_users` by the email of the proposal's creator (Users in the
  Quote Configurator). They must be an ETO user with the Sales role, or the save is refused with that message.
- ETO requests for a proposal are read live from the ETO app by proposal number.

## Setup (once)

1. Make a long random key, e.g. in a Replit Shell: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`
2. ETO Request app → Secrets: `QUOTE_CONFIGURATOR_API_KEY` = the key.
3. Quote Configurator → Secrets: `ETO_APP_API_KEY` = the same key.
   Optional `ETO_APP_URL` (default `https://process-brief-generator.replit.app`).
4. Publish the ETO app first, then the Quote Configurator.
5. Every sales person needs the same email in the Quote Configurator's Users and in the ETO app with the Sales role.

## Errors the user can see

| Message | Fix |
|---|---|
| The ETO Request app connection is not set up | Add `ETO_APP_API_KEY` (Quote Configurator) / `QUOTE_CONFIGURATOR_API_KEY` (ETO app) |
| The ETO Request app refused the key | The two secrets are different |
| … is not an ETO Tracker user / does not have the Sales role | Add the user or the role in the ETO app's Admin |
| … has no email address in the Quote Configurator | Add the email under Users |
| The ETO Request app could not be reached | ETO app down, or wrong `ETO_APP_URL` |

Testing note: both apps use the same `d365crm` database, so a test request is a real ETO request and ART is
emailed. Use an obvious test customer name, and mark the request Abandoned in the ETO app afterwards.

## ETO Requests menu (read-only)

**ETO Requests** (between Opportunities and Product Database) shows the ETO Request app's grid as a Sales user
sees it there: same columns, column filters, sorting, column layout (saved per user in this browser),
personal reports ("Submitted by me" and the others) and archive visibility. The search box at the top also
searches the request descriptions (Custom Requests, materials, results required and the other request text).
There is no New Request button; new requests are made from a proposal.

Clicking a row opens the request read-only: Request Details, ART Review, ART Final Output (once ART has quoted),
comments, attachments (download) and the audit trail. Engineering and production outputs are hidden, as for
Sales in the ETO app. **Open in ETO app** is there for actions (comments, Won/Lost, uploads).

How: the browser calls `GET /api/eto/read/...?userId=<Working as>`; this server finds that user's email and
calls the ETO app's `/api/integrations/quote-configurator/read/...` with `ETO_APP_API_KEY`. The ETO app runs its
own list and detail code for the ETO user with that email, with the Sales view. Nothing can be changed this way.
Users need an email here that matches an ETO user with the Sales role.

## Home page: ETO Requests cards

The home page shows the ETO app's User Dashboard cards in the same format, for the Working-as user:
**Assigned to me** (open requests waiting on you, up to 8) and **Submitted by me** (up to 5), with counts,
"Open report" (opens ETO Requests with that report selected), "All ETO requests", and the red banner when
assigned requests are overdue for activity (same rule as the ETO app). Clicking a request opens its detail page.
Users without a matching ETO Sales user see one short note instead. Uses the same read calls as the ETO
Requests page; no ETO app change. Code: `components/eto/home-eto-dashboard.tsx`, `components/eto/personal-report-panel.tsx`.

