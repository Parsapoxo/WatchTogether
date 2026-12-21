# Security test suite for the group/RLS migrations. See supabase/tests/README.md
import psycopg2, threading, json, sys, os
DSN = "host=/tmp/pg port=5433 user=postgres dbname=wt"
results = []
def check(name, ok, detail=""):
    results.append((name, ok)); print(("PASS " if ok else "FAIL ") + name + (("  -> " + detail) if (detail and not ok) else ""))

def run(uid, sql, params=None, role="authenticated", topic=None):
    """Run one statement as a Supabase-style role/user in its own transaction. Returns (rows, error_message)."""
    c = psycopg2.connect(DSN); cur = c.cursor()
    try:
        cur.execute("set local role " + role)
        cur.execute("select set_config('request.jwt.claim.sub', %s, true)", (uid or "",))
        if topic: cur.execute("select set_config('realtime.topic', %s, true)", (topic,))
        cur.execute(sql, params)
        rows = cur.fetchall() if cur.description else []
        c.commit(); return rows, None
    except Exception as e:
        c.rollback(); return None, str(e).strip().split("\n")[0]
    finally: c.close()

def admin(sql, params=None):
    c = psycopg2.connect(DSN); c.autocommit = True; cur = c.cursor(); cur.execute(sql, params)
    r = cur.fetchall() if cur.description else []; c.close(); return r

admin("truncate auth.users cascade")
def signup(name, email=None, meta=None):
    email = email or (name.lower() + "@users.watchtogether.app")
    meta = meta if meta is not None else {"username": name}
    try:
        return admin("insert into auth.users(email, raw_user_meta_data) values (%s,%s) returning id::text", (email, json.dumps(meta)))[0][0]
    except Exception as e: return "ERR:" + str(e).split("\n")[0]

# ---------- accounts / usernames ----------
U = {n: signup(n) for n in ["Parsa", "Sobhan", "Akbar", "Friend", "Mallory", "Eve"]}
check("accounts created with profiles", all(len(v) == 36 for v in U.values()))
check("duplicate username differing only by case is rejected", signup("PARSA").startswith("ERR"))
check("invalid username rejected (space/too short)", signup("a b").startswith("ERR") and signup("ab").startswith("ERR"))
check("email/username mismatch rejected (cannot spoof a profile name)", signup("Zed", email="other@users.watchtogether.app").startswith("ERR"))
check("missing username metadata rejected", signup("Q", meta={}).startswith("ERR"))
rows,_ = run(U["Parsa"], "select username from profiles")
check("profile: only own row visible", rows == [("Parsa",)], str(rows))
rows,_ = run(U["Parsa"], "select count(*) from profiles where id <> auth.uid()")
check("profile: other users' rows invisible", rows == [(0,)])
_, err = run(U["Parsa"], "update profiles set username='Hacked'")
check("profile: cannot be updated from the client", err is not None)
_, err = run(None, "select * from profiles", role="anon")
check("anon cannot read profiles", err is not None)

# ---------- groups ----------
r, err = run(U["Parsa"], "select create_group()")
gA = r[0][0]["group_id"]; codeA = r[0][0]["invite_code"]
check("create group A returns group id + 8-char code", len(codeA) == 8 and err is None, str(err))
_, err = run(U["Parsa"], "select create_group()")
check("creating a second group is rejected", err and "already_in_group" in err, str(err))
_, err = run(U["Parsa"], "select join_group(%s)", (codeA,))
check("a member cannot join (another/own) group", err and "already_in_group" in err, str(err))
_, err = run(U["Sobhan"], "select join_group('ZZZZZZZZ')")
check("unknown code rejected", err and "invalid_code" in err, str(err))
_, err = run(None, "select join_group(%s)", (codeA,), role="anon")
check("anon cannot call join_group", err is not None)
r, err = run(U["Sobhan"], "select join_group(%s)", ("  " + codeA.lower() + " ",))
check("Sobhan joins A (code trimmed/case-insensitive)", err is None and r[0][0] == gA, str(err))
extra = [signup("Third"), signup("Fourth"), signup("Fifth")]
for u in extra[:2]:
    _, err = run(u, "select join_group(%s)", (codeA,))
    check("3rd/4th member joins with the same code", err is None, str(err))
