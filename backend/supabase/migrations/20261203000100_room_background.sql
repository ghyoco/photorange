alter table public.booth_rooms
  add column background text not null default 'plain'
  check (background in ('plain', 'valentine', 'christmas', 'halloween', 'kpop-idol'));
