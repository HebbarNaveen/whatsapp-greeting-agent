# WhatsApp Greeting Agent

> **AI coding-agent handoff:** This document describes the product goal,
> agreed architecture, implementation reported so far, known gaps, and
> recommended next steps. It is a handoff snapshot, not proof that every
> item remains current. Inspect the actual repository and verify the
> current code before making changes.

## 1. Product vision

Build a secure, multi-user platform that helps individuals and
businesses create, personalize, approve, schedule, and deliver greetings
through the **official Meta WhatsApp Business Platform Cloud API**.

Target occasions include birthdays, anniversaries, festivals, and custom
events. Users should be able to manage contacts and occasions, generate
multilingual text greetings, create voice greetings, review/approve
content, schedule messages, and track delivery.

The finished product is intended to support: - Secure authentication and
account lifecycle. - Individual workspaces and strict tenant/data
isolation. - Super Admin user, role, quota, global-setting, and audit
administration. - Contact and occasion management. - AI-powered
personalized greeting generation. - Multilingual text generation and
supported-language voice generation. - Approval, scheduling, sending,
retries, and delivery tracking. - A centrally managed shared WhatsApp
business number. - Individual business numbers connected through Meta
Embedded Signup. - Consent, opt-out, quotas, auditability, and
operational monitoring.

These are **target capabilities**, not claims of completion. A
placeholder UI, database table, or configured URL does not mean a
workflow is implemented.

## 2. Non-negotiable product and security principles

### Official WhatsApp API only

Use Meta's official WhatsApp Business Platform Cloud API. Do not use
WhatsApp Web automation, QR-session libraries, browser automation, or
unsupported unofficial sending methods. Respect Meta policies, template
requirements, consent/opt-in, and messaging windows.

### Tenant isolation

-   Decide and document the tenant/workspace model before building
    tenant-owned features.
-   Derive authenticated user identity and tenant membership on the
    server.
-   Never trust a browser-supplied user ID or tenant ID as proof of
    ownership.
-   Enforce ownership in every read, update, delete, schedule, and send
    query.
-   Test that User A cannot access User B's contacts, greetings,
    schedules, media, WhatsApp connections, or delivery records.
-   Super Admin platform privileges must not automatically expose
    private contacts or greeting content.

### Security

-   Never commit passwords, tokens, private keys, `.dev.vars`, or other
    secrets.
-   Never ask the project owner to paste credentials, private keys,
    JWTs, or tokens into chat.
-   Do not print secrets to terminal output or logs.
-   Keep the GitHub repository private, especially before production.
-   Enforce authorization in backend handlers, not only by hiding
    frontend controls.
-   Audit privileged actions and redact sensitive data from logs.
-   Treat current authentication as development progress, not a
    production security certification.

## 3. Technology and architecture

### Frontend

-   React, TypeScript, Vite.
-   Material UI (MUI).
-   React Router.
-   Fetch-based API service layer.

### Backend and Cloudflare

-   ASP.NET Core Web API, C#, .NET 10.
-   Cloudflare Workers using TypeScript.
-   Cloudflare D1 for relational/application metadata.
-   Cloudflare R2 for media/audio objects.
-   Cloudflare Containers planned for hosting the ASP.NET Core backend.
-   Wrangler for Worker development and deployment.

### AI and voice

-   Semantic Kernel in C# for AI orchestration.
-   OpenAI API for text generation.
-   Cloudflare Workers AI for text-to-speech.
-   Selected TTS model: `@cf/deepgram/aura-2-en`.

Do not assume the selected English Aura-2 model supports Indian
languages or every required language. Validate voice/language support
independently from text-generation language support.

### WhatsApp

-   Official Meta WhatsApp Business Platform Cloud API.
-   Meta Embedded Signup planned for users connecting their own business
    numbers.
-   A shared central business number is also a product requirement;
    design tenant routing carefully so messages and recipients cannot be
    mixed across tenants.

### Intended responsibility split

1.  React: user experience and client-side presentation.
2.  Cloudflare Worker: edge/API gateway, authentication entry points, D1
    operations where appropriate, routing, scheduled work, queues, and
    workflow coordination.
3.  ASP.NET Core: core business logic, domain/application services,
    Semantic Kernel orchestration, and integration boundaries.
4.  D1: relational metadata and application records.
5.  R2: audio/media and other object storage.
6.  Workers AI: voice generation.
7.  OpenAI: greeting text generation.
8.  Meta Cloud API: WhatsApp delivery and status callbacks.

The exact Worker-to-.NET routing and ownership boundaries are not yet
complete. Avoid duplicating business rules across the Worker and .NET
backend. Define API contracts and keep domain logic in a clear layer.

## 4. Repository and local environment

Repository root:

`C:\Users\nhe\source\whatsapp-greeting-agent`

GitHub repository:

`HebbarNaveen/whatsapp-greeting-agent`

Main paths: - Frontend: `frontend/greeting-agent-web` - Cloudflare
Worker: `cloudflare/api-worker` - .NET backend: `backend` - Solution:
`backend/GreetingAgent.slnx` (**not** `.sln`)