_, err = run(extra[2], "select join_group(%s)", (codeA,))
check("a 5th member is told the group is full", err and "group_full" in err, str(err))
info = run(U["Parsa"], "select my_group_info()")[0][0][0]
check("four members and no open code once full", len(info["members"]) == 4 and info["invite_code"] is None, str(info))
run(extra[0], "select leave_group()")
code2 = run(U["Parsa"], "select my_group_info()")[0][0][0]["invite_code"]
_, err = run(extra[2], "select join_group(%s)", (code2,))
check("a seat freed by leaving can be taken", err is None, str(err))
run(extra[2], "select leave_group()"); run(extra[1], "select leave_group()")
r, err = run(U["Akbar"], "select create_group()")
gB = r[0][0]["group_id"]; codeB = r[0][0]["invite_code"]
r, err = run(U["Friend"], "select join_group(%s)", (codeB,))
check("Group B: Akbar + Friend", err is None and r[0][0] == gB)
_, err = run(U["Sobhan"], "select join_group(%s)", (codeB,))
check("user already in group A cannot join group B", err and ("already_in_group" in err or "invalid_code" in err), str(err))
r,_ = run(U["Mallory"], "select my_group_info()")
check("user without a group gets null group info", r == [(None,)], str(r))

# ---------- direct writes to membership are impossible ----------
for tbl, sql in [("group_members", "insert into group_members(user_id, group_id) values (auth.uid(), '%s')" % gA),
                 ("group_members(update)", "update group_members set group_id='%s'" % gB),
                 ("group_members(delete)", "delete from group_members"),
                 ("watch_groups", "insert into watch_groups default values"),
                 ("group_invitations", "insert into group_invitations(code,group_id) values ('AAAAAAAA','%s')" % gA)]:
    _, err = run(U["Mallory"], sql)
    check("client cannot write " + tbl, err is not None)
_, err = run(U["Sobhan"], "update group_members set group_id='%s' where user_id=auth.uid()" % gB)
check("member cannot move himself to another group via update", err is not None)

# ---------- progress isolation ----------
V = "py-1"
_, err = run(U["Parsa"], "insert into group_course_progress(group_id, video_id, fraction) values (%s,%s,0.40)", (gA, V))
check("A: Parsa saves 40%", err is None, str(err))
r,_ = run(U["Sobhan"], "select fraction from group_course_progress where video_id=%s", (V,))
check("A: Sobhan sees 40%", r == [(0.4,)], str(r))
_, err = run(U["Sobhan"], "insert into group_course_progress(group_id, video_id, fraction) values (%s,%s,0.55) on conflict (group_id, video_id) do update set fraction=excluded.fraction, updated_at=excluded.updated_at", (gA, V))
check("A: Sobhan raises to 55% (upsert)", err is None, str(err))
r,_ = run(U["Parsa"], "select fraction from group_course_progress where video_id=%s", (V,))
check("A: Parsa sees 55%", r == [(0.55,)], str(r))
run(U["Parsa"], "insert into group_course_progress(group_id, video_id, fraction) values (%s,%s,0.41) on conflict (group_id, video_id) do update set fraction=excluded.fraction", (gA, V))
r,_ = run(U["Sobhan"], "select fraction from group_course_progress where video_id=%s", (V,))
check("a stale lower value never lowers the group's progress", r == [(0.55,)], str(r))
r,_ = run(U["Akbar"], "select count(*) from group_course_progress")
check("B sees none of A's progress", r == [(0,)], str(r))
_, err = run(U["Akbar"], "insert into group_course_progress(group_id, video_id, fraction) values (%s,%s,1)", (gA, V))
check("B cannot write A's progress (insert)", err is not None)
_, err = run(U["Akbar"], "update group_course_progress set fraction=0 where group_id=%s", (gA,))
r,_ = run(U["Parsa"], "select fraction from group_course_progress where video_id=%s", (V,))
check("B cannot change A's progress (update)", r == [(0.55,)], str(r))
run(U["Akbar"], "insert into group_course_progress(group_id, video_id, fraction) values (%s,%s,0.10)", (gB, V))
r,_ = run(U["Friend"], "select fraction from group_course_progress where video_id=%s", (V,))
check("B has its own independent progress for the same episode", r == [(0.1,)], str(r))
_, err = run(U["Mallory"], "insert into group_course_progress(group_id, video_id, fraction) values (%s,%s,0.5)", (gA, V))
check("user without a group cannot write progress", err is not None)
_, err = run(U["Parsa"], "insert into group_course_progress(group_id, video_id, fraction) values (%s,'x',1.5)", (gA,))
check("fraction outside 0..1 rejected", err is not None)
_, err = run(None, "select * from group_course_progress", role="anon")
check("anon cannot read progress", err is not None)

