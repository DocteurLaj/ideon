begin;
alter table public.projects add column is_public boolean not null default false;
create index projects_ocean_idx on public.projects (created_at desc, id) where is_public;

-- Only explicitly published presentations are exposed. Ownership and selections stay private.
create function public.ocean_projects(p_query text default '', p_category text default '', p_offset integer default 0, p_id uuid default null)
returns table(id uuid, name text, description text, category text, palette text, tagline text, logo_path text, created_at timestamptz, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
 select p.id, p.name, p.description, p.category, p.palette, p.tagline, p.logo_path, p.created_at, p.updated_at
 from public.projects p
 where p.is_public and (p_id is null or p.id = p_id)
 and (coalesce(p_category, '') = '' or p.category = p_category)
 and strpos(translate(lower(p.name || ' ' || p.description || ' ' || p.tagline), 'àâäéèêëîïôöùûüç', 'aaaeeeeiioouuuc'), translate(lower(left(trim(coalesce(p_query, '')), 200)), 'àâäéèêëîïôöùûüç', 'aaaeeeeiioouuuc')) > 0
 order by p.created_at desc, p.id limit 25 offset greatest(coalesce(p_offset, 0), 0);
$$;
revoke all on function public.ocean_projects(text,text,integer,uuid) from public;
grant execute on function public.ocean_projects(text,text,integer,uuid) to anon, authenticated;

create function public.ocean_resources(p_project_id uuid)
returns table(id uuid, title text, kind text, url text, storage_path text, mime_type text, size_bytes bigint)
language sql stable security definer set search_path = '' as $$
 select r.id, r.title, r.kind, r.url, r.storage_path, r.mime_type, r.size_bytes
 from public.project_resources r join public.projects p on p.id = r.project_id
 where p.is_public and p.id = p_project_id order by r.created_at, r.id;
$$;
revoke all on function public.ocean_resources(uuid) from public;
grant execute on function public.ocean_resources(uuid) to anon, authenticated;

-- Bucket stays private. Only assets attached to a currently public project are readable.
create function public.is_ocean_asset(object_path text) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.projects p where p.is_public and (
 p.logo_path = object_path or exists(select 1 from public.project_resources r where r.project_id = p.id and r.storage_path = object_path)));
$$;
revoke all on function public.is_ocean_asset(text) from public;
grant execute on function public.is_ocean_asset(text) to anon, authenticated;
create policy ideon_ocean_asset_read on storage.objects for select to anon, authenticated
using (bucket_id = 'project-assets' and public.is_ocean_asset(name));
commit;
