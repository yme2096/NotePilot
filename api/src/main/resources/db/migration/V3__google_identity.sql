-- Add nullable Google identity to existing accounts without changing existing
-- credentials, account IDs, recordings, sessions or other production data.
alter table account add column google_sub varchar(255);
create unique index account_google_sub_unique on account(google_sub) where google_sub is not null;
alter table account alter column password_hash drop not null;