Tools/versions reported: - .NET SDK 9.0.321 and 10.0.404; ASP.NET Core
runtime 10.0.15. - Node 22.23.5; npm 10.9.9. - Git 2.56.1. - Docker
Desktop 4.101.0; Docker 29.10.1. - Wrangler 4.171.0. - React 19.3.1; MUI
9.6.0; React Router 7.18.7; `jose` 6.3.0.

Check actual installed versions and package manifests before upgrades or
troubleshooting.

### Cloudflare resources reported as created

-   Worker: `whatsapp-greeting-agent-api`
-   Worker URL:
    `https://greetings.naveenhebbar.com`
-   D1 database: `whatsapp-greeting-agent-db`
-   D1 binding: `whatsapp_greeting_agent_db`
-   D1 ID: `3c645848-8cc1-421e-8f0e-48c9b58f03e1`

Wrangler configuration uses `remote: true` for the D1 binding during
local Worker development. This means local Worker requests can affect
remote D1 data. Treat writes and migrations accordingly.

## 5. Local development commands

Use separate PowerShell terminals as needed.

### Cloudflare Worker

``` powershell
Set-Location C:\Users\nhe\source\whatsapp-greeting-agent\cloudflare\api-worker
npx wrangler dev
```

Expected local port: `8787`.

### React frontend

``` powershell
Set-Location C:\Users\nhe\source\whatsapp-greeting-agent\frontend\greeting-agent-web
npm run dev
```

Expected URL: `http://localhost:5173`.

The Vite proxy forwards `/api` to `http://localhost:8787` and strips the
`/api` prefix. Its behavior is equivalent to:

``` ts
proxy: {
  '/api': {
    target: 'http://localhost:8787',
    changeOrigin: true,
    rewrite: (path) => path.replace(/^\/api/, ''),
  },
},
```

### Frontend checks

Run from `frontend\greeting-agent-web`:

``` powershell
npm run typecheck
npm run build
```

### .NET solution checks

Run from repository root:

``` powershell
Set-Location C:\Users\nhe\source\whatsapp-greeting-agent
dotnet restore .\backend\GreetingAgent.slnx
dotnet build .\backend\GreetingAgent.slnx
```

The API has been run locally on port `5146`; verify the current launch
profile before relying on that port.

## 6. Repository layout (logical snapshot)

Verify exact filenames in the current checkout:

``` text
whatsapp-greeting-agent/
├── frontend/
│   └── greeting-agent-web/
│       └── src/
│           ├── models/
│           │   ├── auth.ts
│           │   └── admin.ts
│           ├── services/
│           │   ├── api.ts
│           │   ├── authService.ts
│           │   ├── sessionService.ts
│           │   ├── healthService.ts
│           │   └── adminUserService.ts
│           └── App.tsx
├── cloudflare/
│   ├── api-worker/
│   │   └── src/
│   │       ├── auth/
│   │       │   ├── login.ts
│   │       │   └── verify-token.ts
│   │       ├── admin/
│   │       │   └── users.ts
│   │       └── index.ts
│   └── d1/
│       └── migrations/
├── backend/
│   ├── GreetingAgent.slnx
│   ├── GreetingAgent.API/
│   │   └── Keys/jwt-public.pem
│   ├── GreetingAgent.Application/
│   ├── GreetingAgent.Domain/
│   └── GreetingAgent.Infrastructure/
└── README.md
```

## 7. Authentication and D1 implementation

### 7.1 Authentication migration

Migration reported as applied locally and remotely:

`cloudflare/d1/migrations/0001_create_authentication_schema.sql`

Tables: - `Users` - `Roles` - `UserRoles` - `Invitations` -
`RefreshTokens` - `AuditLogs`

Seed roles: - `SuperAdmin` - `User`

`Users` includes email and normalized email, display name, password
hash, active and email-verified flags, failed-login count, lockout
expiry, last login, and created/updated timestamps.

`Invitations` and `RefreshTokens` tables exist, but their complete
workflows are not implemented.

### 7.2 Bootstrap Super Admin

A bootstrap account was created: - Email: `navi.hebbar@gmail.com` -
Display name: `Naveen Hebbar` - Role: `SuperAdmin`

The password is intentionally not recorded here. The account was
reported with `EmailVerified=0`; current login code does not enforce
email verification. Define the bootstrap exception and normal account
verification policy before production.

### 7.3 Password hashing

Worker file: `cloudflare/api-worker/src/auth/password.ts`

Reported implementation: - PBKDF2-SHA256. - 100,000 iterations. -
16-byte random salt. - 256-bit derived key. - Stored format:

``` text
pbkdf2-sha256$100000$<salt-base64url>$<hash-base64url>
```

The iteration count was selected because of Cloudflare WebCrypto
constraints encountered during development. This is a known security
compromise to revisit. Evaluate a stronger supported KDF or a versioned
rehash/migration approach. Do not change the format without
compatibility tests.

### 7.4 JWT

Reported design: - RS256. - 3072-bit RSA key pair. - `kid` = `v1`. -
`typ` = JWT. - `sub` = user ID. - `role` = roles array. - Configured
issuer and audience. - 15-minute expiry. - UUID `jti`.

Worker signs with the private key. Worker and ASP.NET validate with the
public key.

Configuration/secret names: - `JWT_PRIVATE_KEY_BASE64` -
`JWT_PUBLIC_KEY_BASE64` - `JWT_ISSUER` - `JWT_AUDIENCE`

