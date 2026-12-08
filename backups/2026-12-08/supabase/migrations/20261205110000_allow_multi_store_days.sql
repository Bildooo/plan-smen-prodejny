alter table public.shifts drop constraint if exists shifts_employee_date_unique;
alter table public.shifts drop constraint if exists shifts_employee_store_date_unique;
alter table public.shifts add constraint shifts_employee_store_date_unique
  unique (employee_id, shift_date, store_id);
