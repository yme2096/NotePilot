# NotePilot

**Never miss a word. Never lose an idea.**

[Production site](https://notepilot-yme2096.onrender.com) ·
[Interview walkthrough](INTERVIEW_DEMO.md) ·
[Chrome extension](EXTENSION_SETUP.md)

NotePilot is an existing React + Spring Boot + PostgreSQL full-stack meeting,
lecture and video-notes application. The English-first **cloud AI release**
on PR #2 uses the user's consent and the existing authenticated backend to
call Groq Free **Whisper Large-v3** for transcription and **GPT-OSS 120B** for
detailed notes, summaries and minutes. It requires **no Python installation,
local AI models, or frontend API key**.

The cloud release is a **candidate, not yet certified live** until actual Groq
responses, browser acceptance and production checks pass.

## Interview release scope

- Mandatory email/password login with HttpOnly cookie and server-side seven-day expiry; optional Google OIDC with explicit existing-account linking (see [setup](GOOGLE_OAUTH_SETUP.md)).
- Per-account local IndexedDB session/audio namespace and account-scoped PostgreSQL cloud documents; browser sign-out revokes the cookie and hides the workspace.
- Saved recording edit, rename, transcript/notes editing, confirmed deletion and refresh persistence. Legacy recordings can be copied into a logged-in account only after an explicit ownership confirmation; originals are never removed.
- Independent Spring Boot / Neon PostgreSQL cloud sessions.
- Microphone capture, authorized browser tab recording/Chrome MV3 transfer, supported
  audio uploads and manual transcripts.
- English 5–10 minute cloud demo with bounded 240-second 16-kHz WAV uploads,
  consent-gated source transfer and M4A server fallback where Chrome lacks AAC decoding.
- Timestamped editable transcript with repeated-phrase/coverage warnings and manual review.
- AI detailed notes, quick/detailed summaries, minutes, source-grounded outputs and
  human review. Preserve previous outputs if generation fails.
- Local IndexedDB media recovery and session history; **Save to cloud** stores transcript
  and notes, not the original audio; seven export formats: Markdown, TXT, JSON, SRT,
  VTT, PDF and DOCX.
- Existing legacy optional local transcription modes remain available but are not
  required for the cloud workflow. Hindi/Telugu and 30–60-minute recordings remain
  experimental / future capabilities.

## Authentication, architecture and database

React stores browser audio and drafts in account-namespaced IndexedDB. Spring Boot authenticates requests using server-issued HttpOnly session cookies whose SHA-256 token hashes and expiration live in PostgreSQL. The account table holds email/password hashes and an optional verified Google subject; the recording table has the compound primary key `(account_id,id)` and stores editable transcript/notes documents as JSONB. AI usage reservations persist in a separate quota table.

The Google OAuth client is backend-only and conditional; standard email/password remains available without Google credentials. Google identities bind to Google's immutable subject, never automatically to another user's existing password account. See [Google configuration](GOOGLE_OAUTH_SETUP.md) for the exact redirect URI and three Render environment variables.

An extension recording is transferred only into an authenticated NotePilot workspace after the browser acknowledges the transfer; unsent recordings remain in the extension until user action. Authentication and cloud recording ownership are verified independently of the client UI.

## Free-tier security and operating controls

The server reads `GROQ_API_KEY` only from the existing Render environment. The
browser never receives that key or requests the provider directly for the cloud
demo. Cloud AI endpoints require authentication, a permitted same-origin request
and `X-AI-Consent: true` after explicit user approval for **both audio and text**.
The original recording is retained in the browser during errors and retries.

Conservative shared PostgreSQL quotas are enforced across application restarts:
audio at most 1,500 seconds/hour, 6,000 seconds/day, 8 requests/minute and
80 requests/day; notes at most 5 requests/minute and 60/day. Provider quotas
may be tighter, particularly input/output tokens. A 429 is surfaced without
a paid fallback; chat notes retry once conservatively.

**Strict ₹0 operating target:** Render Free, Neon Free and Groq Free only. Do
not upgrade the account or enable paid billing. Full-rate production limits
are described at https://console.groq.com/docs/rate-limits.

## Development and verification

For maintainers, Node.js 22 and Java 21 are used in the existing repository.
The *deployed website user* needs only a browser; no development installation.

```bash
docker compose up --build -d
node scripts/api-smoke.mjs
cd web
npm run build
npm test
```

The CI builds the complete Docker image, checks registration/login and account
isolation, validates cloud consent/size requirements, exercises the frontend
in Chromium with **intercepted test provider responses**, and packages the
existing Chrome extension. Intercepted results are **not evidence of real
transcription or notes quality**. The original 30/60-minute and multilingual
research suite remains in `optional-quality-research.yml` and is not a
release blocker for the English demo.

Production release requires the separate **actual Groq inference** and
factual-content acceptance gates described in [INTERVIEW_DEMO.md](INTERVIEW_DEMO.md).
Do not merge or deploy the repair branch on a mock-only pass.

## Technical documentation

[Architecture](ARCHITECTURE.md) · [Database](DATABASE.md) ·
[API](API.md) · [Deployment](DEPLOYMENT.md) · [Security](SECURITY.md) ·
[Privacy](PRIVACY.md) · [Free-tier limits](FREE_TIER_LIMITS.md) ·
[Extension setup](EXTENSION_SETUP.md) · [Google OIDC setup](GOOGLE_OAUTH_SETUP.md) · [Testing](TESTING.md) ·
[User guide](USER_GUIDE.md)
