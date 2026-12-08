-- Photo order per gallery: false = newest upload first (the default), true = oldest first.
-- Run once in the Supabase SQL editor BEFORE deploying the code that reads it. Safe to re-run.
alter table public.galleries add column if not exists oldest_first boolean not null default false;
