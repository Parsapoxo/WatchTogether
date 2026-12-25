# Stage 1 subscription tests. Needs a fresh database with the stub and all migrations.
import json, os, psycopg2
DSN = os.environ.get("DSN", "dbname=wt")
def conn():
    c = psycopg2.connect(DSN); c.autocommit = True; return c
db = conn().cursor()
def admin(q, p=None):
    db.execute(q, p); return db.fetchall() if db.description else []
def run(uid, q, p=None, topic=None):
    c = conn(); cur = c.cursor()
    cur.execute("set role authenticated")
    cur.execute("select set_config('request.jwt.claim.sub', %s, false), set_config('realtime.topic', %s, false)", (uid, topic or ""))
    try:
        cur.execute(q, p); return (cur.fetchall() if cur.description else []), None
    except Exception as e:
        return None, str(e)
    finally:
        c.close()
passed = failed = 0
def check(name, ok):
    global passed, failed
    passed += bool(ok); failed += not ok
    print(("PASS " if ok else "FAIL ") + name)
def user(n):
    return admin("insert into auth.users(email, raw_user_meta_data) values (%s,%s) returning id::text",
                 (n.lower() + "@t.dev", json.dumps({"username": n})))[0][0]
A, B, C, D = (user(n) for n in ("Aaa", "Bbb", "Ccc", "Ddd"))
g = run(A, "select create_group()")[0][0][0]
gid = g["group_id"]
admin("insert into episode_sources values ('py-1','https://example.org/1.mp4')")
owner = lambda: admin("select owner_id::text from watch_groups where id=%s", (gid,))[0][0]
access = lambda u: run(u, "select has_access()")[0][0][0]
code = lambda: (admin("select code from group_invitations where group_id=%s and used_at is null", (gid,)) or [[None]])[0][0]
send = lambda u: run(u, "insert into realtime.messages(topic, extension) values (%s,'broadcast')", (f"g:{gid}:e:py-1",), f"g:{gid}:e:py-1")[1]
check("creator is owner", owner() == A)
check("no invitation without a plan", g["invite_code"] is None and code() is None)
check("no access, no video link, no sync", not access(A) and run(A, "select * from episode_sources")[0] == [] and send(A))
def subscribe(plan, cap, start="now()", end="now() + interval '30 days'"):
    admin(f"insert into subscriptions(group_id,plan_id,capacity,price_toman,kind,starts_at,ends_at) values (%s,%s,%s,1,'paid',{start},{end})", (gid, plan, cap))
subscribe("duo", 2)
check("subscription opens access, links, sync", access(A) and len(run(A, "select * from episode_sources")[0]) == 1 and not send(A))
check("invitation appears", code())
c1 = code()
check("second member joins", not run(B, "select join_group(%s)", (c1,))[1] and access(B))
check("duo refuses a third", run(C, "select join_group(%s)", (c1,))[1])
try:
    subscribe("duo", 2); check("overlap refused", False)
except psycopg2.errors.ExclusionViolation:
    check("overlap refused", True)
check("member cannot write subscriptions", run(B, "update subscriptions set ends_at = now() + interval '9 years'")[1])
check("member cannot change prices", run(B, "update plans set price_toman = 1")[1])
check("outsider sees nothing", run(D, "select * from subscriptions")[0] == [])
check("member cannot transfer", run(B, "select transfer_ownership('Aaa')")[1])
check("owner transfers", not run(A, "select transfer_ownership('bbb')")[1] and owner() == B)
check("owner leaving passes ownership", not run(B, "select leave_group()")[1] and owner() == A)
check("subscription survives", access(A))
admin("update subscriptions set starts_at = now() - interval '31 days', ends_at = now() - interval '1 second'")
check("expired: no access, no links, no sync", not access(A) and run(A, "select * from episode_sources")[0] == [] and send(A))
check("expired: nobody can join", run(C, "select join_group(%s)", (code(),))[1])
subscribe("squad", 4)
admin("update subscriptions set suspended_at = now() where ends_at > now()")
check("suspended: no access", not access(A))
run(A, "select leave_group()")
check("last member leaving deletes group, keeps subscription rows",
      admin("select count(*) from watch_groups where id=%s", (gid,))[0][0] == 0 and admin("select count(*) from subscriptions")[0][0] == 2)
print(f"{passed} passed, {failed} failed"); raise SystemExit(bool(failed))
