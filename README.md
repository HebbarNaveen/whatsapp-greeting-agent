# WhatsApp Greeting Agent

Create personalised voice greetings (birthdays, anniversaries, broadcasts), generate the audio with text-to-speech, and deliver them to recipients through the **official Meta WhatsApp Business Cloud API**. Multi-project: each project is an isolated workspace.

Live: **https://greetings.naveenhebbar.com** (one Cloudflare Worker serves the UI and `/api/*`).
Repository: `HebbarNaveen/whatsapp-greeting-agent` (keep private).

> Status snapshot, 2026-12-06. Everything below is implemented, committed and deployed **except** a verified live WhatsApp send, which is blocked on Meta (section 3). Verify against the code before relying on any detail.

---

## 1. What is implemented

| Area | Details |
|---|---|
| Auth | RS256 JWT (15 min), PBKDF2-SHA256 hashing, 5-failure/15-min lockout, forced password change on first login, session re-validated via `/auth/me` on load, 401 clears the session |
| Projects | Fully isolated workspaces. Super Admin (the only account-wide role) creates projects and user accounts. Project roles: **ADMIN** (manage everything in the project) and **USER** (read-only; every non-GET is rejected with 403). Non-members and unknown projects both get 404. No project delete (deactivate only) |
| Team | Project Admins add/edit/remove their project's members (add by email creates the account and returns a one-time temporary password). Super Admin can permanently delete users (typed `DELETE`; ownership reassigned; self and last Super Admin protected) |
| Recipients, groups | Per project. **Excel (.xlsx) import** with a downloadable "Excel template" (dropdowns, validation). Opt-in consent required; opted-out/no-consent recipients are never messaged. English + 22 Indian languages |
| Plans | Birthday and Anniversary (yearly; 29 Feb falls on 28 Feb in non-leap years) and Broadcast (one date). Send time + IANA timezone, recipients and/or groups, Draft/Active/Paused. Add/Edit dialog in five sections |
| Message text | Placeholders `{firstName} {name} {place} {planName} {date} {age} {yearsMarried}`; typos rejected on save; a recipient missing a needed value gets a Failed message with a clear reason |
| Voice | Sarvam AI Bulbul v4 Flash (`SARVAM_API_KEY` secret, optional `SARVAM_TTS_MODEL`), generated as WAV and loudness-boosted in the Worker (gain towards ~-14 dBFS RMS, max 8x, soft limiter; `boostLoudness` in `tts.ts`). Transient Sarvam errors (429/5xx/network) are retried up to 3 times with backoff. Chosen per plan when the plan is opened: a stock voice (222 voices, filtered by language) or a custom voice cloned from an uploaded sample (with consent and the sample's language); the plan's message language is saved with it. Preview uses the unsaved selection. **Cloned voices** are requested with `enable_qc` (Sarvam verifies the audio against the text) and `enable_text_normalization` (numbers/dates spoken); text over 1000 characters falls back to the stock voice. On upload, a sample longer than ~15 s is rejected and one under 5 s is accepted with a warning (`schedules/sampleCheck.ts`: exact for WAV, estimated for MP3, other formats unchecked). Samples uploaded before this check are not re-validated |
| Runner | Cron every 15 min (UTC :00/:15/:30/:45) plus "Run now": queues due messages (idempotent per plan/recipient/day), generates audio, then sends. Per-message Rerun and Send/Retry |
| WhatsApp connections | Global (Super Admin, can be made available to projects) or a project's own connection. Credentials verified on save; tokens AES-GCM encrypted in D1, never returned by the API |
| WhatsApp sending | Approved **template** with up to 20 body variables `{{1}}..{{20}}`, each mapped to first/full name, place, plan name, date, age, years married, fixed text or the **audio link**. Variable count must match the template. Claim-before-send; no auto-retry after ambiguous failures; Meta 4xx and timeouts not retried; max 3 attempts |
| Audio download | Plan dialog: a **Download** button beside the audio player (preview, sample or message) and a per-message **Download** button. Files are saved as `.wav` (older MP3 audio keeps `.mp3`) |
| Audio link | Public `/api/listen/:token` player page and `/audio`. 256-bit token, 30-day expiry, unknown/expired = 404 |
| UI | Project switcher; Team, Projects, Users, Global WhatsApp tabs by role; plan detail with send-status chips |

### Why a link, not an audio message
WhatsApp only lets a business start a conversation with an **approved template**, and templates cannot contain audio. Free-form audio is allowed only inside a 24-hour customer window. So the template carries a private link to the audio (chosen by the owner over a video-header template).

---

## 2. Architecture

- **Frontend:** React 19, TypeScript, Vite, MUI 9, React Router. Path: `frontend/greeting-agent-web`.
- **Backend:** Cloudflare Worker (TypeScript, regex router) with D1. Path: `cloudflare/api-worker`. Worker name `whatsapp-greeting-agent`, workers.dev disabled, custom domain only.
- **Database:** D1 `whatsapp-greeting-agent-db` (id `3c645848-8cc1-421e-8f0e-48c9b58f03e1`), migrations `0001`-`0010` applied remotely. **Local `wrangler dev` uses the remote D1** (`remote: true`), so local writes hit production data; the cron does not fire locally.
- **Media:** base64 in D1 (`MediaObjects`). `MediaStore` switches to R2 automatically when a `MEDIA` R2 binding exists (R2 not enabled yet, path untested).
- **AI/voice:** Sarvam AI Bulbul TTS and voice cloning. Text generation with OpenAI/Semantic Kernel is **not** built.
- **.NET:** `backend/GreetingAgent.slnx` is a layered scaffold (API/Application/Domain/Infrastructure, net10.0) that only validates the Worker's JWT via `/api/auth/me`. It is not used by the product; business logic lives in the Worker.

### Key code locations (`cloudflare/api-worker/src`)
| Path | Purpose |
|---|---|
| `index.ts` | Router; public `/listen/*` routes before auth; project routes under `/projects/:projectId/...` |
| `auth/` | login, password, token verification, `/auth/me`, change-password |
| `projects/` | `access.ts` (per-request project access, `canEdit`), `projects.ts` (projects, members) |
| `users/manage.ts` | create/edit/reset/deactivate/delete users |
| `recipients/` | recipients, groups, Excel-derived import |
| `schedules/` | `plans.ts` (CRUD, validation, messages, send), `runner.ts` (cron/run-now/rerun), `tts.ts` (Sarvam TTS, retries, loudness), `voice.ts` (clone voice lifecycle), `sampleCheck.ts` (sample validation) |
| `whatsapp/` | `connections.ts` (encrypted credentials, `resolveSendingCredentials`), `sender.ts` (template payload, send state machine), `variables.ts` (template variables and text placeholders) |
| `listen/listen.ts` | public audio page |
| `lib/languages.ts` | language list (keep in sync with the frontend copy and regenerate the Excel template if it changes) |

Frontend highlights (`frontend/greeting-agent-web/src`): `components/` (PlanEditor, PlanDetail, RecipientsPanel, TeamPanel, UsersPanel, WhatsAppPanel), `services/spreadsheet.ts` (reads `.xlsx` with `read-excel-file`), `public/recipients-template.xlsx`.

### Message state
`Status`: Pending, Generating, AudioReady, Skipped, Failed. `SendStatus` (separate): NULL, Sending, Sent, Failed. "Sent" means accepted by Meta, not delivered.

---

## 3. Blocking issue: Meta account restricted

Meta app "Greeting Agent" (app id 1732873545110769), Test Messaging Account (WABA 2664346200671456), test number +1 555 181 2746 (phone number id 1562426120278109). Meta shows **"Account restricted - verify your business"** and a `hello_world` send failed with **131031 "Business Account locked"**. A test number normally needs no verification, so this is a new rule, an automatic restriction of a new/empty portfolio, or a mistake. The owner has no registered business. Only the rejection path (#190 invalid token) has been exercised against Meta; the success path is untested.

---

## 4. Next actions (in order)

1. **Unblock Meta** (owner):
   - Fill in Business info in Meta Business settings, then recheck Account overview.
   - Open "verify your business" and note what it requires (an individual/sole-proprietor path may exist).
   - Ask Meta support (https://business.facebook.com/business-support-home) why the test account is restricted.
   - Last resort: new app and portfolio with full details from the start. A real registration (e.g. India's free Udyam) also needs documents, a website and DNS TXT domain verification.
2. **Connect:** create a token (permanent System User token for production; the test token lasts 24 h), enter Phone Number ID, Business Account ID and token in the app's WhatsApp tab.
3. **Create the template** in WhatsApp Manager and wait for approval. Suggested body: `Hello {{1}}, we have a personal voice greeting for you. Listen here: {{2}} Warm wishes from our team.` (Meta forbids a variable at the very start or end of the body.)
4. **First live send:** add yourself as a test recipient (max 5 on the test number), create a Broadcast plan with the template ({{1}} = first name, {{2}} = audio link), Run now, confirm receipt and playback, and record the result here.
5. **Then build:**
   - Webhook for delivery receipts (with signature validation) and opt-out (STOP) handling.
   - R2 for media.
   - Refresh tokens, login rate limiting, session hardening (token currently in `sessionStorage`).
   - Automated tests (authorization, project isolation, send state machine); none exist in the repo.
   - Listen-page Download link for recipients (the browser player's own menu works today).
   - Production review: password KDF strength (100k iterations, a Workers WebCrypto limit), email-verification policy, CSP/security headers, audit retention, CI, staging environment.

---

## 5. Known limitations

- Each message is synthesised per recipient. Audio generated before the loudness change stays at its old volume until rerun.
- No delivery/read receipts yet (no webhook).
- Messages go out at the next 15-minute tick after the scheduled time; only today's messages are auto-sent.
- Roles are read from D1 on `/auth/me` and `/admin/users`, but other endpoints trust the 15-minute JWT claim.
- Not implemented: email invitations, refresh tokens, Embedded Signup, approval workflow, OpenAI text generation.

---

## 6. Local development

Prerequisites: Node 22, npm, Wrangler, (optional) .NET 10.

```powershell
# Worker (port 8787) - uses the REMOTE D1
Set-Location cloudflare\api-worker
npx wrangler dev

# Frontend (http://localhost:5173, /api proxied to the Worker)
Set-Location frontend\greeting-agent-web
npm run dev
npm run typecheck
npm run build
```

Local secrets go in `cloudflare/api-worker/.dev.vars` (gitignored): `JWT_PUBLIC_KEY_BASE64`, `WHATSAPP_ENCRYPTION_KEY`, etc.

### Deploy
```powershell
Set-Location frontend\greeting-agent-web; npm run build
Set-Location ..\..\cloudflare\api-worker
npx wrangler d1 migrations apply whatsapp-greeting-agent-db --remote   # only if new migrations
npx wrangler deploy
```

Config: `wrangler.jsonc` (route `greetings.naveenhebbar.com`, var `PUBLIC_BASE_URL`, cron `*/15 * * * *`). Wrangler secrets: `JWT_PRIVATE_KEY_BASE64`, `JWT_PUBLIC_KEY_BASE64`, `WHATSAPP_ENCRYPTION_KEY`. Never commit, print or paste secrets.

### Migrations
Add a new numbered file in `cloudflare/api-worker/migrations/`; never edit an applied one. Remember the remote D1 is shared with local dev. Notable: `0005` anniversary plans, `0006` WhatsApp connections, `0008` projects (moved existing data into a "Default" project), `0009` sending, `0010` template variables.

### Excel template
`public/recipients-template.xlsx`: Recipients sheet (header only, text columns, dropdowns, validation), Read me sheet (steps and a sample row), Languages sheet. Regenerate if the language list changes.

---

## 7. Principles for contributors and AI agents

1. Official WhatsApp Cloud API only; no WhatsApp Web automation. Respect templates, consent and messaging windows.
2. Enforce identity, project membership and ownership on the server in every query; never trust browser-supplied ids. Super Admin must not gain access to project recipient data by virtue of the role.
3. Never commit or print secrets; keep `.dev.vars` and private keys out of Git.
4. Inspect the code before changing it; small verifiable steps; run `npm run typecheck` and `npm run build`.
5. Distinguish written, built, locally tested and production-verified; do not describe unverified paths (live WhatsApp send) as working.
6. Do not apply destructive remote D1 changes without explicit approval.
7. Update this README when architecture, setup or status changes.
