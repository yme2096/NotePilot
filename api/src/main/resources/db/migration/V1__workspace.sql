create table account (
  id uuid primary key,
  email varchar(254) not null unique,
  password_hash varchar(100) not null
);
create table account_session (
  token_hash char(64) primary key,
  account_id uuid not null references account on delete cascade,
  expires_at timestamptz not null
);
create index account_session_expiry on account_session(expires_at);
create table recording (
  account_id uuid not null references account on delete cascade,
  id uuid not null,
  document jsonb not null,
  updated_at timestamptz not null default now(),
  primary key(account_id,id)
);