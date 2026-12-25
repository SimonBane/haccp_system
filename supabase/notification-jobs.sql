-- Run once per Supabase project, after the API with /internal/notifications/send is deployed.
-- Needs a vault secret named cron_secret, equal to the API's CRON_SECRET.
-- Replace <API_URL> first.
create extension if not exists pg_cron with schema pg_catalog;
-- pg_net can't be moved to another schema later.
create extension if not exists pg_net with schema extensions;

select cron.schedule('send-due-notifications', '* * * * *', $$
  select net.http_get(
    url := '<API_URL>/internal/notifications/send',
    headers := jsonb_build_object(
      'Authorization',
      'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    timeout_milliseconds := 60000
  );
$$);

-- pg_cron keeps every run forever.
select cron.schedule('trim-cron-history', '0 3 * * *', $$
  delete from cron.job_run_details where end_time < now() - interval '7 days';
$$);
