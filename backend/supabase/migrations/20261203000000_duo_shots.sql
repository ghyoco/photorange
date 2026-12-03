alter table public.booth_rooms
  add column shot_count smallint not null default 1 check (shot_count in (1, 4));
