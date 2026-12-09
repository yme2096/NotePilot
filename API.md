# API

Requests use the same origin as the production web app. Mutation requests check the Origin header. JSON recording IDs must match the UUID in the path.

| Method | Path under /api/v1 | Purpose |
| --- | --- | --- |
| GET | /health | Check the database connection |
| POST | /register | Create an account with email and password |
| POST | /login | Authenticate via session cookie |
| POST | /logout | Revoke the active session |
| GET | /account | Read the signed-in email |
| DELETE | /account | Delete account and cloud workspace |
| GET | /recordings | List the owner's saved cloud copies |
| PUT | /recordings/{id} | Upsert one cloud copy |
| DELETE | /recordings/{id} | Delete one cloud copy |