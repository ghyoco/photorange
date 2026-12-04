create policy "read authorized Photorange broadcast"
on realtime.messages
for select
to authenticated
using (
  extension = 'broadcast'
  and (select realtime.topic()) like 'photorange:%'
  and (select auth.jwt() ->> 'photorange_topic') = (select realtime.topic())
);

create function public.booth_notify(room_id uuid, change text)
returns void
language sql
set search_path = ''
as $$
  select realtime.send('{}'::jsonb, change, 'photorange:' || room_id::text, true)
  where change in ('photo', 'timing');
$$;

revoke all on function public.booth_notify(uuid, text) from public, anon, authenticated;
grant execute on function public.booth_notify(uuid, text) to service_role;
