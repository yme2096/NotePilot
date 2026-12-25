# NotePilot Google Sign-In — secure ₹0 configuration

The application now supports optional server-side Google OpenID Connect through
Spring Security OAuth2 Client. Email/password registration stays available even if
Google OAuth is not configured. The Google client secret is never sent to React.

## One-time Google Cloud Console configuration

1. Open https://console.cloud.google.com/apis/credentials and use a free Google
   Cloud project. Configure the Google Auth Platform branding/consent screen.
   Select **External** for public sign-in, or **Testing** and add your account
   under test users during private verification.
2. Create an **OAuth client ID**, application type **Web application**.
3. Under **Authorized JavaScript origins** enter exactly:
   `https://notepilot-yme2096.onrender.com`
4. Under **Authorized redirect URIs** enter exactly:
   `https://notepilot-yme2096.onrender.com/login/oauth2/code/google`
5. In the *existing* Render backend service environment, add:
   - `GOOGLE_CLIENT_ID` = the Web application OAuth client ID
   - `GOOGLE_CLIENT_SECRET` = the Web application OAuth client secret
   - `GOOGLE_OAUTH_ENABLED` = `true`
   Keep existing `GROQ_API_KEY`, `APP_ORIGIN`, Neon DB and cookie settings unchanged.
   Save environment settings; redeploy only the existing service.
6. Open the site in a private browser window and select **Sign in with Google**.
   Verify the returned profile and the same recording permissions as password login.
   In a password-authenticated account, use **Connect Google to this account**
   to link only a matching verified Google email before signing in with Google.

**Never** paste the client secret into chat, a frontend .env file, GitHub,
CI logs, pull request comments or screenshots. OAuth works without any billing
or additional Render/Neon infrastructure. Google may limit external test users
until the consent screen is published.

## Security and limitations

Google OIDC uses authorization code, server-side client credentials, state
validated by Spring Security, verified Google email and stable Google `sub`.
An existing email/password account is never silently taken over by a matching
Google email; linking requires an authenticated, explicit same-origin action.
A Google-only account has no password until an explicit separate password setup
feature is implemented. Login sessions use NotePilot's existing HttpOnly cookie,
seven-day server expiration and explicit server-side logout/revocation.

When `GOOGLE_OAUTH_ENABLED` is absent or false, Google controls are hidden,
and the application runs using existing email/password authentication. If
enabled without both credentials, startup fails intentionally rather than
exposing an insecure partial OAuth implementation.

## Acceptance gate

Google sign-in is **not verified** until the Google Cloud client is configured
and an actual browser completes the production redirect and profile/recording
workflow. Unit and mocked-provider tests alone do not satisfy that gate.
