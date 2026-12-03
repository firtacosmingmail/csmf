-- demo_objects
-- Depends on: 00_extensions_and_functions.sql
--
-- Backing store for the demo Objects API (apps/supabase/functions/demo/), a
-- re-implementation of restful-api.dev. Two tiers in one table: public rows
-- have neither owner nor collection and are readable/writable by anyone;
-- private rows have both and are scoped to their owner by RLS. The
-- tier_consistent constraint is what keeps a row from being half of each.
create table demo_objects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  data jsonb not null default '{}'::jsonb,
  collection_name text,
  owner_id uuid references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint demo_objects_name_length
    check (char_length(name) between 1 and 200),
  constraint demo_objects_data_is_object
    check (jsonb_typeof(data) = 'object'),
  constraint demo_objects_data_size
    check (octet_length(data::text) <= 16384),
  constraint demo_objects_collection_name_format
    check (collection_name is null or collection_name ~ '^[a-zA-Z0-9_-]{1,64}$'),
  constraint demo_objects_tier_consistent
    check ((collection_name is null and owner_id is null)
           or (collection_name is not null and owner_id is not null))
);

create index demo_objects_public_created_at_idx
  on demo_objects (created_at desc) where owner_id is null;

create index demo_objects_owner_collection_idx
  on demo_objects (owner_id, collection_name, created_at desc);

create trigger demo_objects_set_updated_at
  before update on demo_objects
  for each row
  execute function set_updated_at();

alter table demo_objects enable row level security;

-- Public tier: anyone, but only rows that have no owner. The insert policy
-- also pins collection_name to null so an anonymous caller cannot write into
-- the private namespace.
create policy "public tier read demo_objects" on demo_objects for select
  to anon, authenticated using (owner_id is null);
create policy "public tier insert demo_objects" on demo_objects for insert
  to anon, authenticated with check (owner_id is null and collection_name is null);
create policy "public tier update demo_objects" on demo_objects for update
  to anon, authenticated using (owner_id is null) with check (owner_id is null);
create policy "public tier delete demo_objects" on demo_objects for delete
  to anon, authenticated using (owner_id is null);

-- Private tier: the owner, and only the owner. Deliberately not the
-- `to authenticated using (true)` admin shape the blog's tables use — scoping
-- by auth.uid() keeps this correct if a second user ever exists.
create policy "owner read demo_objects" on demo_objects for select
  to authenticated using (owner_id = auth.uid());
create policy "owner insert demo_objects" on demo_objects for insert
  to authenticated with check (owner_id = auth.uid() and collection_name is not null);
create policy "owner update demo_objects" on demo_objects for update
  to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "owner delete demo_objects" on demo_objects for delete
  to authenticated using (owner_id = auth.uid());
