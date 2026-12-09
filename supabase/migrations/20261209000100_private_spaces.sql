begin;

-- ---------------------------------------------------------------------------
-- 1. Description enrichie
-- Le texte brut (description) reste la source pour la recherche et les cartes ;
-- description_doc contient le document mis en forme (JSON de l’éditeur).
-- ---------------------------------------------------------------------------
alter table public.projects add column description_doc jsonb
  constraint project_description_doc_shape check (
    description_doc is null
    or (jsonb_typeof(description_doc) = 'object' and pg_column_size(description_doc) <= 500000)
  );

-- ---------------------------------------------------------------------------
-- 2. Espaces privés
-- ---------------------------------------------------------------------------
create table public.spaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  logo_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint space_logo_path check (
    logo_path is null
    or (split_part(logo_path, '/', 1) = 'spaces' and split_part(logo_path, '/', 2) = id::text and split_part(logo_path, '/', 3) <> '')
  )
);
create index spaces_owner_idx on public.spaces (owner_id);
create trigger spaces_touch_updated_at before update on public.spaces
  for each row execute function public.ideon_touch_updated_at();

create table public.space_members (
  space_id uuid not null references public.spaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'editor', 'contributor', 'viewer')),
  can_add boolean not null default false,
  can_edit boolean not null default false,
  can_retain boolean not null default false,
  can_pick boolean not null default false,
  can_publish boolean not null default false,
  can_manage boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (space_id, user_id),
  constraint space_owner_has_every_right check (
    role <> 'owner' or (can_add and can_edit and can_retain and can_pick and can_publish and can_manage)
  )
);
create index space_members_user_idx on public.space_members (user_id);
create unique index space_members_one_owner on public.space_members (space_id) where role = 'owner';

create table public.space_invitations (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces(id) on delete cascade,
  email text not null check (
    email = lower(btrim(email)) and char_length(email) between 3 and 320 and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
  ),
  role text not null check (role in ('admin', 'editor', 'contributor', 'viewer')),
  can_add boolean not null default false,
  can_edit boolean not null default false,
  can_retain boolean not null default false,
  can_pick boolean not null default false,
  can_publish boolean not null default false,
  can_manage boolean not null default false,
  invited_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  unique (space_id, email)
);
create index space_invitations_email_idx on public.space_invitations (email);

alter table public.projects add column space_id uuid references public.spaces(id) on delete cascade;
create index projects_space_created_idx on public.projects (space_id, created_at desc) where space_id is not null;

alter table public.project_resources
  add column created_by uuid default auth.uid() references auth.users(id) on delete set null;

create table public.space_picks (
  space_id uuid not null references public.spaces(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  picked_by uuid default auth.uid() references auth.users(id) on delete set null,
  picked_at timestamptz not null default now(),
  primary key (space_id, project_id)
);
create index space_picks_project_idx on public.space_picks (project_id);
create index space_picks_space_idx on public.space_picks (space_id, picked_at desc);

-- ---------------------------------------------------------------------------
-- 3. Fonctions de droits (security definer, search_path vide)
-- ---------------------------------------------------------------------------
create function public.ideon_space_can(p_space_id uuid, p_right text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case p_right
      when 'member' then true
      when 'owner' then m.role = 'owner'
      when 'add' then m.can_add
      when 'edit' then m.can_edit
      when 'retain' then m.can_retain
      when 'pick' then m.can_pick
      when 'publish' then m.can_publish
      when 'manage' then m.can_manage
      else false
    end
    from public.space_members m
    where m.space_id = p_space_id and m.user_id = (select auth.uid())
  ), false);
$$;

create function public.ideon_can_read_project(p_project_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.projects p
    where p.id = p_project_id and (
      (p.space_id is null and p.owner_id = (select auth.uid()))
      or (p.space_id is not null and public.ideon_space_can(p.space_id, 'member'))
    )
  );
$$;

create function public.ideon_can_edit_project(p_project_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.projects p
    where p.id = p_project_id and (
      (p.space_id is null and p.owner_id = (select auth.uid()))
      or (p.space_id is not null and (
        public.ideon_space_can(p.space_id, 'edit')
        or (p.owner_id = (select auth.uid()) and public.ideon_space_can(p.space_id, 'member'))
      ))
    )
  );
