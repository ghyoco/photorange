alter table public.booth_rooms
  drop constraint booth_rooms_background_check,
  drop constraint booth_rooms_scene_background_check,
  add constraint booth_rooms_background_check check (
    background in (
      'plain', 'valentine', 'christmas', 'halloween', 'kpop-idol', 'custom',
      'christmas-nordic-storybook', 'valentine-coquette-postcard', 'y2k-chrome-pop',
      'retro-analog-film', 'botanical-herbarium', 'birthday-riso-party'
    )
  ),
  add constraint booth_rooms_scene_background_check check (
    scene_background in (
      'plain', 'valentine', 'christmas', 'halloween', 'kpop-idol', 'custom',
      'christmas-nordic-storybook', 'valentine-coquette-postcard', 'y2k-chrome-pop',
      'retro-analog-film', 'botanical-herbarium', 'birthday-riso-party'
    )
  );
