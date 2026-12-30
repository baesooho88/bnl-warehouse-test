-- B/L마다 직원들이 남기는 코멘트. 엑셀 비고와 따로 저장해서 파일을 다시 올려도 남는다.
create table public.bl_comments (
  id bigint generated always as identity primary key,
  bl text not null check (char_length(bl) between 1 and 100),
  body text not null check (char_length(btrim(body)) between 1 and 500),
  author uuid references auth.users on delete set null, -- 계정을 지워도 코멘트와 이름은 남는다
  author_name text not null,
  created_at timestamptz not null default now()
);
create index on public.bl_comments (bl);
alter table public.bl_comments enable row level security;
create policy "직원·관리자 읽기" on public.bl_comments for select to authenticated using (public.app_role() in ('admin', 'staff'));
create policy "직원·관리자 추가" on public.bl_comments for insert to authenticated with check (public.app_role() in ('admin', 'staff') and author = auth.uid());
create policy "본인·관리자 삭제" on public.bl_comments for delete to authenticated using (author = auth.uid() or public.app_role() = 'admin');
-- 수정 정책은 두지 않는다: 지우고 다시 쓴다

-- 쓴 사람과 시각은 서버가 로그인한 계정으로 적는다(화면이 보낸 값은 무시)
create function public.stamp_bl_comment()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.author := auth.uid();
  new.created_at := now();
  new.body := btrim(new.body);
  new.author_name := case when public.app_role() = 'admin' then '관리자'
    else (select name from public.staff_accounts where user_id = auth.uid()) end; -- 지워진 계정이면 null이라 저장되지 않는다
  return new;
end
$$;
revoke execute on function public.stamp_bl_comment() from public, anon, authenticated;
create trigger stamp_bl_comment before insert on public.bl_comments
  for each row execute function public.stamp_bl_comment();
alter publication supabase_realtime add table public.bl_comments;