$$;

create function public.ideon_project_is_public(p_project_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.projects p where p.id = p_project_id and p.is_public);
$$;

-- Chemins du bucket : <owner>/<project>/<fichier>, <owner>/<project>/inline/<fichier>,
-- spaces/<space>/<fichier>.
create function public.ideon_storage_access(object_path text, p_write boolean) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when (string_to_array(object_path, '/'))[1] = 'spaces' then exists (
      select 1 from public.spaces s
      where s.id::text = (string_to_array(object_path, '/'))[2]
        and public.ideon_space_can(s.id, case when p_write then 'manage' else 'member' end)
    )
    else exists (
      select 1 from public.projects p
      where p.owner_id::text = (string_to_array(object_path, '/'))[1]
        and p.id::text = (string_to_array(object_path, '/'))[2]
        and case when p_write then public.ideon_can_edit_project(p.id) else public.ideon_can_read_project(p.id) end
    )
  end;
$$;

revoke all on function public.ideon_space_can(uuid, text) from public;
revoke all on function public.ideon_can_read_project(uuid) from public;
revoke all on function public.ideon_can_edit_project(uuid) from public;
revoke all on function public.ideon_project_is_public(uuid) from public;
revoke all on function public.ideon_storage_access(text, boolean) from public;
grant execute on function public.ideon_space_can(uuid, text) to authenticated;
grant execute on function public.ideon_can_read_project(uuid) to authenticated;
grant execute on function public.ideon_can_edit_project(uuid) to authenticated;
grant execute on function public.ideon_project_is_public(uuid) to authenticated;
grant execute on function public.ideon_storage_access(text, boolean) to authenticated;

-- Le créateur devient automatiquement propriétaire avec tous les droits.
create function public.ideon_add_space_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.space_members (space_id, user_id, role, can_add, can_edit, can_retain, can_pick, can_publish, can_manage)
  values (new.id, new.owner_id, 'owner', true, true, true, true, true, true);
  return new;
end;
$$;
revoke all on function public.ideon_add_space_owner() from public;
create trigger spaces_add_owner after insert on public.spaces
  for each row execute function public.ideon_add_space_owner();

-- Contrôle fin des modifications d’un projet d’espace selon les droits du membre.
create function public.ideon_guard_project_update() returns trigger
language plpgsql set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    return new;
  end if;
  if new.owner_id is distinct from old.owner_id then
    raise exception 'L’auteur d’un projet ne peut pas changer.' using errcode = '42501';
  end if;
  if new.space_id is distinct from old.space_id then
    if old.owner_id <> me then
      raise exception 'Seul l’auteur peut déplacer ce projet.' using errcode = '42501';
    end if;
    if new.space_id is not null and not public.ideon_space_can(new.space_id, 'add') then
      raise exception 'Vous ne pouvez pas ajouter de projet dans cet espace.' using errcode = '42501';
    end if;
    -- « Retenu » n’a pas le même sens dans la bibliothèque et dans un espace.
    new.retained := false;
    return new;
  end if;
  if new.space_id is null then
    return new;
  end if;
  if (new.name, new.description, new.description_doc, new.category, new.palette, new.tagline, new.logo_path)
     is distinct from (old.name, old.description, old.description_doc, old.category, old.palette, old.tagline, old.logo_path)
     and not (public.ideon_space_can(new.space_id, 'edit') or old.owner_id = me) then
    raise exception 'Vous n’avez pas le droit de modifier ce projet.' using errcode = '42501';
  end if;
  if new.retained is distinct from old.retained and not public.ideon_space_can(new.space_id, 'retain') then
    raise exception 'Vous n’avez pas le droit de retenir des projets dans cet espace.' using errcode = '42501';
  end if;
  if new.is_public is distinct from old.is_public and not public.ideon_space_can(new.space_id, 'publish') then
    raise exception 'Vous n’avez pas le droit de publier les projets de cet espace.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.ideon_guard_project_update() from public;
create trigger projects_guard_update before update on public.projects
  for each row execute function public.ideon_guard_project_update();