Public key file: `backend/GreetingAgent.API/Keys/jwt-public.pem`

The local Worker `.dev.vars` was updated with `JWT_PUBLIC_KEY_BASE64`.
Private key material is stored in Cloudflare Worker secret configuration
and ignored local files. Never print or ask the owner to share key
material.

The `.gitignore` was reported to contain:

``` gitignore
.dev.vars
.dev.vars.*
jwt-private.pem
jwt-private-base64.txt
JwtKeyGenerator/
```

Inspect the real `.gitignore` and Git status. Ensure no secrets/private
keys are tracked.

### 7.5 Worker login

File: `cloudflare/api-worker/src/auth/login.ts`

Reported behavior: - `POST /auth/login` accepts email/password. -
Normalizes email and checks the D1 user. - Verifies password hash. -
Uses generic unauthorized responses for invalid credentials, inactive
accounts, or lockout. - Tracks failed attempts; five failures cause a
15-minute lockout. - Retrieves roles. - Resets failed-login state and
updates last login on success. - Writes `LOGIN_SUCCESS` audit record. -
Returns access token, token type, expiry, and basic user details. - Uses
no-store response behavior.

Known gaps: - Concurrent failed-login updates may race. - Email
verification is not enforced. - Refresh-token issuance and rotation are
not implemented. - Add rate limiting and abuse protection. - Reassess
password-hash strength before production.

### 7.6 Worker token verification

File: `cloudflare/api-worker/src/auth/verify-token.ts`

Uses `jose` to: - Read Bearer token. - Import RSA public key from
`JWT_PUBLIC_KEY_BASE64`. - Verify RS256, issuer, audience, and expiry. -
Extract subject and roles. - Return `null` for invalid/missing tokens.

The imported key is cached in a module-level promise. This is acceptable
for the current single-key setup; design key rotation and cache behavior
before production.

### 7.7 Worker routes

`cloudflare/api-worker/src/index.ts` currently routes:

  Route            Method   Purpose
  ---------------- -------- ------------------------------------------
  `/health`        GET      Worker health
  `/auth/login`    POST     Login and issue JWT
  `/auth/me`       GET      Validate token and return identity/roles
  `/admin/users`   GET      Super Admin-only user listing

`/admin/users` verifies JWT and checks the `SuperAdmin` role. Expected
behavior: `401` for missing/invalid authentication and `403` for
authenticated users without the role.

Current role authorization uses the JWT role claim. A role change or
deactivation may not take effect until token expiry. Consider DB-backed
authorization/revocation for sensitive admin operations.

### 7.7a User management, recipients and groups (simplified model)

Decision (2026-12): invitations/email were dropped. Two kinds of people:

- **Login users** (roles SuperAdmin, Admin, User). `POST /admin/users`
  (Admin/SuperAdmin) creates a user with a generated 20-char password
  (returned once, never stored in plain text); the creator shares it.
  The user is forced to change it (`MustChangePassword`; the Worker
  blocks all feature endpoints with 403 `PASSWORD_CHANGE_REQUIRED` until
  `POST /auth/change-password`). `POST /admin/users/{id}/reset-password`
  and `/active` work for users the actor created (SuperAdmin: any user).
  Admins can only create `User`; SuperAdmin can create any role.
- **Recipients** (contacts who receive messages; no login), owned by the
  user who added them; every query is filtered by `OwnerUserId`, so
  SuperAdmin cannot see others' recipients. CSV import
  (`POST /recipients/import`, columns name, mobile with country code,
  email, dob `YYYY-MM-DD` or `DD/MM/YYYY`, language) requires an opt-in
  consent confirmation, stored as `OptInConfirmedAtUtc`. Groups:
  `/groups`, `/groups/{id}/members`.

Code: `src/users/`, `src/recipients/`, migration
`0002_user_management_recipients_groups.sql` (applied to remote D1).
Unused: `Invitations` table (left in place). Not runtime-tested through
the API with a real login; CSV parsing and password generation were
tested in isolation. Not built yet: scheduler plans, voice sample upload,
text-to-speech, WhatsApp sending (see roadmap). Voice cloning from an
uploaded sample is NOT possible with the selected Workers AI model.

### 7.7c Profile fields, user editing and dashboard (2026-12-06)

- **Recipients** now also store gender (male/female/other), place and
  anniversary (migration `0004`, applied to remote D1). Age is derived
  from the date of birth, not stored. `PUT /recipients/{id}` edits a
  recipient (UI: Edit). CSV columns `gender`, `place`, `anniversary` are
  optional; a CSV re-import never blanks values that are already stored.
  Anniversary is stored but there is no anniversary plan type yet (the
  `SchedulePlans.PlanType` CHECK constraint would need a table rebuild).
- **User editing:** `PUT /admin/users/{id}` (name, email; role for Super
  Admin only, never on yourself). An Admin can manage (edit, reset
  password, deactivate) only plain-`User` accounts they added; a user
  later promoted to Admin/SuperAdmin is out of their reach (this closes
  a password-reset takeover path).
- **Dashboard:** `GET /dashboard/summary` (owner-scoped counts, message
  status counts, birthdays in the next 30 days) drives real stat cards,
  upcoming birthdays and a getting-started list; the placeholder module
  cards were removed. Approvals and WhatsApp delivery tracking are not
  built and are not shown as features.

