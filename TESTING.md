# Testing

From `web/`, run `npm install`, `npm run build` and `npm test`. The extractive tests require only Node 22 or later and can be run with `node --test web/test/notes.test.mjs` from the root. From `api/`, run `mvn -B verify`.

Use a test account and consented audio only. Verify microphone, tab and uploads separately. Repeat the speech test in English, Telugu and Hindi. For account checks use separate browsers or profiles. Verify exported subtitle timestamps against audio playback. Close and reopen the extension popup during a capture and confirm the saved WebM plays and transcribes.

This workspace has restricted network access. npm dependency installation failed to resolve registry.npmjs.org, and Docker Desktop access was denied. Browser and database integration require an environment with those services available.
Offline Maven packaging succeeded. PostgreSQL 19 initialized and listened on loopback port 55432. The execution environment denied loopback TCP connections, so Flyway and the API smoke test could not connect. Extension v1.1.0 passed syntax checks; the headless Chrome attempt timed out waiting for its service worker.
