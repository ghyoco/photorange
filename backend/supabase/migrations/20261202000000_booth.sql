create table public.booth_rooms (
  id uuid primary key,
  left_hash text not null check (length(left_hash) = 64),
  right_hash text not null check (length(right_hash) = 64),
  expires_at timestamptz not null
);

create index booth_rooms_expiry on public.booth_rooms (expires_at);

create table public.booth_limits (
  key text primary key,
  hits integer not null,
  reset_at timestamptz not null
);

alter table public.booth_rooms enable row level security;
alter table public.booth_limits enable row level security;
revoke all on public.booth_rooms, public.booth_limits from anon, authenticated;
grant select, insert, delete on public.booth_rooms to service_role;
grant select, insert, update, delete on public.booth_limits to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('duo-photos', 'duo-photos', false, 2097152, array['image/jpeg']);

create function public.booth_allow(bucket_key text, max_hits integer, window_seconds integer)
returns boolean
language sql
set search_path = ''
as $$
  insert into public.booth_limits as limits (key, hits, reset_at)
  values (bucket_key, 1, now() + make_interval(secs => window_seconds))
  on conflict (key) do update
  set hits = case when limits.reset_at <= now() then 1 else least(limits.hits, max_hits) + 1 end,
    reset_at = case when limits.reset_at <= now() then excluded.reset_at else limits.reset_at end
  returning hits <= max_hits;
$$;

revoke all on function public.booth_allow(text, integer, integer) from public, anon, authenticated;
grant execute on function public.booth_allow(text, integer, integer) to service_role;