-- Une ressource appartient toujours à l’auteur du projet, même ajoutée par un collaborateur.
create function public.ideon_resource_defaults() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.owner_id := coalesce((select p.owner_id from public.projects p where p.id = new.project_id), new.owner_id);
  new.created_by := (select auth.uid());
  return new;
end;
$$;
revoke all on function public.ideon_resource_defaults() from public;
create trigger project_resources_defaults before insert on public.project_resources
  for each row execute function public.ideon_resource_defaults();

-- ---------------------------------------------------------------------------
-- 4. Règles d’accès
-- ---------------------------------------------------------------------------
drop policy projects_read_own on public.projects;
drop policy projects_insert_own on public.projects;
drop policy projects_update_own on public.projects;
drop policy projects_delete_own on public.projects;
create policy projects_read on public.projects for select to authenticated using (
  (space_id is null and owner_id = (select auth.uid()))
  or (space_id is not null and public.ideon_space_can(space_id, 'member'))
);
create policy projects_insert on public.projects for insert to authenticated with check (
  owner_id = (select auth.uid()) and (space_id is null or public.ideon_space_can(space_id, 'add'))
);
create policy projects_update on public.projects for update to authenticated using (
  (space_id is null and owner_id = (select auth.uid()))
  or (space_id is not null and public.ideon_space_can(space_id, 'member'))
) with check (
  (space_id is null and owner_id = (select auth.uid()))
  or (space_id is not null and public.ideon_space_can(space_id, 'member'))
);
create policy projects_delete on public.projects for delete to authenticated using (
  (space_id is null and owner_id = (select auth.uid()))
  or (space_id is not null and (
    public.ideon_space_can(space_id, 'edit')
    or (owner_id = (select auth.uid()) and public.ideon_space_can(space_id, 'member'))
  ))
);

drop policy resources_read_own on public.project_resources;
drop policy resources_insert_own on public.project_resources;
drop policy resources_update_own on public.project_resources;
drop policy resources_delete_own on public.project_resources;
create policy resources_read on public.project_resources for select to authenticated
  using (public.ideon_can_read_project(project_id));
create policy resources_insert on public.project_resources for insert to authenticated
  with check (public.ideon_can_edit_project(project_id));
create policy resources_update on public.project_resources for update to authenticated
  using (public.ideon_can_edit_project(project_id)) with check (public.ideon_can_edit_project(project_id));
create policy resources_delete on public.project_resources for delete to authenticated
  using (public.ideon_can_edit_project(project_id));

alter table public.spaces enable row level security;
alter table public.space_members enable row level security;
alter table public.space_invitations enable row level security;
alter table public.space_picks enable row level security;
revoke all on public.spaces, public.space_members, public.space_invitations, public.space_picks from public, anon, authenticated;
grant select, insert, delete on public.spaces to authenticated;
grant update (name, logo_path) on public.spaces to authenticated;
grant select, delete on public.space_members to authenticated;
grant update (role, can_add, can_edit, can_retain, can_pick, can_publish, can_manage) on public.space_members to authenticated;
grant select, insert, delete on public.space_invitations to authenticated;
grant select, delete on public.space_picks to authenticated;
grant insert (space_id, project_id) on public.space_picks to authenticated;

create policy spaces_read on public.spaces for select to authenticated
  using (owner_id = (select auth.uid()) or public.ideon_space_can(id, 'member'));
create policy spaces_insert on public.spaces for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy spaces_update on public.spaces for update to authenticated
  using (public.ideon_space_can(id, 'manage')) with check (public.ideon_space_can(id, 'manage'));
create policy spaces_delete on public.spaces for delete to authenticated
  using (owner_id = (select auth.uid()));

create policy space_members_read on public.space_members for select to authenticated
  using (public.ideon_space_can(space_id, 'member'));
create policy space_members_update on public.space_members for update to authenticated
  using (role <> 'owner' and public.ideon_space_can(space_id, 'manage'))
  with check (role <> 'owner' and public.ideon_space_can(space_id, 'manage'));
create policy space_members_delete on public.space_members for delete to authenticated
  using (role <> 'owner' and (user_id = (select auth.uid()) or public.ideon_space_can(space_id, 'manage')));

create policy space_invitations_read on public.space_invitations for select to authenticated
  using (public.ideon_space_can(space_id, 'manage') or email = lower(coalesce(auth.jwt() ->> 'email', '')));
