-- Supabase schema for the Content Creator Editor prototype.
-- Run this in Supabase Dashboard > SQL Editor.

create extension if not exists pgcrypto;

create table if not exists public.content_documents (
  id uuid primary key default gen_random_uuid(),
  title text not null default 'Untitled',
  description text not null default '',
  content jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists content_documents_set_updated_at on public.content_documents;
create trigger content_documents_set_updated_at
before update on public.content_documents
for each row
execute function public.set_updated_at();

alter table public.content_documents enable row level security;

-- Prototype policies: allow your public anon key to create, read, and update documents.
-- For a real multi-user app, replace these with authenticated policies using auth.uid().
drop policy if exists "content documents anon select" on public.content_documents;
create policy "content documents anon select"
on public.content_documents for select
to anon
using (true);

drop policy if exists "content documents anon insert" on public.content_documents;
create policy "content documents anon insert"
on public.content_documents for insert
to anon
with check (true);

drop policy if exists "content documents anon update" on public.content_documents;
create policy "content documents anon update"
on public.content_documents for update
to anon
using (true)
with check (true);
