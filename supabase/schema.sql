-- PaperBuild Supabase PostgreSQL Schema
-- Run this SQL in your Supabase Dashboard -> SQL Editor

create table if not exists public.projects (
  id text primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  slug text not null,
  root_file text not null default 'main.tex',
  engine text not null default 'pdflatex' check (engine in ('pdflatex', 'xelatex', 'lualatex')),
  drive_folder_id text,
  last_synced_at timestamptz,
  share_enabled boolean not null default false,
  share_token text unique,
  share_access text not null default 'public' check (share_access in ('public', 'authenticated')),
  share_allow_download boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.projects alter column owner_id set default auth.uid();

-- Safe idempotent migration for existing installations
alter table public.projects add column if not exists share_enabled boolean not null default false;
alter table public.projects add column if not exists share_token text;
alter table public.projects add column if not exists share_access text not null default 'public';
alter table public.projects add column if not exists share_allow_download boolean not null default true;

create unique index if not exists idx_projects_share_token
  on public.projects(share_token)
  where share_token is not null;

create index if not exists idx_projects_owner_updated
  on public.projects(owner_id, updated_at desc);

create table if not exists public.project_files (
  id text primary key,
  project_id text not null references public.projects(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  path text not null,
  kind text not null default 'text' check (kind in ('text', 'binary')),
  content text not null default '',
  sha256 text not null default '',
  size integer not null default 0,
  updated_at timestamptz not null default now(),
  unique (project_id, path)
);

alter table public.project_files alter column owner_id set default auth.uid();

create index if not exists idx_project_files_project
  on public.project_files(project_id);

create or replace function public.prevent_project_file_owner_change()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.owner_id is distinct from old.owner_id then
    raise exception 'Project file ownership cannot be changed.';
  end if;
  return new;
end;
$$;

drop trigger if exists prevent_project_file_owner_change on public.project_files;
create trigger prevent_project_file_owner_change
  before update on public.project_files
  for each row execute function public.prevent_project_file_owner_change();

-- Account-only project sharing. Recipients must already have a PaperBuild account.
create table if not exists public.project_shares (
  project_id text not null references public.projects(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  recipient_email text not null,
  owner_email text not null,
  owner_name text not null,
  permission text not null check (permission in ('viewer', 'editor')),
  created_at timestamptz not null default now(),
  primary key (project_id, recipient_id),
  check (owner_id <> recipient_id)
);

create index if not exists idx_project_shares_recipient
  on public.project_shares(recipient_id, created_at desc);

create index if not exists idx_project_shares_owner
  on public.project_shares(owner_id, project_id);

create or replace function public.can_access_project(p_project_id text, p_access text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.projects p
    where p.id = p_project_id
      and (
        p.owner_id = auth.uid()
        or exists (
          select 1
          from public.project_shares s
          where s.project_id = p.id
            and s.owner_id = p.owner_id
            and s.recipient_id = auth.uid()
            and (p_access = 'read' or s.permission = 'editor')
        )
      )
  );
$$;

create or replace function public.share_project_with_email(
  p_project_id text,
  p_email text,
  p_permission text
)
returns boolean
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_owner_email text;
  v_owner_name text;
  v_recipient_id uuid;
  v_recipient_email text;
  v_email text := lower(trim(p_email));
begin
  if auth.uid() is null then
    raise exception 'Sign in to share a project.';
  end if;

  if p_permission is null or p_permission not in ('viewer', 'editor') then
    raise exception 'Choose viewer or editor access.';
  end if;

  if not exists (
    select 1 from public.projects p
    where p.id = p_project_id and p.owner_id = auth.uid()
  ) then
    raise exception 'Only the project owner can manage sharing.';
  end if;

  select u.email,
         coalesce(
           nullif(u.raw_user_meta_data ->> 'full_name', ''),
           nullif(u.raw_user_meta_data ->> 'name', ''),
           u.email
         )
    into v_owner_email, v_owner_name
  from auth.users u
  where u.id = auth.uid();

  select u.id, u.email
    into v_recipient_id, v_recipient_email
  from auth.users u
  where lower(u.email) = v_email
    and u.email is not null
  limit 1;

  if v_recipient_id is null then
    raise exception 'No PaperBuild account exists for that email.';
  end if;

  if v_recipient_id = auth.uid() then
    raise exception 'You already own this project.';
  end if;

  insert into public.project_shares (
    project_id, owner_id, recipient_id, recipient_email,
    owner_email, owner_name, permission
  )
  values (
    p_project_id, auth.uid(), v_recipient_id, v_recipient_email,
    v_owner_email, coalesce(v_owner_name, v_owner_email), p_permission
  )
  on conflict (project_id, recipient_id) do update
    set recipient_email = excluded.recipient_email,
        owner_email = excluded.owner_email,
        owner_name = excluded.owner_name,
        permission = excluded.permission;

  return true;
end;
$$;

create or replace function public.remove_project_share(p_project_id text, p_email text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_deleted integer;
begin
  if auth.uid() is null then
    raise exception 'Sign in to manage project sharing.';
  end if;

  if not exists (
    select 1 from public.projects p
    where p.id = p_project_id and p.owner_id = auth.uid()
  ) then
    raise exception 'Only the project owner can manage sharing.';
  end if;

  delete from public.project_shares s
  where s.project_id = p_project_id
    and s.owner_id = auth.uid()
    and lower(s.recipient_email) = lower(trim(p_email));
  get diagnostics v_deleted = row_count;

  return v_deleted > 0;
end;
$$;

alter table public.project_shares enable row level security;
revoke all on table public.project_shares from public, anon, authenticated;
grant select on table public.project_shares to authenticated;

drop policy if exists "Users can view project shares they own or receive" on public.project_shares;
create policy "Users can view project shares they own or receive"
  on public.project_shares for select
  using (auth.uid() = owner_id or auth.uid() = recipient_id);

revoke all on function public.can_access_project(text, text) from public, anon;
grant execute on function public.can_access_project(text, text) to authenticated;
revoke all on function public.share_project_with_email(text, text, text) from public, anon;
grant execute on function public.share_project_with_email(text, text, text) to authenticated;
revoke all on function public.remove_project_share(text, text) from public, anon;
grant execute on function public.remove_project_share(text, text) to authenticated;

-- Row-Level Security (RLS)
alter table public.projects enable row level security;
alter table public.project_files enable row level security;

grant usage on schema public to authenticated;
grant select, insert, update, delete
  on table public.projects, public.project_files
  to authenticated;

-- service_role bypasses RLS but still needs table privileges; without these
-- every server-side read/write on projects/project_files fails with 42501.
grant usage on schema public to service_role;
grant select, insert, update, delete
  on table public.projects, public.project_files
  to service_role;
grant select on table public.project_shares to service_role;

drop policy if exists "Users can view their own projects" on public.projects;
drop policy if exists "Users can view projects shared with them" on public.projects;
create policy "Users can view projects shared with them"
  on public.projects for select
  using (public.can_access_project(id, 'read'));

drop policy if exists "Users can insert their own projects" on public.projects;
create policy "Users can insert their own projects"
  on public.projects for insert
  with check (auth.uid() = owner_id);

drop policy if exists "Users can update their own projects" on public.projects;
create policy "Users can update their own projects"
  on public.projects for update
  using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);

drop policy if exists "Users can delete their own projects" on public.projects;
create policy "Users can delete their own projects"
  on public.projects for delete
  using (auth.uid() = owner_id);

drop policy if exists "Users can view their own project files" on public.project_files;
drop policy if exists "Users can view files in projects shared with them" on public.project_files;
create policy "Users can view files in projects shared with them"
  on public.project_files for select
  using (public.can_access_project(project_id, 'read'));

drop policy if exists "Users can insert their own project files" on public.project_files;
drop policy if exists "Owners and editors can insert project files" on public.project_files;
create policy "Owners and editors can insert project files"
  on public.project_files for insert
  with check (public.can_access_project(project_id, 'edit'));

drop policy if exists "Users can update their own project files" on public.project_files;
drop policy if exists "Owners and editors can update project files" on public.project_files;
create policy "Owners and editors can update project files"
  on public.project_files for update
  using (public.can_access_project(project_id, 'edit'))
  with check (public.can_access_project(project_id, 'edit'));

drop policy if exists "Users can delete their own project files" on public.project_files;
drop policy if exists "Owners and editors can delete project files" on public.project_files;
create policy "Owners and editors can delete project files"
  on public.project_files for delete
  using (public.can_access_project(project_id, 'edit'));

-- Secure read-only shared project lookup by unguessable share_token
create or replace function public.get_shared_project(p_share_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_project public.projects%rowtype;
  v_files jsonb;
begin
  if p_share_token is null or length(trim(p_share_token)) < 8 then
    return jsonb_build_object('status', 'not_found');
  end if;

  select *
    into v_project
  from public.projects
  where share_token = trim(p_share_token)
    and share_enabled = true
  limit 1;

  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  if v_project.share_access = 'authenticated' and auth.uid() is null then
    return jsonb_build_object(
      'status', 'auth_required',
      'project', jsonb_build_object(
        'id', v_project.id,
        'name', v_project.name,
        'slug', v_project.slug,
        'rootFile', v_project.root_file,
        'engine', v_project.engine,
        'shareAccess', v_project.share_access,
        'allowDownload', v_project.share_allow_download,
        'updatedAt', (extract(epoch from v_project.updated_at) * 1000)::bigint
      )
    );
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'path', f.path,
        'kind', f.kind,
        'content', f.content,
        'size', f.size,
        'updatedAt', (extract(epoch from f.updated_at) * 1000)::bigint
      )
      order by f.path asc
    ),
    '[]'::jsonb
  )
  into v_files
  from public.project_files f
  where f.project_id = v_project.id;

  return jsonb_build_object(
    'status', 'ok',
    'project', jsonb_build_object(
      'id', v_project.id,
      'name', v_project.name,
      'slug', v_project.slug,
      'rootFile', v_project.root_file,
      'engine', v_project.engine,
      'shareAccess', v_project.share_access,
      'allowDownload', v_project.share_allow_download,
      'updatedAt', (extract(epoch from v_project.updated_at) * 1000)::bigint
    ),
    'files', v_files
  );
end;
$$;

grant execute on function public.get_shared_project(text) to anon, authenticated;

-- Server-only Google Drive OAuth credentials and short-lived authorization state.
create table if not exists public.drive_oauth_connections (
  supabase_user_id uuid primary key references auth.users(id) on delete cascade,
  refresh_token_ciphertext text not null,
  refresh_token_iv text not null,
  refresh_token_tag text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.drive_oauth_states (
  state_hash text primary key,
  supabase_user_id uuid not null references auth.users(id) on delete cascade,
  code_verifier text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.drive_oauth_connections enable row level security;
alter table public.drive_oauth_states enable row level security;

revoke all on table public.drive_oauth_connections, public.drive_oauth_states
  from public, anon, authenticated;
grant all on table public.drive_oauth_connections, public.drive_oauth_states
  to service_role;