create policy space_invitations_insert on public.space_invitations for insert to authenticated
  with check (invited_by = (select auth.uid()) and public.ideon_space_can(space_id, 'manage'));
create policy space_invitations_delete on public.space_invitations for delete to authenticated
  using (public.ideon_space_can(space_id, 'manage') or email = lower(coalesce(auth.jwt() ->> 'email', '')));

create policy space_picks_read on public.space_picks for select to authenticated
  using (public.ideon_space_can(space_id, 'member'));
create policy space_picks_insert on public.space_picks for insert to authenticated
  with check (picked_by = (select auth.uid()) and public.ideon_space_can(space_id, 'pick') and public.ideon_project_is_public(project_id));
create policy space_picks_delete on public.space_picks for delete to authenticated
  using (public.ideon_space_can(space_id, 'pick'));

-- Stockage : les membres lisent les fichiers de leurs espaces, les éditeurs y écrivent.
drop policy ideon_assets_read_own on storage.objects;
drop policy ideon_assets_insert_own on storage.objects;
drop policy ideon_assets_delete_own on storage.objects;
create policy ideon_assets_read on storage.objects for select to authenticated using (
  bucket_id = 'project-assets' and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or public.ideon_storage_access(name, false)
  )
);
create policy ideon_assets_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'project-assets' and public.ideon_storage_access(name, true)
);
create policy ideon_assets_delete on storage.objects for delete to authenticated using (
  bucket_id = 'project-assets' and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or public.ideon_storage_access(name, true)
  )
);

-- Les images insérées dans la description d’un projet public sont publiques elles aussi.
create or replace function public.is_ocean_asset(object_path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.projects p
    where p.is_public and (
      p.logo_path = object_path
      or exists (select 1 from public.project_resources r where r.project_id = p.id and r.storage_path = object_path)
      or (
        (string_to_array(object_path, '/'))[1] = p.owner_id::text
        and (string_to_array(object_path, '/'))[2] = p.id::text
        and (string_to_array(object_path, '/'))[3] = 'inline'
        and coalesce((string_to_array(object_path, '/'))[4], '') <> ''
      )
    )
  );
$$;

