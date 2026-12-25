# NotePilot interview demonstration — English-first

Production URL: https://notepilot-yme2096.onrender.com

This guide applies **only after** PR #1 (Chrome extension) and PR #2 (cloud AI) have been
merged, deployed and independently verified. An existing website or a green unit test
is not proof that Groq inference works.

## Five-to-ten-minute interview workflow

1. Open the production URL in Chrome. Create a new NotePilot account (password at least 10
   characters) or sign in. The app uses an HttpOnly, SameSite cookie.
2. Select **New session → Microphone** and allow recording permission, or choose **Upload
   media** and select a known English recording. Groq Free is the default AI provider.
   No API key, local Python, or model download is required.
3. Obtain consent from everyone recorded. Start and stop a 5–10-minute English session.
   Approve the separate **Send audio to Groq** consent prompt. A progress notice identifies
   each processing chunk. A browser-incompatible M4A upload can use the secure server
   fallback; the original is retained.
4. Review the timestamped transcript **against the audio**. Fix names, punctuation and
   technical vocabulary, and select **Confirm reviewed transcript**. AI notes remain blocked
   for unusable or obviously suspect transcripts.
5. Open **Notes**. Select **Detailed notes** and choose **Generate AI notes (Groq)**.
   Approve the separate transcript-transfer consent. Verify that the generated facts and
   source timestamps match the recording.
6. Repeat for **Quick summary**, **Detailed summary**, and **Minutes of meeting**. Do not
   present proposals as approved decisions; where no tasks or deadlines were spoken,
   the AI should not invent them. Correct mistakes in the editable output.
7. Use **Save to cloud** to store the reviewed transcript and notes against your account.
   Refresh the page: the session should reappear. Use **Load cloud sessions → Open local
   copy** to prove Spring Boot + PostgreSQL account isolation and retrieval.
8. Export the selected output as Markdown/TXT/PDF/DOCX, and test JSON/SRT/VTT as needed.
   Verify the downloaded file is readable and content matches the selected result.
9. To demonstrate the existing Chrome MV3 extension, open an authorized tab with audio,
   check the explicit permission box in the extension, start and stop capture, then transfer
   the recording to NotePilot. Confirm the audio is received and processed in the site.

## Factuality and quality checks

- Read the recording's exact script into a private reference document. Calculate WER,
  not merely whether speech-to-text returned nonempty text.
- Check names, features, dates, numbers, action owners, and decision status against source
  speech. Do not claim accuracy from a fluent but unrelated transcript or notes response.
- A transcript flagged by quality checks must be reviewed, corrected or re-recorded.
- AI notes are labeled as drafts until personally verified against the actual recording.
- The UI keeps the original media and previously saved notes when a retry fails or quota
  is exhausted.
- Free provider quotas may require a later retry; there is **no paid fallback**.

## Engineering explanation (for placement interview)

**Problem:** Students and professionals struggle to listen and take notes simultaneously
during online meetings, classes and video lectures.

**Architecture:** React + TypeScript frontend, Spring Boot 3 / Java 21 backend, PostgreSQL
(Neon), Render Free, Chrome Manifest V3 extension, Groq Free cloud inference
(Whisper Large-v3 speech recognition and GPT-OSS 120B writing).

**Data flow:** User records or uploads audio → original is retained in browser IndexedDB →
user consents → authenticated Spring Boot endpoint validates size, type and quota →
Groq processes English audio → browser quality check and human review →
server-assisted factual notes, summaries, minutes → PostgreSQL cloud copy →
export in seven formats.

**Security:** API key exists only in the Render backend environment; it is never in the
client bundle. Cookie authentication, same-origin enforcement and separate audio/text
consent are required for cloud AI. PostgreSQL quota reservations prevent accidental
overuse across Render restarts. No payment method or paid-provider fallback is required.

**Scope:** English 5–10 minute recordings are the release target. Long recordings,
speaker diarization and Hindi/Telugu are future enhancements, not production promises.

## Release evidence that must exist before presenting it as verified

- GitHub CI: frontend build/unit tests and disposable Docker Compose API/account test pass.
- Browser acceptance: consent, cloud proxy, transcript, notes, refresh, persistence,
  cloud save/history, exports, quota error recovery pass in a real browser.
  Intercepted provider responses are **contract tests only**, not AI quality evidence.
- Real Groq Free speech recognition is run on a known English recording with a measured
  reference WER and checked timestamps; actual GPT-OSS 120B notes/summaries/minutes are
  reviewed against that same source and correct mistakes flagged.
- Chrome extension recording/transfer tests pass and production Render commit, API
  health, login, account isolation and end-to-end workflow are checked after deployment.
- If a gate fails, do not advertise this as a verified release.

## Resume-ready description

**NotePilot — AI Meeting Assistant | React, TypeScript, Java 21, Spring Boot, PostgreSQL, Chrome MV3, Groq**

Built a full-stack meeting and lecture assistant that captures authorized microphone/tab audio, transcribes English speech with Whisper Large-v3, and generates source-grounded notes, summaries and meeting minutes using GPT-OSS 120B. Implemented account-based recording isolation, editable transcripts and notes, user-controlled recording deletion, browser-local audio preservation and seven export formats. Integrated secure server-side AI credentials, consent checks, persistent rate limits and CI/browser/extension regression tests; hosted on Render Free and Neon Free. Use the production-deployment claim only after the release gates are satisfied.

## Five common technical interview questions

**Why Spring Boot rather than a direct browser-to-AI call?** The backend protects the Groq key, validates origin/authentication/consent and media size, reserves persistent free-tier quotas and centralizes data access control; no provider credential is shipped with the JavaScript bundle.

**How are account boundaries enforced?** A hashed opaque session token identifies an authenticated database account. Every recording query is scoped by account ID; browser IndexedDB keys are namespaced by the authenticated identity, and legacy data is only imported after user approval.

**How is transcript accuracy measured?** Transcription quality needs reference speech and word-error rate, independent of mock browser tests. Source-timestamp checks and manual audio review guard notes; no fluent output is treated automatically as verified.

**What happens if the AI provider is unavailable?** The original audio, prior transcript and previously saved notes are retained. The UI reports the failure or quota limit and offers controlled retries; there is no paid fallback.

**What is the Chrome extension architecture?** A Manifest V3 worker coordinates user-approved tab capture, an offscreen document records and mixes audio, and a same-origin bridge sends the recording to an authenticated NotePilot tab with an acknowledgement. Download/retry remain available if transfer fails.

## Deployment caution

This document describes the candidate and demo workflow, not proof of live deployment. The production URL must be independently checked after merging verified PRs. Google Sign-In additionally needs Google Cloud Web OAuth credentials on the Render backend; see [configuration](GOOGLE_OAUTH_SETUP.md).
