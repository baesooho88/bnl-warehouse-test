-- 날짜별 RI 작업량. inspections는 누적 수만 있어서 '오늘 몇 박스 했는지'를 알 수 없다.
-- inspections가 바뀔 때마다 그날 늘고 준 만큼을 서버가 적는다(옛 화면이 열려 있는 휴대폰에서 저장해도 빠지지 않게).
create table public.ri_work (
  day date not null, -- 한국 날짜
  bl text not null,
  opened int not null default 0,
  inspected int not null default 0,
  repacked int not null default 0,
  no_repack int not null default 0, -- 그날 '재포장 없음'을 켰으면 1, 껐으면 -1
  primary key (day, bl)
);
alter table public.ri_work enable row level security;
create policy "직원·관리자 읽기" on public.ri_work for select to authenticated using (public.app_role() in ('admin', 'staff'));
-- 쓰기 정책은 두지 않는다: 아래 트리거로만 쓴다

create function public.log_ri_work()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  today date := (now() at time zone 'Asia/Seoul')::date;
  -- insert에서는 old가, delete에서는 new가 모두 null이다
  key text := coalesce(new.bl, old.bl);
  o int := coalesce(new.opened, 0) - coalesce(old.opened, 0);
  i int := coalesce(new.inspected, 0) - coalesce(old.inspected, 0);
  r int := coalesce(new.repacked, 0) - coalesce(old.repacked, 0);
  n int := coalesce(new.no_repack, false)::int - coalesce(old.no_repack, false)::int;
begin
  if o = 0 and i = 0 and r = 0 and n = 0 then return null; end if;
  insert into public.ri_work as w (day, bl, opened, inspected, repacked, no_repack) values (today, key, o, i, r, n)
  on conflict (day, bl) do update set
    opened = w.opened + o, inspected = w.inspected + i, repacked = w.repacked + r, no_repack = w.no_repack + n;
  -- 잘못 눌러 되돌린 것은 오늘 한 일이 아니다
  delete from public.ri_work w where w.day = today and w.bl = key and w.opened = 0 and w.inspected = 0 and w.repacked = 0 and w.no_repack = 0;
  return null;
end
$$;
revoke execute on function public.log_ri_work() from public, anon, authenticated;
create trigger log_ri_work after insert or update or delete on public.inspections
  for each row execute function public.log_ri_work();
