begin;

-- A company pick is shared by every signed-in Ideon account. It is separate
-- from a user's personal retained flag on projects.
create table public.company_picks (
  project_id uuid primary key references public.projects(id) on delete cascade,
  picked_at timestamptz not null default now()
);
create index company_picks_created_idx on public.company_picks (picked_at desc, project_id);

alter table public.company_picks enable row level security;
revoke all on public.company_picks from public, anon, authenticated;
grant select on public.company_picks to authenticated;
create policy company_picks_read_members on public.company_picks
  for select to authenticated using ((select auth.uid()) is not null);

create function public.set_company_pick(p_project_id uuid, p_is_picked boolean)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'Connexion requise.' using errcode = '42501';
  end if;
  if p_project_id is null or p_is_picked is null then
    raise exception 'Sélection invalide.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.projects p where p.id = p_project_id) then
    raise exception 'Ce projet n’existe plus.' using errcode = 'P0002';
  end if;
  if p_is_picked then
    if not exists (select 1 from public.projects p where p.id = p_project_id and p.is_public) then
      raise exception 'Seuls les projets publiés dans l’océan peuvent être repêchés.' using errcode = '42501';
    end if;
    insert into public.company_picks (project_id) values (p_project_id)
      on conflict (project_id) do nothing;
  else
    delete from public.company_picks where project_id = p_project_id;
  end if;
end;
$$;
revoke all on function public.set_company_pick(uuid, boolean) from public, anon;
grant execute on function public.set_company_pick(uuid, boolean) to authenticated;

create function public.company_picked_status(p_project_ids uuid[])
returns table(project_id uuid)
language sql stable security definer set search_path = '' as $$
  select cp.project_id
  from public.company_picks cp
  join public.projects p on p.id = cp.project_id
  where auth.uid() is not null
    and p.is_public
    and cp.project_id = any(coalesce(p_project_ids, array[]::uuid[]));
$$;
revoke all on function public.company_picked_status(uuid[]) from public, anon;
grant execute on function public.company_picked_status(uuid[]) to authenticated;

create function public.company_picked_projects(
  p_query text default '',
  p_category text default '',
  p_offset integer default 0
)
returns table(
  id uuid,
  name text,
  description text,
  category text,
  palette text,
  tagline text,
  logo_path text,
  created_at timestamptz,
  updated_at timestamptz,
  is_picked boolean
)
language sql stable security definer set search_path = '' as $$
  select p.id, p.name, p.description, p.category, p.palette, p.tagline,
         p.logo_path, p.created_at, p.updated_at, true
  from public.company_picks cp
  join public.projects p on p.id = cp.project_id
  where auth.uid() is not null
    and p.is_public
    and (coalesce(p_category, '') = '' or p.category = p_category)
    and strpos(
      translate(lower(p.name || ' ' || p.description || ' ' || p.tagline), 'àâäéèêëîïôöùûüç', 'aaaeeeeiioouuuc'),
      translate(lower(left(trim(coalesce(p_query, '')), 200)), 'àâäéèêëîïôöùûüç', 'aaaeeeeiioouuuc')
    ) > 0
  order by cp.picked_at desc, p.id
  limit 25 offset greatest(coalesce(p_offset, 0), 0);
$$;
revoke all on function public.company_picked_projects(text, text, integer) from public, anon;
grant execute on function public.company_picked_projects(text, text, integer) to authenticated;

create function public.ideon_clear_company_pick_when_private() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.is_public and not new.is_public then
    delete from public.company_picks where project_id = old.id;
  end if;
  return new;
end;
$$;
revoke all on function public.ideon_clear_company_pick_when_private() from public;
create trigger projects_clear_company_pick_when_private
  after update of is_public on public.projects
  for each row execute function public.ideon_clear_company_pick_when_private();

commit;
