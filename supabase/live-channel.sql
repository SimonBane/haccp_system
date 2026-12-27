-- Run once per Supabase project. Not a migration: local Postgres has no Realtime.
-- No insert policy on purpose: browsers may listen, never send.
create policy "people listen to their own live channel"
on realtime.messages for select to authenticated
using (
  realtime.messages.extension = 'broadcast'
  and (select realtime.topic()) = 'user:' || (select auth.jwt() ->> 'sub')
);