-- ---------------------------------------------------------------------------
-- 5. Fonctions de l’application
-- ---------------------------------------------------------------------------
drop function public.ocean_projects(text, text, integer, uuid);
create function public.ocean_projects(p_query text default '', p_category text default '', p_offset integer default 0, p_id uuid default null)
returns table(id uuid, name text, description text, description_doc jsonb, category text, palette text, tagline text, logo_path text, created_at timestamptz, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id, p.name, p.description, p.description_doc, p.category, p.palette, p.tagline, p.logo_path, p.created_at, p.updated_at
  from public.projects p
  where p.is_public and (p_id is null or p.id = p_id)
    and (coalesce(p_category, '') = '' or p.category = p_category)
    and strpos(
      translate(lower(p.name || ' ' || p.description || ' ' || p.tagline), 'àâäéèêëîïôöùûüç', 'aaaeeeeiioouuuc'),
      translate(lower(left(trim(coalesce(p_query, '')), 200)), 'àâäéèêëîïôöùûüç', 'aaaeeeeiioouuuc')
    ) > 0
  order by p.created_at desc, p.id
  limit 25 offset greatest(coalesce(p_offset, 0), 0);
$$;
revoke all on function public.ocean_projects(text, text, integer, uuid) from public;
grant execute on function public.ocean_projects(text, text, integer, uuid) to anon, authenticated;

create function public.space_picked_projects(p_space_id uuid, p_query text default '', p_category text default '', p_offset integer default 0)
returns table(id uuid, name text, description text, description_doc jsonb, category text, palette text, tagline text, logo_path text, created_at timestamptz, updated_at timestamptz, picked_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id, p.name, p.description, p.description_doc, p.category, p.palette, p.tagline, p.logo_path, p.created_at, p.updated_at, sp.picked_at
  from public.space_picks sp
  join public.projects p on p.id = sp.project_id
  where sp.space_id = p_space_id
    and public.ideon_space_can(p_space_id, 'member')
    and p.is_public
    and (coalesce(p_category, '') = '' or p.category = p_category)
    and strpos(
      translate(lower(p.name || ' ' || p.description || ' ' || p.tagline), 'àâäéèêëîïôöùûüç', 'aaaeeeeiioouuuc'),
      translate(lower(left(trim(coalesce(p_query, '')), 200)), 'àâäéèêëîïôöùûüç', 'aaaeeeeiioouuuc')
    ) > 0
  order by sp.picked_at desc, p.id
  limit 25 offset greatest(coalesce(p_offset, 0), 0);
$$;
revoke all on function public.space_picked_projects(uuid, text, text, integer) from public, anon;
grant execute on function public.space_picked_projects(uuid, text, text, integer) to authenticated;

create function public.space_member_list(p_space_id uuid)
returns table(user_id uuid, email text, role text, can_add boolean, can_edit boolean, can_retain boolean, can_pick boolean, can_publish boolean, can_manage boolean, joined_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.user_id, u.email::text, m.role, m.can_add, m.can_edit, m.can_retain, m.can_pick, m.can_publish, m.can_manage, m.joined_at
  from public.space_members m
  join auth.users u on u.id = m.user_id
  where m.space_id = p_space_id and public.ideon_space_can(p_space_id, 'member')
  order by (m.role = 'owner') desc, m.joined_at, u.email;
$$;
revoke all on function public.space_member_list(uuid) from public, anon;
grant execute on function public.space_member_list(uuid) to authenticated;

create function public.my_space_invitations()
returns table(id uuid, space_id uuid, space_name text, role text, invited_by_email text, created_at timestamptz, expires_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select i.id, i.space_id, s.name, i.role, u.email::text, i.created_at, i.expires_at
  from public.space_invitations i
  join public.spaces s on s.id = i.space_id
  left join auth.users u on u.id = i.invited_by
  where (select auth.uid()) is not null
    and i.email = lower(coalesce(auth.jwt() ->> 'email', ''))
    and i.expires_at > now()
    and not exists (select 1 from public.space_members m where m.space_id = i.space_id and m.user_id = (select auth.uid()))
  order by i.created_at desc;
$$;
revoke all on function public.my_space_invitations() from public, anon;
grant execute on function public.my_space_invitations() to authenticated;

create function public.accept_space_invitation(p_invitation_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  my_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  inv public.space_invitations;
begin
  if me is null then
    raise exception 'Connexion requise.' using errcode = '42501';
  end if;
  select * into inv from public.space_invitations i where i.id = p_invitation_id;
  if not found or inv.email <> my_email then
    raise exception 'Cette invitation n’existe plus ou concerne une autre adresse e-mail.' using errcode = 'P0002';
  end if;
  if inv.expires_at <= now() then
    raise exception 'Cette invitation a expiré. Demandez-en une nouvelle.' using errcode = '22023';
  end if;
  insert into public.space_members (space_id, user_id, role, can_add, can_edit, can_retain, can_pick, can_publish, can_manage)
  values (inv.space_id, me, inv.role, inv.can_add, inv.can_edit, inv.can_retain, inv.can_pick, inv.can_publish, inv.can_manage)
  on conflict (space_id, user_id) do nothing;
  delete from public.space_invitations where id = inv.id;
  return inv.space_id;
end;
$$;
revoke all on function public.accept_space_invitation(uuid) from public, anon;
grant execute on function public.accept_space_invitation(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Repêcher : la sélection globale devient une sélection par espace privé
-- ---------------------------------------------------------------------------
drop trigger if exists projects_clear_company_pick_when_private on public.projects;
drop function if exists public.ideon_clear_company_pick_when_private();
drop function if exists public.company_picked_projects(text, text, integer);
drop function if exists public.company_picked_status(uuid[]);
drop function if exists public.set_company_pick(uuid, boolean);
drop table if exists public.company_picks;

create function public.ideon_clear_space_picks_when_private() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.is_public and not new.is_public then
    delete from public.space_picks where project_id = old.id;
  end if;
  return new;
end;
$$;
revoke all on function public.ideon_clear_space_picks_when_private() from public;
create trigger projects_clear_space_picks_when_private
  after update of is_public on public.projects
  for each row execute function public.ideon_clear_space_picks_when_private();

commit;
