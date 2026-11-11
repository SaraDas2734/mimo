-- Run once in the Supabase SQL Editor. No service-role key is needed by mimo.
begin;
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text, email text, avatar text, created_at timestamptz not null default now()
);
create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 150),
  created_at timestamptz not null default now(), unique(id,user_id)
);
create table public.user_preferences (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  theme text not null default 'lavender' check(theme in ('default','matcha','rose','lavender','midnight','peach')),
  mode text not null default 'light' check(mode in ('light','dark')),
  updated_at timestamptz not null default now()
);
create table public.workspace_files (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  path text not null, storage_path text not null, digest text not null,
  created_at timestamptz not null default now(), primary key(user_id,path)
);
do $$
declare t text;
begin
  foreach t in array array['study_materials','ai_notes','study_plans','pyq_analyses','mock_exams',
     'mock_attempts','answer_evaluations','viva_sessions','chat_history'] loop
    execute format('create table public.%I (
      id uuid primary key default gen_random_uuid(),
      user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
      subject_id uuid,
      data jsonb not null default ''{}''::jsonb,
      created_at timestamptz not null default now(),
      foreign key(subject_id,user_id) references public.subjects(id,user_id) on delete cascade
    )', t);
    execute format('create index on public.%I(user_id,subject_id,created_at desc)',t);
  end loop;
  foreach t in array array['subjects','user_preferences','workspace_files','study_materials','ai_notes',
    'study_plans','pyq_analyses','mock_exams','mock_attempts','answer_evaluations','viva_sessions','chat_history'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('create policy own_data on public.%I for all to authenticated
      using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id)',t);
    execute format('revoke all on public.%I from anon',t);
    execute format('grant select,insert,update,delete on public.%I to authenticated',t);
  end loop;
end $$;
create index on public.subjects(user_id,created_at);
alter table public.profiles enable row level security;
create policy own_profile on public.profiles for all to authenticated
using ((select auth.uid())=id) with check ((select auth.uid())=id);
revoke all on public.profiles from anon;
grant select,insert,update,delete on public.profiles to authenticated;

create function public.create_student_profile() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.profiles(id,name,email,avatar) values
  (new.id,new.raw_user_meta_data->>'full_name',new.email,new.raw_user_meta_data->>'avatar_url');
  insert into public.user_preferences(user_id) values(new.id);
  return new;
end $$;
revoke all on function public.create_student_profile() from public;
create trigger on_student_signup after insert on auth.users
for each row execute function public.create_student_profile();
-- Include accounts created before this migration.
insert into public.profiles(id,name,email,avatar)
select id,raw_user_meta_data->>'full_name',email,raw_user_meta_data->>'avatar_url' from auth.users
on conflict do nothing;
insert into public.user_preferences(user_id) select id from auth.users on conflict do nothing;

insert into storage.buckets(id,name,public,file_size_limit)
values('mimo-documents','mimo-documents',false,20971520)
on conflict(id) do update set public=false,file_size_limit=20971520;
create policy mimo_private_files on storage.objects for all to authenticated
using (bucket_id='mimo-documents' and (storage.foldername(name))[1]=(select auth.uid())::text)
with check (bucket_id='mimo-documents' and (storage.foldername(name))[1]=(select auth.uid())::text);

-- SECURITY INVOKER retains the caller's RLS restrictions. This transaction
-- makes a completed AI request and its file manifest visible together.
create function public.commit_workspace(manifest jsonb, materials jsonb, history jsonb default null)
returns void language plpgsql security invoker set search_path='' as $$
declare item jsonb; kind text; owner_id uuid := auth.uid();
begin
  if owner_id is null then raise exception 'Authentication required'; end if;
  delete from public.workspace_files where user_id=owner_id;
  for item in select value from jsonb_array_elements(manifest) loop
    if split_part(item->>'storage_path','/',1) <> owner_id::text then
      raise exception 'Invalid storage owner';
    end if;
    insert into public.workspace_files(user_id,path,storage_path,digest)
    values(owner_id,item->>'path',item->>'storage_path',item->>'digest');
  end loop;
  delete from public.study_materials where user_id=owner_id;
  for item in select value from jsonb_array_elements(materials) loop
    insert into public.study_materials(id,user_id,subject_id,data)
    values((item->>'id')::uuid,owner_id,(item->>'subject_id')::uuid,item->'data');
  end loop;
  if history is not null then
    kind := history->>'kind';
    if kind not in ('ai_notes','study_plans','pyq_analyses','mock_exams','mock_attempts',
                   'answer_evaluations','viva_sessions','chat_history') then
      raise exception 'Invalid history kind';
    end if;
    execute format('insert into public.%I(user_id,subject_id,data) values($1,$2,$3)',kind)
    using owner_id,(history->>'subject_id')::uuid,history->'data';
  end if;
end $$;
revoke all on function public.commit_workspace(jsonb,jsonb,jsonb) from public,anon;
grant execute on function public.commit_workspace(jsonb,jsonb,jsonb) to authenticated;
create function public.delete_student_subject(subject uuid) returns void
language plpgsql security invoker set search_path='' as $$
begin
  delete from public.workspace_files where user_id=auth.uid() and path like subject::text || '/%';
  delete from public.subjects where user_id=auth.uid() and id=subject;
end $$;
revoke all on function public.delete_student_subject(uuid) from public,anon;
grant execute on function public.delete_student_subject(uuid) to authenticated;
commit;
