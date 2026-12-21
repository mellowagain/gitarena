do
$$
    begin
        create type object_format as enum ('sha1', 'sha256');
    exception
        when duplicate_object then null;
    end
$$;

alter table if exists repositories add column if not exists format object_format not null default 'sha1'::object_format;
alter table if exists repositories alter column format drop default;

alter table commit_contributions alter column commit_sha type text;