# ---------- chat isolation ----------
_, err = run(U["Parsa"], "insert into chat_messages(group_id, video_id, sender_id, body) values (%s,%s,auth.uid(),'hi from Parsa')", (gA, V))
check("A: Parsa sends a message", err is None, str(err))
_, err = run(U["Sobhan"], "insert into chat_messages(group_id, video_id, sender_id, body) values (%s,%s,auth.uid(),'hi from Sobhan')", (gA, V))
r,_ = run(U["Parsa"], "select name, body, sender_id::text from chat_messages where video_id=%s order by id", (V,))
check("A: both messages visible to Parsa with server-set names and sender ids", [(a,b) for a,b,_ in r] == [("Parsa","hi from Parsa"),("Sobhan","hi from Sobhan")] and r[0][2]==U["Parsa"], str(r))
r,_ = run(U["Sobhan"], "select count(*) from chat_messages")
check("A: Sobhan sees both messages", r == [(2,)])
for who in ("Akbar", "Friend", "Mallory"):
    r,_ = run(U[who], "select count(*) from chat_messages")
    check("%s sees none of A's chat" % who, r == [(0,)], str(r))
_, err = run(U["Parsa"], "insert into chat_messages(group_id, video_id, sender_id, body) values (%s,%s,%s,'spoof')", (gA, V, U["Sobhan"]))
check("cannot send as someone else (sender_id spoof)", err is not None)
_, err = run(U["Akbar"], "insert into chat_messages(group_id, video_id, sender_id, body) values (%s,%s,auth.uid(),'intrusion')", (gA, V))
check("B cannot post into A's chat", err is not None)
_, err = run(U["Parsa"], "insert into chat_messages(group_id, video_id, sender_id, name, body) values (%s,%s,auth.uid(),'Admin','fake name')", (gA, V))
check("cannot choose the displayed name (column not writable)", err is not None)
_, err = run(U["Parsa"], "delete from chat_messages")
check("messages cannot be deleted from the client", err is not None)
_, err = run(U["Parsa"], "update chat_messages set body='x'")
check("messages cannot be edited from the client", err is not None)
_, err = run(None, "select * from chat_messages", role="anon")
check("anon cannot read chat", err is not None)
run(U["Akbar"], "insert into chat_messages(group_id, video_id, sender_id, body) values (%s,%s,auth.uid(),'B talks')", (gB, V))
r,_ = run(U["Friend"], "select body from chat_messages")
check("B has its own private chat for the same episode", r == [("B talks",)], str(r))
r,_ = run(U["Parsa"], "select count(*) from chat_messages")
check("A does not see B's chat", r == [(2,)], str(r))
for who in ("Mallory",):
    for tbl in ("watch_groups", "group_members", "group_invitations"):
        r,_ = run(U[who], "select count(*) from " + tbl)
        check("%s (no group) sees no rows in %s" % (who, tbl), r == [(0,)], str(r))
r,_ = run(U["Akbar"], "select count(*) from group_members")
check("Akbar only sees his own group's 2 members", r == [(2,)], str(r))

# ---------- realtime authorization (private channels) ----------
tA = "g:%s:e:%s" % (gA, V); tAl = "g:%s:lobby" % gA
for who, topic, expect in [("Parsa", tA, True), ("Sobhan", tA, True), ("Parsa", tAl, True),
                           ("Akbar", tA, False), ("Friend", tAl, False), ("Mallory", tA, False)]:
    _, err = run(U[who], "insert into realtime.messages(topic, extension, payload) values (%s,'broadcast','{}')", (topic,), topic=topic)
    check("realtime send %s on %s... allowed=%s" % (who, topic[:6], expect), (err is None) == expect, str(err))
    r, _ = run(U[who], "select count(*) from realtime.messages where topic=%s", (topic,), topic=topic)
    check("realtime receive %s on %s... allowed=%s" % (who, topic[:6], expect), (r is not None and r[0][0] > 0) == expect, str(r))
