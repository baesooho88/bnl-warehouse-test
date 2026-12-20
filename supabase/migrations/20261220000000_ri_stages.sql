-- RI 3단계: 박스해체 → 검사 → 재포장. B/L마다 단계별로 끝낸 박스 수를 둔다.
-- done_at은 이제 '재포장까지 모두 끝난 때'이고, 진행 중이면 null.
alter table public.inspections
  alter column done_at drop not null,
  add column total int not null default 1,        -- 이번 RI 대상 박스 수('전량[5] 중 3Box'의 3)
  add column opened int not null default 0,
  add column inspected int not null default 0,
  add column repacked int not null default 0,
  add column no_repack boolean not null default false; -- 재포장이 필요 없는 건

-- 지금까지의 완료 표시는 세 단계 모두 끝난 것으로 옮긴다
update public.inspections i set total = t.n, opened = t.n, inspected = t.n, repacked = t.n
from (
  select i2.bl, greatest(coalesce(max(substring(r.qty_text from '\]\D*(\d+)')::int), 1), 1) as n
  from public.inspections i2 left join public.ri_items r on r.bl = i2.bl
  group by i2.bl
) t where t.bl = i.bl;

alter table public.inspections add constraint inspections_steps
  check (total >= 1 and repacked between 0 and inspected and inspected <= opened and opened <= total);
