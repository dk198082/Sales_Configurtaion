---
name: Consistent field control types
description: Keep editable proposal/order fields using the same input type (dropdown vs text) across every screen in the app.
---

Every editable commercial/order field must use the same control type (dropdown vs free-text) across all locations in the app — Order Details, Proposal Detail, Finalize & Accept, and any future screens.

**Why:** The user explicitly required that fields made into dropdowns in the Proposal Configurator (e.g., Ship Method, Payment Terms, Delivery Terms, Prepared By) must remain dropdowns everywhere else they are edited, rather than reverting to free-text inputs on secondary screens or dialogs.

**How to apply:** Before rendering or changing any editable field on a new or existing form/dialog, check how that field is rendered in Order Details and Proposal Detail, reuse the same shared option constants (or Prospect term options when applicable), and preserve any existing CRM value that is not in the preset list by prepending it as a selectable option.