_, err = run(U["Parsa"], "insert into realtime.messages(topic, extension, payload) values (%s,'broadcast','{}')", ("g:%s:e:x" % gB,), topic="g:%s:e:x" % gB)
check("member of A cannot use B's topic", err is not None)
_, err = run(U["Parsa"], "insert into realtime.messages(topic, extension, payload) values ('lobby','broadcast','{}')", topic="lobby")
check("non-group topics (e.g. old public 'lobby') are denied on private channels", err is not None)

# ---------- concurrency ----------
r,_ = run(U["Parsa"], "select leave_group()")
check("A's data survives while one member is still in the group", admin("select count(*) from chat_messages where group_id=%s", (gA,)) == [(2,)] and admin("select count(*) from group_course_progress where group_id=%s", (gA,)) == [(1,)])
r,_ = run(U["Sobhan"], "select my_group_info()")
check("Sobhan (the remaining member) gets a fresh invite code", r[0][0]["invite_code"] is not None and len(r[0][0]["members"]) == 1, str(r))
r,_ = run(U["Parsa"], "select create_group()"); gC = r[0][0]["group_id"]; codeC = r[0][0]["invite_code"]
users = [signup("Racer%d" % i) for i in range(8)]
outcomes = []
def attempt(u):
    r, err = run(u, "select join_group(%s)", (codeC,)); outcomes.append((r, err))
ts = [threading.Thread(target=attempt, args=(u,)) for u in users]
[t.start() for t in ts]; [t.join() for t in ts]
ok = [o for o in outcomes if o[1] is None]
check("8 simultaneous joins with the same code: exactly three succeed", len(ok) == 3, str(outcomes))
check("group still has exactly 4 members after the race", admin("select count(*) from group_members where group_id=%s", (gC,)) == [(4,)])
try:
    admin("insert into group_members(user_id, group_id) values (%s,%s)", (U["Mallory"], gC)); full = False
except Exception as e: full = "group_full" in str(e)
check("trigger blocks a 5th member even on a direct (superuser) insert", full)

# ---------- leaving ----------
r,_ = run(U["Akbar"], "select leave_group()")
r,_ = run(U["Akbar"], "select my_group_info()")
check("after leaving, Akbar has no group", r == [(None,)])
info,_ = run(U["Friend"], "select my_group_info()")
check("remaining member of B gets a fresh invite code after the friend leaves", info[0][0]["invite_code"] and len(info[0][0]["members"]) == 1, str(info))
r,err = run(U["Mallory"], "select join_group(%s)", (info[0][0]["invite_code"],))
check("a new person can join the half-empty group with the fresh code", err is None, str(err))
run(U["Friend"], "select leave_group()"); run(U["Mallory"], "select leave_group()")
check("when everyone left, the group and its data are removed", admin("select count(*) from watch_groups where id=%s", (gB,)) == [(0,)] and admin("select count(*) from chat_messages where group_id=%s", (gB,)) == [(0,)])
run(U["Sobhan"], "select leave_group()")
check("A is removed (with its data) only when its last member leaves", admin("select count(*) from watch_groups where id=%s", (gA,)) == [(0,)] and admin("select count(*) from chat_messages where group_id=%s", (gA,)) == [(0,)])
check("group C (the race group) was not affected by those removals", admin("select count(*) from watch_groups where id=%s", (gC,)) == [(1,)])

# ---------- legacy tables ----------
r,_ = run(None, "select count(*) from messages", role="anon")
check("(before the lock) legacy tables still work for the live site", r == [(1,)], str(r))
c = psycopg2.connect(DSN); c.autocommit = True; c.cursor().execute(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "manual", "lock_legacy_tables.sql")).read()); c.close()
_, err = run(None, "select * from messages", role="anon")
check("(after lock_legacy_tables.sql) anon cannot read old chat", err is not None)
_, err = run(U["Parsa"], "select * from progress")
check("(after lock) signed-in users cannot read old progress", err is not None)
check("legacy data is still there (not deleted)", admin("select count(*) from messages") == [(1,)] and admin("select count(*) from progress") == [(2,)])
check("backups hold the legacy rows", admin("select count(*) from backup_messages_20261219") == [(1,)] and admin("select count(*) from backup_progress_20261219") == [(2,)])
_, err = run(U["Parsa"], "select * from backup_messages_20261219")
check("backups are not readable through the API", err is not None)

bad = [n for n, ok in results if not ok]
print("\n%d checks, %d failed" % (len(results), len(bad)))
sys.exit(1 if bad else 0)
