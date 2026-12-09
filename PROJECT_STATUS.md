# NotePilot deployment status

Updated 2026-12-09. Feature work is paused pending verification of the core workflow.

| Area | Evidence | Status |
| --- | --- | --- |
| Backend build | Java 21 offline Maven packaging produced `api/target/notepilot-1.0.0.jar`. | Passed |
| Local database | PostgreSQL 19 initialized in a dedicated test directory and reported ready on loopback port 55432. The sandbox denied JDBC and HTTP loopback connections. | Database startup observed. Flyway, API health and account isolation unverified. |
| Frontend | npm registry lookup failed. The offline cache does not contain Transformers.js. | Production build and browser verification pending. |
| Whisper and FLAN-T5 | Browser workers are implemented. No real media or model inference run was observed. | Unverified |
| Offline notes | Four automated tests for detailed notes, meeting minutes, transcript retrieval and subtitle timestamps. | Passed |
| Chrome extension | v1.1.0 ZIP exists. Four scripts passed syntax checks. The earlier headless run timed out waiting for the service worker. Native Chrome app access approval timed out. | Capture, microphone, transfer and live notes unverified. |
| GitHub | Authenticated connector identity is `yme2096`. The dedicated repository lookup returned 404. The connector can commit to accessible repositories and exposes no repository creation operation. The native Chrome browser binding was unavailable. | Repository creation, commit, push and CI run pending. |
| GitHub Actions | Workflow and API smoke test prepared. The workflow builds the deployment image, starts PostgreSQL and checks registration, login, persistence, account isolation and origin enforcement. | Configured locally. No CI run observed. |
| Render and Neon | Neon organization reports the Free plan. No dedicated cloud resources provisioned. | Public deployment and HTTPS verification pending. |
| Codex Cloud | Saved environment discovery returned an application tool error. | No authorized runnable environment confirmed. |

## Unblock execution

The current session automatically rejects sandbox escalation. Continue in a local Codex session with network access, loopback access and a repository whose Git metadata is writable, or in an approved Codex Cloud environment associated with the new repository. Enable Chrome access if prompted so the authorized capture workflow can be exercised.

Create an empty **NotePilot** repository under **yme2096** at <https://github.com/new> if the browser route remains unavailable to Codex. Grant the GitHub connector access to that dedicated repository. A pushed source tree is required before GitHub Actions or a Git-backed Render build can run.

Run `docker compose up --build -d` and `node scripts/api-smoke.mjs` in a network-enabled environment. This test creates and deletes its own disposable accounts. Complete manual real-media and extension tests separately.

Check Render's workspace billing settings before provisioning. The strict ₹0 limit requires a workspace without chargeable overage exposure. Use a dedicated Neon Free project and enter its database credentials through Render's secret environment settings.

**Cost incurred: ₹0.** No paid or cloud resources were created.
## Repository access recheck

The requested destination is https://github.com/yme2096/NotePilot. The authenticated connector still returns 404, which can also indicate missing access. The terminal could not resolve github.com or registry.npmjs.org. No remote push was attempted. A portable Git bundle is staged separately under api/target for a push from an authorized environment.
