drop table if exists public.legacy_documents;
drop table if exists public.data_migration_runs;
alter table public.profiles drop column if exists legacy_uid;
alter table public.profiles drop column if exists profile_data;
