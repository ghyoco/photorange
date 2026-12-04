alter table public.booth_rooms
  drop constraint booth_rooms_background_check,
  drop constraint booth_rooms_scene_background_check,
  add constraint booth_rooms_background_check
    check (background in ('plain', 'valentine', 'christmas', 'halloween', 'kpop-idol', 'custom')),
  add constraint booth_rooms_scene_background_check
    check (scene_background in ('plain', 'valentine', 'christmas', 'halloween', 'kpop-idol', 'custom')),
  add column left_ready_at bigint,
  add column right_ready_at bigint;

grant update (left_ready_at, right_ready_at) on public.booth_rooms to service_role;

create function public.booth_arm(room_id uuid, side text, stamp bigint, ready_ms integer, round_ms integer)
returns void
language sql
set search_path = ''
as $$
  update public.booth_rooms
  set left_ready_at = case
        when side = 'left' then
          case when coalesce(abs(left_ready_at - right_ready_at) < ready_ms, false)
            or left_ready_at is null or left_ready_at <= stamp - ready_ms then stamp
            else left_ready_at end
        when coalesce(abs(left_ready_at - right_ready_at) < ready_ms, false)
          or left_ready_at <= stamp - ready_ms then null
        else left_ready_at end,
      right_ready_at = case
        when side = 'right' then
          case when coalesce(abs(left_ready_at - right_ready_at) < ready_ms, false)
            or right_ready_at is null or right_ready_at <= stamp - ready_ms then stamp
            else right_ready_at end
        when coalesce(abs(left_ready_at - right_ready_at) < ready_ms, false)
          or right_ready_at <= stamp - ready_ms then null
        else right_ready_at end
  where id = room_id and side in ('left', 'right')
    and (not coalesce(abs(left_ready_at - right_ready_at) < ready_ms, false)
      or greatest(left_ready_at, right_ready_at) <= stamp - round_ms);
$$;

revoke all on function public.booth_arm(uuid, text, bigint, integer, integer) from public, anon, authenticated;
grant execute on function public.booth_arm(uuid, text, bigint, integer, integer) to service_role;
