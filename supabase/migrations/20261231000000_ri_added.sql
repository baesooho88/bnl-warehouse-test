-- 작업표에 없는 B/L을 직원이 재고에서 골라 오늘 RI에 직접 넣는다. 작업표를 다시 올려도 남는다.
alter table public.ri_items add column added boolean not null default false;

-- 작업표 올리기: 직접 넣은 줄은 두되, 새 작업표에 같은 B/L이 있으면 작업표 것으로 바꾼다
create or replace function public.replace_ri(base_date date, rows jsonb)
returns int
language plpgsql security definer set search_path = public as $$
#variable_conflict use_variable
declare n int;
begin
  if public.app_role() <> 'admin' then
    raise exception '관리자만 업로드할 수 있어요' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('ri_items'));
  delete from public.ri_items r where r.base_date = base_date
    and (not r.added or r.bl in (select x ->> 'bl' from jsonb_array_elements(rows) x));
  insert into public.ri_items (base_date, idx, bl, po, hull, qty_text, item, wms, pres_work, pres_report, box, ri_location, note)
  select x.base_date, x.idx, x.bl, x.po, x.hull, x.qty_text, x.item, x.wms, x.pres_work, x.pres_report, x.box, x.ri_location, x.note
  from jsonb_populate_recordset(null::public.ri_items, rows) x;
  get diagnostics n = row_count;
  return n;
end
$$;

-- 재고의 B/L을 오늘(한국 날짜) RI에 넣는다. 내용은 서버의 재고에서 가져온다. 오늘 화면에 이미 있으면 false
create function public.add_ri(bl text, boxes int)
returns boolean
language plpgsql security definer set search_path = public as $$
#variable_conflict use_variable
declare
  today date := (now() at time zone 'Asia/Seoul')::date;
  whole int;
begin
  if public.app_role() not in ('admin', 'staff') then
    raise exception '직원만 추가할 수 있어요' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('ri_items'));
  if exists (select 1 from public.ri_items r where r.base_date = today and r.bl = bl)
    or exists (select 1 from public.ri_work w where w.day = today and w.bl = bl) then return false; end if;
  select greatest(ceil(coalesce(sum(s.qty), 0)), 1)::int into whole from public.stock_items s where s.bl = bl having count(*) > 0;
  if whole is null then raise exception '재고에 없는 B/L이에요' using errcode = 'P0002'; end if;
  if boxes is null or boxes not between 1 and whole then raise exception '박스 수가 맞지 않아요' using errcode = '22023'; end if;
  insert into public.ri_items (base_date, idx, bl, po, hull, qty_text, item, wms, note, added)
  select today,
    -- 작업표 줄(0번부터)과 겹치지 않는 번호
    (select greatest(coalesce(max(r.idx), 0), 99999) + 1 from public.ri_items r where r.base_date = today),
    bl, string_agg(distinct s.po, ', '), string_agg(distinct s.project, ', '), format(E'전량[%s]\n중 %sBox', whole, boxes),
    string_agg(distinct s.item, ', '), string_agg(distinct s.location, E'\n'), string_agg(distinct s.note, ' / '), true
  from public.stock_items s where s.bl = bl;
  return true;
end
$$;
revoke execute on function public.add_ri(text, int) from public, anon;
grant execute on function public.add_ri(text, int) to authenticated;

-- 잘못 넣은 것 빼기: 직접 넣었고 그날부터 한 작업이 없는 것만. 뺐으면 true
create function public.remove_ri(base_date date, bl text)
returns boolean
language plpgsql security definer set search_path = public as $$
#variable_conflict use_variable
begin
  if public.app_role() not in ('admin', 'staff') then
    raise exception '직원만 뺄 수 있어요' using errcode = '42501';
  end if;
  delete from public.ri_items r where r.base_date = base_date and r.bl = bl and r.added
    and not exists (select 1 from public.ri_work w where w.bl = bl and w.day >= base_date);
  return found;
end
$$;
revoke execute on function public.remove_ri(date, text) from public, anon;
grant execute on function public.remove_ri(date, text) to authenticated;
