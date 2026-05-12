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

-- Storage bucket for block attachments.
-- Prototype policy: public bucket + public upload/delete access.
-- This means anyone with your anon/publishable key can upload and delete files in this bucket.
-- For production, replace these policies with authenticated owner-based rules.
insert into storage.buckets (id, name, public)
values ('document-images', 'document-images', true)
on conflict (id) do update set public = true;

drop policy if exists "document images public select" on storage.objects;
create policy "document images public select"
on storage.objects for select
to public
using (bucket_id = 'document-images');

drop policy if exists "document images public insert" on storage.objects;
create policy "document images public insert"
on storage.objects for insert
to public
with check (bucket_id = 'document-images');

drop policy if exists "document images public update" on storage.objects;
create policy "document images public update"
on storage.objects for update
to public
using (bucket_id = 'document-images')
with check (bucket_id = 'document-images');

drop policy if exists "document images public delete" on storage.objects;
create policy "document images public delete"
on storage.objects for delete
to public
using (bucket_id = 'document-images');
