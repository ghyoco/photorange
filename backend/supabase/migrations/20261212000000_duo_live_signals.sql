create table public.booth_live_signals (
  room uuid not null references public.booth_rooms(id) on delete cascade,
  role text not null check (role in ('left', 'right')),
  payload jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (room, role)
);

alter table public.booth_live_signals enable row level security;
revoke all on table public.booth_live_signals from public, anon, authenticated;
grant select, insert, update on table public.booth_live_signals to service_role;
