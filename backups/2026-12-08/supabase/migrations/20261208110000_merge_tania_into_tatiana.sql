do $$
declare
  tatiana_id uuid;
  tania_id uuid;
  tania_auth_user_id uuid;
begin
  select id into tatiana_id from public.employees where lower(trim(display_name)) = 'tatiana' order by created_at limit 1;
  select id into tania_id from public.employees where lower(trim(display_name)) = 'tania' order by created_at limit 1;

  if tania_id is null then
    update public.employees set color = '#4ADE80' where id = tatiana_id;
    return;
  end if;

  if tatiana_id is null then
    update public.employees set display_name = 'Tatiana', color = '#4ADE80' where id = tania_id;
    return;
  end if;

  if exists (
    select 1
    from public.shifts tania_shift
    join public.shifts tatiana_shift
      on tatiana_shift.shift_date = tania_shift.shift_date
     and tatiana_shift.store_id = tania_shift.store_id
     and tatiana_shift.employee_id = tatiana_id
    where tania_shift.employee_id = tania_id
  ) then
    raise exception 'Tania and Tatiana have duplicate shifts in the same store and day; resolve them before merging.';
  end if;

  select auth_user_id into tania_auth_user_id from public.employees where id = tania_id;

  update public.shifts set employee_id = tatiana_id where employee_id = tania_id;

  insert into public.worker_credentials_private (employee_id, pin_salt, pin_hash, failed_attempts, locked_until, updated_at)
  select tatiana_id, pin_salt, pin_hash, failed_attempts, locked_until, updated_at
  from public.worker_credentials_private where employee_id = tania_id
  on conflict (employee_id) do nothing;

  if tania_auth_user_id is not null and not exists (
    select 1 from public.employees where id = tatiana_id and auth_user_id is not null
  ) then
    update public.employees set auth_user_id = null where id = tania_id;
    update public.employees set auth_user_id = tania_auth_user_id where id = tatiana_id;
  end if;

  update public.employees canonical
  set color = '#4ADE80',
      is_active = canonical.is_active or alias.is_active
  from public.employees alias
  where canonical.id = tatiana_id and alias.id = tania_id;

  delete from public.employees where id = tania_id;
end $$;
