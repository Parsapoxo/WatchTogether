# Trial tests. Needs a fresh database with the stub and all migrations.
import json, os, threading, psycopg2
DSN = os.environ.get("DSN", "dbname=wt")
def conn():
    c = psycopg2.connect(DSN); c.autocommit = True; return c
db = conn().cursor()
def admin(q, p=None):
    db.execute(q, p); return db.fetchall() if db.description else []
def run(uid, q, p=None):
    c = conn(); cur = c.cursor()
    cur.execute("set role authenticated")
    cur.execute("select set_config('request.jwt.claim.sub', %s, false)", (uid,))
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
def user(n, email=None):
    u = admin("insert into auth.users(email, raw_user_meta_data) values (%s,%s) returning id::text",
              (n.lower() + "@t.dev", json.dumps({"username": n})))[0][0]
    if email: admin("insert into user_contacts values (%s,%s,now())", (u, email))
    return u
def group(u): return run(u, "select create_group()")[0][0][0]["group_id"]
trial = lambda u, plan="duo": run(u, "select start_trial(%s)", (plan,))[1]

A = user("Aaa", "a@x.com"); B = user("Bbb", "b@x.com"); N = user("Nnn")
gid = group(A); group(N)
check("unverified e-mail refused", "email_not_verified" in trial(N))
errors = []
ts = [threading.Thread(target=lambda: errors.append(trial(A))) for _ in range(8)]
[t.start() for t in ts]; [t.join() for t in ts]
check("8 simultaneous requests give one trial", errors.count(None) == 1 and admin("select count(*) from subscriptions")[0][0] == 1)
check("exactly three days", admin("select ends_at - starts_at = interval '3 days' from subscriptions")[0][0])
code = admin("select code from group_invitations where group_id=%s and used_at is null", (gid,))[0][0]
check("friend joins during the trial", not run(B, "select join_group(%s)", (code,))[1])
check("member cannot start a trial", "not_owner" in trial(B))
run(B, "select leave_group()"); group(B)
check("that friend cannot trial again", "trial_used" in trial(B))
run(A, "select leave_group()"); group(A)
check("same user, new group: refused", "trial_used" in trial(A))
admin("delete from auth.users where id=%s", (A,))
C = user("Ccc", "a@x.com"); group(C)
check("new account, same e-mail: refused", "trial_used" in trial(C))
check("trial records are not readable", run(C, "select * from trial_users")[1])
check("client cannot mark an e-mail verified", run(N, "insert into user_contacts values (auth.uid(),'n@x.com',now())")[1])
print(f"{passed} passed, {failed} failed"); raise SystemExit(bool(failed))