### 7.7b Scheduler, voice and media

Code: `src/schedules/` (plans, runner, tts), `src/media/store.ts`,
migration `0003_schedules_media.sql` (applied to remote D1).

- **Plans** (`/schedules`): BIRTHDAY (every year, on the recipient's DOB)
  or BROADCAST (one date); message text with `{name}`/`{firstName}`;
  send time + IANA timezone; targets = recipients and/or groups; stock
  voice; status Draft/Active/Paused. All queries are owner-scoped and
  targets are verified to belong to the caller.
- **Runner:** a cron (`*/15 * * * *`, runs once deployed; `wrangler dev`
  does not fire it) and `POST /schedules/{id}/run-now` queue due messages
  (unique per plan/recipient/day, so reruns are idempotent) and generate
  audio. Only recipients with confirmed opt-in and no opt-out are
  included; 29 Feb birthdays are celebrated on 28 Feb in non-leap years.
  Messages end at status `AudioReady`. **Sending to WhatsApp is NOT
  implemented** (needs the Meta setup in Phase 6, plus an approved
  template for business-initiated messages).
- **TTS:** Workers AI `@cf/deepgram/aura-2-en`, requested as Ogg/Opus
  (the WhatsApp voice-note format; verified it returns a real `OggS`
  stream), MP3 fallback. English only: non-English recipients are marked
  `Skipped` with a reason.
- **Voice sample:** upload (MP3/WAV/OGG/M4A/WebM, max 1 MB, explicit
  consent required and recorded) is stored per plan and playable, but is
  **not used for synthesis** - the model cannot clone voices.
- **Media storage:** R2 is not enabled on the Cloudflare account, so
  media is stored base64 in D1 (`MediaObjects`). `MediaStore` switches to
  R2 automatically when a `MEDIA` R2 binding exists: enable R2 in the
  dashboard, `wrangler r2 bucket create <name>`, add an `r2_buckets`
  entry with binding `MEDIA` to `wrangler.jsonc` (R2 path is untested),
  and raise `MAX_SAMPLE_BYTES`.
- **Tested:** an end-to-end script against the real Worker, D1 and
  Workers AI (users, recipients, groups, plans, upload, preview,
  run-now, idempotency, cross-user isolation) passed; test data removed.
  Not yet covered by an automated test suite in the repo.

### 7.8 ASP.NET Core API

The .NET solution contains: - `GreetingAgent.API` -
`GreetingAgent.Application` - `GreetingAgent.Domain` -
`GreetingAgent.Infrastructure`

All target `net10.0`. JWT bearer validation uses the RSA public key,
issuer, audience, expiry, algorithm, and key ID. A protected
`/api/auth/me` endpoint has been tested with a Worker-issued JWT.

The Worker currently handles login/authentication and D1 admin-user
routes directly. Full Worker-to-ASP.NET gateway/proxy integration is not
complete.

## 8. Frontend implementation

### Models

`src/models/auth.ts` defines login request, authenticated user, login
response, and session types.

`src/models/admin.ts` defines: - `AdminUser` - `UserPagination` -
`AdminUsersResponse`

### Session service

`src/services/sessionService.ts` stores the session in `sessionStorage`
under: `greeting_agent_session`

This is a development implementation. JavaScript-accessible tokens can
be exposed through XSS. Design a production session approach, preferably
a reviewed BFF/HttpOnly Secure SameSite cookie architecture with CSRF
protections, or another explicitly reviewed strategy.

### API service

`src/services/api.ts` uses `fetch`, `/api` base path, and adds the
Bearer token from the session service. It provides GET/POST helpers and
parses JSON/errors.

As the API expands, support empty `204` responses, consistent structured
errors, cancellation/timeouts where appropriate, and centralized
`401`/`403` handling.

### Admin user service

`src/services/adminUserService.ts` calls:
`/admin/users?page=<page>&pageSize=<pageSize>`

### Current dashboard

`src/App.tsx` includes: - Login form and logout. - Authenticated
dashboard. - Worker health check. - Application module placeholder
cards. - Super Admin detection from session roles. - User Management
table with loading/error states, refresh, pagination, roles, active
state, email verification, last login, and creation date.

The latest complete `App.tsx` supplied in the conversation corrected two
MUI/TypeScript issues: - Use `sx={{ fontWeight: 600 }}` rather than a
direct `Typography` `fontWeight` prop. - Use `sx={{ flexWrap: 'wrap' }}`
rather than a direct `Stack` `flexWrap` prop.

**Immediate checkpoint:** The owner was asked to replace `App.tsx` and
run `npm run typecheck` and `npm run build`. The final results were not
confirmed. Verify the actual file and run both commands.

**Update:** Session restoration is now validated against `/auth/me`
(`authService.restoreSession`), 401s clear the session via a central
handler in `api.ts`, and `/auth/me` and `/admin/users` now re-read the
user and roles from D1 (`src/auth/me.ts`), so deactivation and role
changes apply immediately. Not yet runtime-tested.

**(Historical) frontend auth gap:** On startup, the frontend currently
trusts a session in `sessionStorage` to render the dashboard. It does
not yet validate the restored session against `/auth/me`. Implement
server-side session validation and clear invalid sessions before
treating this as secure.

## 9. Admin users endpoint

File: `cloudflare/api-worker/src/admin/users.ts`

Reported behavior: - Supports `page` and `pageSize`. - Defaults to page
1 and size 20; caps size at 100. - Joins users, user roles, and roles. -
Returns user ID, email, display name, active/verified flags, last login,
created date, and role names. - Returns pagination metadata with
`hasMore`. - Does not return password hashes or token hashes.

Roles are aggregated with `GROUP_CONCAT`; consider deterministic
ordering and robust pagination bounds. This endpoint is read-only.
Invitation, activation, deactivation, role management, and deletion are
not implemented.

## 10. Verification record

Reported as tested successfully: - .NET solution restore/build succeeded
earlier. - ASP.NET accepted a Worker-issued valid JWT. - Worker
`/auth/me` accepted a valid JWT and rejected an invalid token with
`401`. - React login succeeded and dashboard showed the user's name and
`SuperAdmin` role. - Browser request to `/api/auth/me` returned `200`
for a valid token. - Worker `/admin/users` returned `200` for Super
Admin and expected user data. - Admin frontend models/service were added
and type-check was run before the latest full dashboard integration.

Recheck: - Latest `App.tsx`: `npm run typecheck`. - Latest frontend
bundle: `npm run build`. - Dashboard and User Management table in
browser. - Pagination with more than one page. - `/admin/users` returns
`401` without token. - `/admin/users` returns `403` for authenticated
non-Super Admin. - Local Worker has intended variables and D1 binding. -
No secrets/private keys are tracked by Git.

## 11. Recommended roadmap

Work in small, verifiable increments. Inspect existing files before
changing them. After each focused change, run relevant checks and report
what was actually verified.

### Phase 1 --- Stabilize baseline

1.  Inspect repository and Git status.
2.  Verify current `App.tsx`.
3.  Run frontend type-check/build.
4.  Run .NET solution build.
5.  Start Worker/frontend and verify login/dashboard/user list.
6.  Verify unauthorized and forbidden behavior.
7.  Check Git ignore/tracked files for secrets.
8.  Record failures before new feature work.

### Phase 2 --- Complete authentication lifecycle

1.  Validate restored frontend sessions with `/auth/me`.
2.  Clear invalid/expired sessions and return to login.
3.  Handle `401` and `403` distinctly.
4.  Define email verification and bootstrap-account policy.
5.  Implement refresh-token issuance, rotation, reuse detection,
    revocation, and logout---or document a deliberate no-refresh
    short-session design.
6.  Reassess password hashing and plan versioned rehashing.
7.  Add rate limiting and concurrency-safe login lockout.
8.  Test expired, malformed, wrong issuer/audience/signature, and
    revoked tokens.
9.  Review XSS/CSRF and production session storage.

### Phase 3 --- Super Admin user administration

The D1 `Invitations` table already exists, so invitation-based
onboarding is a sensible next feature.

1.  Define invitation expiry, revocation, resend, and acceptance rules.
2.  Add Super Admin-only invitation creation.
3.  Generate a cryptographically secure random token.
4.  Store only a cryptographic hash in D1.
5.  Never log or expose invitation tokens in normal admin responses.
6.  Integrate an email provider; do not claim delivery until configured
    and tested.
7.  Add acceptance flow: validate token/expiry, create or activate
    account, set password, and mark verification according to policy.
8.  Add revoke/resend and invitation states.
9.  Add activation/deactivation and role assignment/removal.
10. Prevent self-lockout and removal/deactivation of the last active
    Super Admin.
11. Audit every privileged action.
12. Add UI after API and authorization tests pass.

Do not hard-delete users without designing retention, audit, ownership,
and referential behavior. Deactivation is usually safer.

### Phase 4 --- Tenant/workspace foundation

1.  Decide whether a tenant is an individual, business, workspace, or
    organization.
2.  Define memberships and roles.
3.  Add tenant ownership to tenant-scoped records.
4.  Implement a single server-side tenant-resolution mechanism.
5.  Enforce ownership in every query and mutation.
6.  Test cross-tenant access denial.
7.  Separate platform Super Admin permissions from tenant data
    permissions.
8.  Decide whether users can belong to multiple workspaces.

Do not build contacts/greetings/WhatsApp APIs on an ambiguous tenant
model.

### Phase 5 --- Greeting workflows

Implement in a logical sequence: 1. Contacts: CRUD, import,
deactivation, consent/opt-out. 2. Occasions: birthdays, anniversaries,
festivals, custom events, recurrence, timezone/date rules. 3. Greeting
templates and personalization. 4. Semantic Kernel + OpenAI text
generation. 5. Language selection and validation. 6. Workers AI TTS with
explicit language/voice capability checks. 7. R2 audio storage and
tenant-aware asset access. 8. Approval states: draft, pending, approved,
rejected, scheduled, sending, sent, failed, cancelled. 9. Scheduling and
asynchronous orchestration. 10. Delivery callbacks, retry handling,
history, reporting, and notifications.

Generation, approval, scheduling, and delivery must be separate
states/operations. Never send automatically unless the user has
explicitly configured and authorized it.

### Phase 6 --- Meta WhatsApp integration

1.  Configure Meta developer app and WhatsApp Business Platform.
2.  Securely configure app credentials/access tokens.
3.  Implement webhook verification and signature validation.
4.  Process delivery-status callbacks.
5.  Implement outbound messaging through official Cloud API.
6.  Handle templates, messaging windows, rate limits, retries, failures,
    and idempotency.
7.  Enforce consent/opt-out before every send.
8.  Design tenant-safe routing for shared number.
9.  Implement Embedded Signup for individual business numbers.
10. Keep credentials server-side.
11. Test with approved Meta test assets before production.

### Phase 7 --- Queues, scheduling, and media

1.  Choose Cloudflare Queues/Workflows or another supported
    orchestration mechanism.
2.  Define idempotency and duplicate-send prevention.
3.  Add retry/backoff and dead-letter visibility.
4.  Store media in R2 with tenant-aware authorization.
5.  Track job state separately from delivery state.
6.  Handle timezones and date-only birthday semantics consistently.
7.  Define cancellation/rescheduling rules.
8.  Add monitoring and alerts.

### Phase 8 --- Production readiness

-   Separate dev/staging/production environments and secrets.
-   Private repository, protected branches, and CI.
-   Unit, integration, authorization, and tenant-isolation tests.
-   Migration review and backup/restore plan.
-   Structured logging with redaction.
-   Audit retention/access policies.
-   Rate limiting and abuse detection.
-   Dependency/container scanning.
-   HTTPS, CORS, CSP, security headers, cookies, and CSRF review.
-   Monitoring, alerting, incident response, rollback.
-   Privacy policy, consent, retention, deletion workflows.
-   Meta policy/template approval review.
-   Load, resilience, and disaster-recovery testing.

## 12. Known gaps and risks

  -----------------------------------------------------------------------
  Area                    Reported state          Required action
  ----------------------- ----------------------- -----------------------
  Password hashing        PBKDF2-SHA256, 100k     Reassess production
                          iterations due runtime  strength and migration
                          constraint              

  Login lockout           Five failures;          Add rate limiting and
                          15-minute lockout       concurrency-safe
                                                  updates

  Email verification      Bootstrap user          Define and implement
                          unverified; login does  policy
                          not enforce it          

  Refresh tokens          Table exists; workflow  Implement
                          absent                  rotation/revocation or
                                                  deliberate alternative

  Frontend token storage  `sessionStorage`        Design production-safe
                                                  session architecture

  Frontend startup        Stored session trusted  Validate with
                                                  `/auth/me`

  Role changes            JWT role claim is       Address stale
                          trusted                 claims/revocation

  Tenant isolation        Required but not yet    Design tenant model and
                          implemented across      enforce all operations
                          domain data             

  Worker/.NET routing     Gateway integration     Define and implement
                          incomplete              API routing

  WhatsApp                No completed            Official Meta Cloud API
                          integration established implementation

  TTS languages           English Aura-2 selected Verify languages and
                                                  voice availability

  Invitation email        Table exists; delivery  Select provider and
                          workflow absent         implement

  Audit logs              Login success recorded  Audit privileged
                                                  actions and retention
  -----------------------------------------------------------------------

## 13. Database migration rules

The authentication migration has been applied locally and remotely.
Before creating/applying migrations:

1.  Inspect existing migration files and Wrangler migration
    configuration.
2.  Inspect current schema with read-only queries.
3.  Create a new numbered migration; do not edit an already-applied
    migration to change deployed schema.
4.  Test against local/isolated development database first.
5.  Review data-loss and backward-compatibility impact.
6.  Confirm the target database before remote application.
7.  Verify schema and application behavior afterward.

Remember that local Worker development uses `remote: true` for D1, so
local requests can write to remote data.

## 14. API conventions

-   Use JSON unless a webhook or file-transfer contract requires
    otherwise.
-   `200`: successful read/update with response.
-   `201`: created.
-   `204`: success without response body.
-   `400`: invalid input.
-   `401`: missing/invalid authentication.
-   `403`: authenticated but unauthorized.
-   `404`: absent resource (or intentionally concealed resource).
-   `409`: state conflict.
-   `429`: rate limited.
-   `500`: unexpected error without internal detail leakage.
-   Validate all input at API boundaries.
-   Keep response contracts stable and frontend types aligned.
-   Never expose password hashes, token hashes, invitation-token hashes,
    private keys, WhatsApp credentials, or secrets.
-   Paginate list endpoints.
-   Apply tenant ownership in database queries.
-   Make send/schedule operations idempotent.

## 15. Instructions for the next AI coding agent

1.  Start by inspecting the actual checkout: README, Git status, package
    manifests, Wrangler config, migrations, Worker source, .NET
    projects, and frontend.
2.  Treat this handoff as a snapshot. Verify every claimed file and
    behavior.
3.  Preserve working behavior; avoid unnecessary whole-file
    replacements.
4.  Work one coherent feature/checkpoint at a time.
5.  Run relevant type-checks, builds, and tests after changes.
6.  Distinguish code written, build passed, locally runtime-tested, and
    production-verified.
7.  Do not describe placeholder cards or schema-only features as
    implemented.
8.  Enforce identity, authorization, and tenant ownership server-side.
9.  Do not give Super Admin unrestricted access to private
    contact/greeting data.
10. Never request or expose secrets. Keep local secret files out of Git.
11. Use Windows PowerShell 5.1-compatible commands unless a newer shell
    is confirmed. Give complete command blocks, not fragments such as a
    standalone `else` or `finally`.
12. When guiding the owner interactively, give one clear checkpoint at a
    time.
13. Do not deploy to production or apply destructive remote D1 changes
    without explicit approval.
14. Add tests for authorization, tenant isolation, invitations, role
    changes, and sending.
15. Update this README whenever architecture, setup, commands, APIs,
    decisions, or implementation status materially changes.

### Immediate next checkpoint

First verify the baseline; do not start a new feature until this is
green.

``` powershell
Set-Location C:\Users\nhe\source\whatsapp-greeting-agent\frontend\greeting-agent-web
npm run typecheck
npm run build
```

Then:

``` powershell
Set-Location C:\Users\nhe\source\whatsapp-greeting-agent
dotnet build .\backend\GreetingAgent.slnx
```

Afterward inspect current Worker/frontend code and implement
**server-validated session restoration** before expanding admin
features.

## 16. Status summary

  -----------------------------------------------------------------------
  Capability                          Status
  ----------------------------------- -----------------------------------
  React/TypeScript/MUI scaffold       Implemented

  .NET 10 layered solution scaffold   Implemented

  Cloudflare Worker                   Exists; verify current environment
  scaffold/deployment                 

  D1 authentication schema and base   Applied
  roles                               

  Bootstrap Super Admin               Created

  Password hashing                    Implemented; production review
                                      required

  RS256 JWT signing/validation        Implemented and locally tested

  Worker login and `/auth/me`         Implemented and tested

  ASP.NET JWT validation and          Implemented and tested
  `/api/auth/me`                      

  React login/dashboard               Implemented and tested

  Super Admin user-list endpoint      Implemented and tested

  User Management frontend table      Added; latest type-check/build
                                      unconfirmed

  Frontend session validation on      Implemented (build/typecheck
  startup                             passed; not runtime-tested)

  Refresh-token lifecycle             Not implemented

  Admin-created users, reset          Implemented (not runtime-tested
  password                            with real login)

  Recipients, CSV import, groups      Implemented (not runtime-tested
                                      with real login)

  User activation and role management Not implemented

  Tenant/workspace isolation          Not implemented

  Contacts and occasions              Not implemented

  AI greeting generation              Not implemented

  Multilingual text workflow          Not implemented

  TTS/audio workflow                  Implemented (English, stock voices)

  Approval workflow                   Not implemented

  Scheduler plans + audio generation  Implemented and tested (E2E)
  (no sending)

  Scheduling/queues/workflows         Cron present; WhatsApp send not
                                      implemented

  Meta WhatsApp Cloud API             Not implemented

  Meta Embedded Signup                Not implemented

  Delivery callbacks/history          Not implemented

  Production readiness review         Not completed
  -----------------------------------------------------------------------

------------------------------------------------------------------------

The objective is a secure, maintainable, multi-tenant WhatsApp greeting
platform---not merely a demo dashboard. Prioritize correctness, privacy,
tenant isolation, and verifiable incremental delivery over superficial
feature completion.


### 7.7d Languages, anniversary plans, message rerun

- **Languages:** recipients choose from English plus the 22 scheduled Indian languages, shown as `Hindi : hi`. The Excel import accepts `Hindi : hi`, `hi` or `Hindi`; blank defaults to English; anything else is rejected. Lists live in `cloudflare/api-worker/src/lib/languages.ts` and `frontend/greeting-agent-web/src/models/languages.ts` (keep in sync). Voice generation is still English-only, so other languages are marked Skipped.
- **Anniversary plans:** migration `0005_anniversary_plans.sql` rebuilds the plan tables to allow `ANNIVERSARY`. It fires yearly on the recipient's anniversary date (29 Feb falls on 28 Feb in non-leap years).
- **Rerun:** `POST /schedules/:planId/messages/:messageId/rerun` regenerates one message's audio, re-rendering text from the plan's current template and recipient name. It is refused (409) for recipients who have not opted in or have opted out. The superseded audio is deleted unless another message shares it.

### 7.7e Deployment (Cloudflare)

One Worker serves both the UI (static assets from `frontend/greeting-agent-web/dist`) and the API (under `/api/*`). To release:

```
cd frontend/greeting-agent-web && npm run build
cd ../../cloudflare/api-worker && npx wrangler deploy
```

Live URL: https://greetings.naveenhebbar.com. Secrets `JWT_PRIVATE_KEY_BASE64` and `JWT_PUBLIC_KEY_BASE64` are set with `wrangler secret put`. The deployed Worker uses the same D1 database as local dev, and its 15-minute cron trigger is now live.

### 7.7f WhatsApp connections, English fallback, branding

- **Connections:** `Admin`/`SuperAdmin` get a **WhatsApp** tab. A SuperAdmin configures one *global* connection and can switch its availability for admins on/off. Each admin chooses **Shared (global)** or **My own** (their own Phone number ID, optional Business Account ID, access token). Credentials are verified against the WhatsApp Cloud API on save; tokens are AES-GCM encrypted in D1 with the `WHATSAPP_ENCRYPTION_KEY` Worker secret (32 random bytes, base64 - also in `.dev.vars` for local dev) and never returned by the API. Migration `0006_whatsapp_connections.sql`. `resolveSendingCredentials()` in `src/whatsapp/connections.ts` is what the future sender should call. **Sending itself is still not implemented.**
- **English fallback:** recipients whose language the voice model cannot speak get the message generated in English (noted on the message) instead of being skipped.
- **Branding:** new logo (`public/favicon.svg`, `components/Logo.tsx`); the "Development" tag is gone and `ENVIRONMENT` is `production`.
- Local dev: the Vite `/api` proxy no longer strips the prefix - the Worker handles `/api/*` itself.

### 7.7g Projects (multi-tenant workspaces)

Everything is organised into **projects**, each fully isolated from the others.

- **Super Admin** (the only account-wide role) creates projects, creates user accounts, adds people to projects and manages every project. Only a Super Admin can create users or reset passwords.
- **Project roles:** `ADMIN` manages the project's recipients, groups, schedules, voice samples and WhatsApp connection; `USER` is read-only (every non-GET request is rejected with 403 before any handler runs).
- **Isolation:** all data routes live under `/projects/:projectId/...` (recipients, groups, schedules, dashboard, whatsapp). Access is resolved per request in `src/projects/access.ts`; non-members and unknown projects both get 404 so projects can't be probed. Recipients, groups and plans carry `ProjectId`; plans can only target recipients/groups of their own project; mobile numbers and group names are unique *per project*. Inactive projects are hidden from members and skipped by the cron runner.
- **WhatsApp:** each project chooses the shared (global) connection - if a Super Admin has made it available to projects - or its own. `resolveSendingCredentials(env, projectId)` is what the future sender should call.
- **Migration `0008_projects.sql`** moved the pre-existing data into a "Default" project and converted former global Admins/Users into members of it (Admin -> ADMIN, User -> USER). There is no project delete (only deactivate) to avoid accidental data loss.
- **UI:** a project switcher in the top bar; Super Admins also get Projects, Users and Global WhatsApp tabs.
- **Not covered by tests in the repo:** the end-to-end role/isolation checks were run ad hoc against the live Worker and are not committed.

### 7.7h Excel upload template

`frontend/greeting-agent-web/public/recipients-template.xlsx` has a **Recipients** sheet (header row only, text-formatted columns, dropdowns for language and gender, validation for mobile/dates/email), a **Read me** sheet with steps and a sample row, and a **Languages** sheet feeding the dropdown. Users fill in the Recipients sheet and upload the saved `.xlsx` directly (Recipients > Import from Excel). The browser reads it with `read-excel-file` (`services/spreadsheet.ts`) and sends the rows to the unchanged import endpoint; the UI no longer mentions CSV. The language list is generated from `cloudflare/api-worker/src/lib/languages.ts` - if that list changes, regenerate the workbook. The example row deliberately lives on the Read me sheet, since every row on Recipients is imported.

### 7.7i WhatsApp template sending (audio link)

A schedule plan can name an **approved WhatsApp template** (plan field *WhatsApp template name* + language). When a message's audio is ready the Worker sends the template to the recipient via the project's WhatsApp connection. The plan maps each body variable (`{{1}}`, `{{2}}`, ... up to 20) to a value: recipient first/full name, **link to the audio**, place, plan name, message date, age, years married, or fixed text (default: `{{1}}` = first name, `{{2}}` = audio link; see `src/whatsapp/variables.ts`). The number of variables must match the approved template. A recipient with a missing value (e.g. no place) fails that message with a clear error instead of sending. Example body: *"Hello {{1}}, we have a personal voice greeting for you. Listen here: {{2}} Warm wishes from our team."* (Meta forbids a variable at the very start or end of the body.) Plans without a template only generate audio.

- Why a link: WhatsApp only lets a business start a conversation with an approved template, and templates cannot contain audio.
- Link: `https://<host>/api/listen/<token>` (public player page) and `/audio`. The token is 256-bit random, expires after 30 days, unknown/expired tokens return 404. Audio is generated as MP3 so it plays on every device. `PUBLIC_BASE_URL` (wrangler var) sets the host used in links.
- Safety: a message is claimed before sending and never auto-retried after an ambiguous failure; Meta rejections are not retried; opted-out/no-consent recipients are never sent; only today's messages are auto-sent; "Send"/"Retry send" per message sends manually. "Run now" sends for real.
- Per message the UI shows Sent / Send failed with Meta's error. No webhook (delivery receipts) yet.
- Test number: works for up to 5 verified recipients; `hello_world` is pre-approved but has no variables, so create a template with the two variables above.
- Not verified against a live Meta account yet: only the rejection path (invalid token) has been exercised.

### 7.7j Placeholders in the spoken text

The plan's message text accepts `{firstName}`, `{name}` (full name), `{place}`, `{planName}`, `{date}` (message date, e.g. 06 Dec 2026), `{age}` (from date of birth) and `{yearsMarried}` (from anniversary), case-insensitive; typos such as `{frstName}` are rejected when saving. A recipient lacking a value the text uses (e.g. no place) gets a Failed message with a clear reason (and `Rerun` re-checks after the recipient is fixed). Preview uses sample values (Mumbai, age 36, 16 years married). Shared logic: `src/whatsapp/variables.ts`. The Add/Edit plan dialog is laid out in five sections (Plan, Audience, When, Message and voice, WhatsApp delivery) with click-to-insert placeholder chips.
