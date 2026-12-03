create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule('photorange-cleanup', '11 * * * *', $$
  delete from public.booth_limits where reset_at <= now();

  select net.http_post(
    url := rtrim(endpoint.decrypted_secret, '/') || '/api/cleanup',
    headers := jsonb_build_object('Authorization', 'Bearer ' || secret.decrypted_secret),
    timeout_milliseconds := 60000
  )
  from vault.decrypted_secrets as endpoint
  cross join vault.decrypted_secrets as secret
  where endpoint.name = 'photorange_url' and secret.name = 'photorange_cron_secret';
$$);
