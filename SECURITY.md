# Security

Passwords use BCrypt. The session cookie is HttpOnly, Strict SameSite and Secure by default. The server persists a digest of the session token and scopes recording queries to the authenticated account. Writes validate the browser's Origin header. The database uses parameterized statements. Transcripts render as text and are used as data by extractive algorithms.

Cloud storage is opt-in through an explicit Save to cloud action. The current environment has not verified deployment settings, account isolation or actual database behavior. Local storage uses browser profile isolation. Anyone with access to that profile can potentially access locally saved content.