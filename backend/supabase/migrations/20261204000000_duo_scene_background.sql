alter table public.booth_rooms
  add column scene_background text
  check (scene_background in ('plain', 'valentine', 'christmas', 'halloween', 'kpop-idol'));

update storage.buckets
set allowed_mime_types = array['image/jpeg', 'image/png']
where id = 'duo-photos';
