-- Global Free-plan safety counters. No audio, transcript, API key or PII is stored.
create table ai_usage (
  id bigint generated always as identity primary key,
  category varchar(12) not null check(category in ('audio','notes')),
  amount integer not null check(amount between 0 and 305),
  requested_at timestamptz not null default now()
);
create index ai_usage_category_time on ai_usage(category, requested_at);
