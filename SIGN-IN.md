# Sign-in: Microsoft Entra ID + Admin Console

Everyone signs in with their Microsoft work account. The Admin Console decides whether they may use the
**Sales Configurator** app and at which level. The "Working as" picker is gone: the signed-in person is who
they are, and the server ignores any user id the browser sends.

## Who can do what

| Admin Console level for "Sales Configurator" | In the app |
|---|---|
| No access | Refused at sign-in ("No access", with the Admin Console's reason) |
| **Read Only** | Opens and reads every screen. Every change is refused by the server; a yellow "Read Only access" bar shows at the top, and a notice appears if they try to save. |
| **Read / Write** | **Sales**: proposals, ETO requests, own templates, attachments, notes, email. |
| **Read / Write** and email listed in `SALES_CONFIGURATOR_ADMIN_EMAILS` | **Admin**: also System Templates, Software Packages, Product Database pictures and locations, catalog refresh. |

The Admin Console has one level per app, so Admins are named by email in a secret. No user form is needed in
the app: a person's user record (`app.app_users`) is created at their first sign-in, matched by email. A user
record made earlier by the "Working as" picker (no email) is taken over by name, so their proposals stay theirs.
Access is asked again every 30 minutes, so a changed level or removed access takes effect without signing out.

## Price columns in the Product Database

At sign-in, `d365fo.vw_sales_users` is read by email (`emailid`, `workerroles`). Only the Product Database
(grid, part page and Excel export) hides columns; proposals are unchanged. Admins see every column.

| Worker role | United States | South America | Europe / Asia | China |
|---|---|---|---|---|
| CNRM | hidden | hidden | hidden | shown |
| USRM | shown | shown | hidden | hidden |
| UKRM, INRM | hidden | hidden | shown | hidden |
| anything else, or not in the view | shown | shown | shown | shown |

## Secrets

| Secret | Value |
|---|---|
| `ENTRA_CLIENT_ID` | App Registration's Application (client) ID |
| `ENTRA_CLIENT_SECRET` | App Registration's client secret value |
| `ENTRA_TENANT_ID` | Directory (tenant) ID (`AZURE_TENANT_ID` is also read) |
| `SESSION_SECRET` | A long random string (at least 32 characters) |
| `ADMIN_CONSOLE_URL` | The Admin Console's address (already added) |
| `ADMIN_CONSOLE_API_KEY` | The key generated for Sales Configurator (already added) |
| `SALES_CONFIGURATOR_ADMIN_EMAILS` | Admin emails, separated by commas |
| `ADMIN_CONSOLE_APP_NAME` | Optional; default `Sales Configurator`. Must match the app name in the Admin Console exactly. |
| `AUTH_REDIRECT_URI` | Optional; default `https://<this site>/api/auth/callback` |

`CLIENT_ID`, `CLIENT_SECRET` and `TENANT_ID` are also accepted, as in the shared sign-in document.
Add the same secrets under **Deployments** before publishing. None of them reaches the browser.

## Microsoft Entra App Registration

Under **Authentication**, add **Web** redirect URIs:

- `https://<published domain>/api/auth/callback`
- `https://<development domain>.replit.dev/api/auth/callback` (for testing in Replit)

Under **Certificates & secrets**, create a client secret. API permissions: Microsoft Graph `openid`,
`profile`, `email` (delegated).

In Replit's preview pane Microsoft refuses to open inside a frame, so **Sign in with Microsoft** opens a new
tab there; after signing in, come back to the preview and it continues. The published app signs in normally.

## Database

The app creates the sessions table at start-up. If its database user cannot create tables, run once:

```sql
create table if not exists app.user_sessions (
  sid varchar not null primary key,
  sess json not null,
  expire timestamp(6) not null
);
create index if not exists user_sessions_expire_idx on app.user_sessions (expire);
```

It also needs read access to `d365fo.vw_sales_users`. If that view cannot be read, sign-in still works and no
columns are hidden (a warning is logged).

## Local development without Microsoft

`AUTH_MODE=off` turns sign-in off and brings back the "Working as" picker. It is ignored in production.
