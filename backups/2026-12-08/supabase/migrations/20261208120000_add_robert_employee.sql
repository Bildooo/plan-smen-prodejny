insert into public.employees (display_name, color)
select 'Robert', '#bfdbfe'
where not exists (
  select 1 from public.employees where lower(trim(display_name)) = 'robert'
);
