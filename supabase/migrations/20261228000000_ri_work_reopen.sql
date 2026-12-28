-- 전에 끝낸 RI를 오늘 되돌렸다가 다시 완료하면 오늘 실적으로 남긴다.
-- 전에는 늘고 준 수를 그냥 더해서(-34 + 34 = 0) 오늘 기록이 지워지고 원래 작업표 날짜로 돌아갔다.
-- 이제 되돌리기는 오늘 한 만큼까지만 뺀다. 전날까지의 실적은 그대로 둔다.
alter table public.ri_work add column reopened boolean not null default false; -- 전날까지 한 것을 그날 되돌림: 0박스여도 그날 화면에 남긴다

create or replace function public.log_ri_work()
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
  insert into public.ri_work as w (day, bl, opened, inspected, repacked, no_repack, reopened)
  values (today, key, greatest(o, 0), greatest(i, 0), greatest(r, 0), greatest(n, 0), least(o, i, r, n) < 0)
  on conflict (day, bl) do update set
    opened = greatest(w.opened + o, 0), inspected = greatest(w.inspected + i, 0),
    repacked = greatest(w.repacked + r, 0), no_repack = greatest(w.no_repack + n, 0),
    reopened = w.reopened or least(w.opened + o, w.inspected + i, w.repacked + r, w.no_repack + n) < 0;
  -- 오늘 잘못 눌러 되돌린 것은 오늘 한 일이 아니다
  delete from public.ri_work w where w.day = today and w.bl = key and not w.reopened
    and w.opened = 0 and w.inspected = 0 and w.repacked = 0 and w.no_repack = 0;
  return null;
end
$$;

-- 이미 음수로 적힌 것: '되돌리기'는 재포장을 0으로 만들므로 지금 재포장 수가 그 뒤에 다시 한 수다
update public.ri_work w set
  opened = greatest(w.opened, 0), inspected = greatest(w.inspected, 0), no_repack = greatest(w.no_repack, 0),
  repacked = case when w.repacked < 0 then coalesce((select x.repacked from public.inspections x where x.bl = w.bl), 0) else w.repacked end,
  reopened = true
where w.day >= '2026-12-28' and least(w.opened, w.inspected, w.repacked, w.no_repack) < 0;

-- 이미 0이 되어 지워진 것: 그날 완료됐는데 그날 기록이 없으면 되돌렸다가 다시 완료한 건이다
insert into public.ri_work (day, bl, repacked, no_repack, reopened)
select (x.done_at at time zone 'Asia/Seoul')::date, x.bl, x.repacked, x.no_repack::int, true
from public.inspections x
where x.done_at >= '2026-12-28 00:00+09'
on conflict (day, bl) do nothing;
