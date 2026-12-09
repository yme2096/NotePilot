# Database

Flyway starts with [V1](api/src/main/resources/db/migration/V1__workspace.sql).

```mermaid
erDiagram
    ACCOUNT ||--o{ ACCOUNT_SESSION : owns
    ACCOUNT ||--o{ RECORDING : owns
    ACCOUNT { 
        uuid id PK
        varchar email UK
        varchar password_hash
    }
    ACCOUNT_SESSION {
        char token_hash PK
        uuid account_id FK
        timestamptz expires_at
    }
    RECORDING {
        uuid account_id PK,FK
        uuid id PK
        jsonb document
        timestamptz updated_at
    }
```

A recording document contains title, date, duration, transcripts, named note outputs, and filing metadata. Account deletion cascades. For portable local backups use the workspace JSON export. For a database backup run `pg_dump --format=custom --file=notepilot.dump` with PostgreSQL connection variables configured in a private session. Restore in an empty test database first using `pg_restore --no-owner --dbname=notepilot_restore notepilot.dump`. Restrict access to dumps because they contain account metadata and transcripts.