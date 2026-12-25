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

- Register/login with HttpOnly cookie; independent Spring Boot / Neon PostgreSQL cloud sessions.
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
[Extension setup](EXTENSION_SETUP.md) · [Testing](TESTING.md) ·
[User guide](USER_GUIDE.md)
