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

create table if not exists public.user_preferences (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  default_share_access text not null default 'public'
    check (default_share_access in ('public', 'authenticated')),
  updated_at timestamptz not null default now()
);

alter table public.user_preferences enable row level security;

drop policy if exists "Users can view their own preferences" on public.user_preferences;
create policy "Users can view their own preferences"
  on public.user_preferences for select
  using (auth.uid() = owner_id);

drop policy if exists "Users can insert their own preferences" on public.user_preferences;
create policy "Users can insert their own preferences"
  on public.user_preferences for insert
  with check (auth.uid() = owner_id);

drop policy if exists "Users can update their own preferences" on public.user_preferences;
create policy "Users can update their own preferences"
  on public.user_preferences for update
  using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);

drop policy if exists "Users can delete their own preferences" on public.user_preferences;
create policy "Users can delete their own preferences"
  on public.user_preferences for delete
  using (auth.uid() = owner_id);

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

create index if not exists idx_project_files_project
  on public.project_files(project_id);

-- Row-Level Security (RLS)
alter table public.projects enable row level security;
alter table public.project_files enable row level security;

grant usage on schema public to authenticated;
grant select, insert, update, delete
  on table public.projects, public.project_files, public.user_preferences
  to authenticated;

drop policy if exists "Users can view their own projects" on public.projects;
create policy "Users can view their own projects"
  on public.projects for select
  using (auth.uid() = owner_id);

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
create policy "Users can view their own project files"
  on public.project_files for select
  using (auth.uid() = owner_id);

drop policy if exists "Users can insert their own project files" on public.project_files;
create policy "Users can insert their own project files"
  on public.project_files for insert
  with check (auth.uid() = owner_id);

drop policy if exists "Users can update their own project files" on public.project_files;
create policy "Users can update their own project files"
  on public.project_files for update
  using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);

drop policy if exists "Users can delete their own project files" on public.project_files;
create policy "Users can delete their own project files"
  on public.project_files for delete
  using (auth.uid() = owner_id);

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
