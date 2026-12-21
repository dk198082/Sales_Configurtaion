# Apply: Microsoft sign-in, Admin Console access, Read Only, price columns by worker role

Unzip over the project root (files replace those with the same path). Then:

1. `pnpm install` (adds express-session and connect-pg-simple to the API server).
2. `pnpm run typecheck` must pass.
3. Add the secrets listed in SIGN-IN.md (Secrets and, before publishing, Deployments).
4. Add the redirect URI to the Entra App Registration (SIGN-IN.md).
5. Restart the API server and the web app.

## Files

Server (artifacts/api-server):
- new: `src/lib/auth.ts`, `src/routes/auth.ts`, `src/middlewares/auth.ts`, `tests/auth.test.ts`
- changed: `package.json`, `src/app.ts`, `src/routes/index.ts`, `src/routes/templates.ts`,
  `src/routes/software-packages.ts`, `src/routes/part-images.ts`, `src/routes/part-placements.ts`,
  `src/routes/parts.ts`, `src/lib/parts-export.ts`

Web (artifacts/quote-configurator):
- new: `src/lib/auth-session.ts`, `src/components/sign-in-gate.tsx`, `src/hooks/use-visible-regions.ts`
- changed: `src/App.tsx`, `src/lib/connection-monitor.ts`, `src/hooks/use-working-as.ts`,
  `src/components/working-as-select.tsx`, `src/pages/database.tsx`, `src/components/part-detail.tsx`,
  `src/components/price.tsx`, `src/components/part-images.tsx`, `src/components/part-placements.tsx`

Root: `pnpm-lock.yaml`, `SIGN-IN.md`, this file.

No database schema change other than the sessions table `app.user_sessions` (created at start-up).

## Check after applying

- `/api/healthz` answers 200; `/api/me` answers 401 before signing in.
- The app shows **Sign in with Microsoft**. After signing in, the sidebar shows "Signed in as" with Sign out.
- A Read Only user sees the yellow bar and cannot save.
- A USRM user's Product Database shows only United States and South America prices.
