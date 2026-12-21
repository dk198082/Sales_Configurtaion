---
name: Working as roles (Sales and Admin)
description: Standing product rule for the two behind-the-scenes roles (Sales vs Admin) in the placeholder Working as selector before Entra ID sign-in is added.
---

There are two behind-the-scenes roles for UI design and feature gating: **Sales** and **Admin**.

**Why:** The user requested designing the UI for Admins vs. Sales without setting up real authentication yet; actual sign-in will be added later using Entra ID.

**How to apply:**
- Do not build real login/auth flows until Entra ID sign-in is requested.
- Use the `Working as` selector with **Bobby Tait (Sales)** (default for testing) and **Admin** as the two options, reading `role` / `isAdmin` from `useWorkingAs()` when differentiating Admin vs. Sales UI.
- Sales users see only their own Opportunities and Proposals, and have strictly view-only access to System Templates and Software Packages; Admin sees all records and can create, modify, and delete System Templates and Software Packages.
