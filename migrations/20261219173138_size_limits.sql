insert into settings (key, value, type)
values ('git.max_push_size_mb', '2000', 'int')
on conflict do nothing;
