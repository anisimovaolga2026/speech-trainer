-- Run once in Supabase SQL Editor, using a new dedicated project.
create table if not exists public.workspaces (
 user_id uuid primary key references auth.users(id) on delete cascade,
 data jsonb not null default '[]'::jsonb check (jsonb_typeof(data)='array'),
 revision bigint not null default 0 check (revision>=0)
);
alter table public.workspaces enable row level security;
revoke all on public.workspaces from anon;
grant select,insert,update,delete on public.workspaces to authenticated;
create policy "read own workspace" on public.workspaces for select to authenticated using ((select auth.uid())=user_id);
create policy "insert own workspace" on public.workspaces for insert to authenticated with check ((select auth.uid())=user_id);
create policy "update own workspace" on public.workspaces for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create policy "delete own workspace" on public.workspaces for delete to authenticated using ((select auth.uid())=user_id);
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values ('presentations','presentations',false,31457280,array['application/pdf']) on conflict (id) do update set public=false,file_size_limit=31457280,allowed_mime_types=array['application/pdf'];
create policy "read own pdf" on storage.objects for select to authenticated using (bucket_id='presentations' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "insert own pdf" on storage.objects for insert to authenticated with check (bucket_id='presentations' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "update own pdf" on storage.objects for update to authenticated using (bucket_id='presentations' and (storage.foldername(name))[1]=(select auth.uid())::text) with check (bucket_id='presentations' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "delete own pdf" on storage.objects for delete to authenticated using (bucket_id='presentations' and (storage.foldername(name))[1]=(select auth.uid())::text);
-- Only self-deletion, after all owned storage objects have been removed via Storage API.
create or replace function public.delete_my_account() returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if exists(select 1 from storage.objects where owner_id=auth.uid()::text or (bucket_id='presentations' and (storage.foldername(name))[1]=auth.uid()::text)) then raise exception 'Remove owned storage objects first'; end if;
 delete from auth.users where id=auth.uid();
end; $$;
revoke all on function public.delete_my_account() from public,anon;
grant execute on function public.delete_my_account() to authenticated;
