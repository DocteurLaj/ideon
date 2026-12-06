begin;

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  description text not null check (char_length(btrim(description)) between 1 and 10000),
  category text not null default 'Autre' check (category in ('Voyage','Alimentation','Éducation','Culture','Productivité','Communauté','Technologie','Autre')),
  palette text not null default 'sea' check (palette in ('sea','leaf','lavender','sky','sand','blue')),
  tagline text not null default '' check (char_length(tagline) <= 140),
  retained boolean not null default false,
  logo_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id),
  constraint project_logo_owned_path check (logo_path is null or (split_part(logo_path,'/',1) = owner_id::text and split_part(logo_path,'/',2) = id::text and split_part(logo_path,'/',3) <> ''))
);
create index projects_owner_created_idx on public.projects (owner_id, created_at desc);
create index projects_retained_idx on public.projects (owner_id, created_at desc) where retained;

create table public.project_resources (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  owner_id uuid not null default auth.uid(),
  title text not null check (char_length(btrim(title)) between 1 and 200),
  kind text not null check (kind in ('link','document')),
  url text,
  storage_path text,
  mime_type text,
  size_bytes bigint check (size_bytes between 1 and 10485760),
  created_at timestamptz not null default now(),
  foreign key (project_id, owner_id) references public.projects(id, owner_id) on delete cascade,
  constraint resource_shape check (
    (kind = 'link' and url is not null and url ~* '^https?://[^[:space:]]+$' and char_length(url) <= 2048 and storage_path is null and size_bytes is null and mime_type is null)
    or
    (kind = 'document' and url is null and storage_path is not null and size_bytes is not null and mime_type is not null and mime_type in ('application/pdf','text/plain','application/vnd.openxmlformats-officedocument.wordprocessingml.document')
      and split_part(storage_path,'/',1) = owner_id::text and split_part(storage_path,'/',2) = project_id::text and split_part(storage_path,'/',3) <> '')
  )
);
create index project_resources_project_idx on public.project_resources (project_id, owner_id);

create function public.ideon_touch_updated_at() returns trigger
language plpgsql set search_path = pg_catalog as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
revoke all on function public.ideon_touch_updated_at() from public;
create trigger projects_touch_updated_at before update on public.projects for each row execute function public.ideon_touch_updated_at();

alter table public.projects enable row level security;
alter table public.project_resources enable row level security;
revoke all on public.projects, public.project_resources from anon, authenticated;
grant select, insert, update, delete on public.projects, public.project_resources to authenticated;

create policy projects_read_own on public.projects for select to authenticated using (owner_id = (select auth.uid()));
create policy projects_insert_own on public.projects for insert to authenticated with check (owner_id = (select auth.uid()));
create policy projects_update_own on public.projects for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy projects_delete_own on public.projects for delete to authenticated using (owner_id = (select auth.uid()));
create policy resources_read_own on public.project_resources for select to authenticated using (owner_id = (select auth.uid()));
create policy resources_insert_own on public.project_resources for insert to authenticated with check (owner_id = (select auth.uid()));
create policy resources_update_own on public.project_resources for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy resources_delete_own on public.project_resources for delete to authenticated using (owner_id = (select auth.uid()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('project-assets','project-assets',false,10485760,array['image/png','image/jpeg','image/webp','application/pdf','text/plain','application/vnd.openxmlformats-officedocument.wordprocessingml.document']);
create policy ideon_assets_read_own on storage.objects for select to authenticated
using (bucket_id = 'project-assets' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy ideon_assets_insert_own on storage.objects for insert to authenticated
with check (bucket_id = 'project-assets' and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (select 1 from public.projects p where p.id::text = (storage.foldername(storage.objects.name))[2] and p.owner_id = (select auth.uid())));
create policy ideon_assets_delete_own on storage.objects for delete to authenticated
using (bucket_id = 'project-assets' and (storage.foldername(name))[1] = (select auth.uid())::text);
-- Files use immutable random paths. No UPDATE policy: replace by uploading a new object.

commit;
