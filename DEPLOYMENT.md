# Deployment

The React build and Spring API use one Render Docker web service. This keeps authentication same-origin. Neon supplies PostgreSQL separately.

1. Create a GitHub repository and push the project. The default CI workflow builds web, API and the extension bundle.
2. In a Neon Free project, create a database and get the connection details from the dashboard.
3. Connect the project repository to a Render Docker web service on the Free plan. Use the supplied Blueprint or Dockerfile. Check workspace billing settings and supported free quotas before deploying.
4. Set `DATABASE_URL` to `jdbc:postgresql://HOST/DATABASE?sslmode=require`, then set `DATABASE_USER` and `DATABASE_PASSWORD` using the provider's secret management. Set `APP_ORIGIN` to the exact HTTPS web origin without a trailing slash. Keep `SECURE_COOKIE=true`.
5. Check `/api/v1/health`, create two separate test accounts, and confirm independent access to cloud copies. Record a consented clip, transcribe, generate minutes and export. Download the extension from CI, load it unpacked, then verify authorized capture and upload.

The server reads secrets from environment variables. For Docker Compose local development, the sample database password is for the private local database only.