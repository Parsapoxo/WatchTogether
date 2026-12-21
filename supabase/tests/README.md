# Database tests

These tests run the real migrations in `supabase/migrations/` against a throw-away local
PostgreSQL that has small stand-ins for Supabase's `auth` and `realtime` schemas
(`stub_supabase.sql`), then act as different users and check what row level security allows.

They cover: group isolation (progress, chat, Realtime topics), shared progress inside a group,
private chat, the two-member limit (including 8 simultaneous joins), one-time invitation codes,
one-group-per-user, direct-write attempts, leaving a group, and the legacy-table lock.

Not covered: Supabase Auth itself and the real Realtime server (they only exist on Supabase).

```
createdb wt && psql -d wt -f supabase/tests/stub_supabase.sql
for f in supabase/migrations/*.sql; do psql -v ON_ERROR_STOP=1 -d wt -f $f; done
pip install psycopg2-binary
# edit DSN at the top of rls_test.py if needed, then:
python3 supabase/tests/rls_test.py      # needs a fresh database (it resets the accounts)
python3 supabase/tests/dashboard_test.py # group dashboard: notes, activity, invitations, pictures
```
