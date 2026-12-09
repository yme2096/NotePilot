# NotePilot

Never miss a word. Never lose an idea.

NotePilot captures microphone or shared-tab audio, decodes supported media in Chrome, transcribes speech on-device with multilingual Whisper, and builds timestamped extractive notes, summaries and minutes. Paste a transcript to use the workspace without downloading a model.

## Run locally

Use Node 22 or newer. From the project directory:

```powershell
cd web
npm install
npm run dev
```

Open http://localhost:5173. The local workspace uses IndexedDB. For PostgreSQL, account features and the same-origin build, run `docker compose up --build` from the project root and open http://localhost:8080.

## Project status

- [x] React and TypeScript workspace with responsive layout
- [x] Microphone and authorized tab recording, local media import and transcript editing
- [x] Whisper worker integration with on-device CPU inference and progressive results
- [x] Extractive notes, meeting minutes, passage search and exports
- [x] Spring Boot and PostgreSQL account and cloud copy implementation
- [x] Manifest V3 tab capture and WebM handoff through upload
- [x] Container and free hosting configuration
- [ ] Complete dependency installation and production build in an environment with registry access
- [ ] Verify speech quality, API isolation, and Chrome extension capture end to end
- [ ] Publish repository, deploy on verified free plans, and run live checks
- [ ] Implement optional generative provider, diarization, rich-text history, sharing, and educational quizzes

See [architecture](ARCHITECTURE.md), [database](DATABASE.md), [API](API.md), [deployment](DEPLOYMENT.md), [security](SECURITY.md), [privacy](PRIVACY.md), [free-tier limits](FREE_TIER_LIMITS.md), [extension installation](EXTENSION_SETUP.md), [testing](TESTING.md) and [user guide](USER_GUIDE.md).