# Security tests for the group dashboard migration (20261220000000_group_dashboard.sql).
# Run after rls_test.py's setup (see README.md). This file starts from a clean set of accounts.
import psycopg2, json, sys
DSN = "host=/tmp/pg port=5433 user=postgres dbname=wt"
results = []
def check(name, ok, detail=""):
    results.append((name, ok)); print(("PASS " if ok else "FAIL ") + name + (("  -> " + detail) if (detail and not ok) else ""))

def run(uid, sql, params=None, role="authenticated"):
    c = psycopg2.connect(DSN); cur = c.cursor()
    try:
        cur.execute("set local role " + role)
        cur.execute("select set_config('request.jwt.claim.sub', %s, true)", (uid or "",))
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
admin("truncate storage.objects")
def signup(name):
    return admin("insert into auth.users(email, raw_user_meta_data) values (%s,%s) returning id::text",
                 (name.lower() + "@users.watchtogether.app", json.dumps({"username": name})))[0][0]
U = {n: signup(n) for n in ["Parsa", "Sobhan", "Akbar", "Friend", "Loner"]}
V = "py-1"

# ---------- groups: A = Parsa + Sobhan, B = Akbar + Friend ----------
gA = run(U["Parsa"], "select create_group()")[0][0][0]["group_id"]
infoA = run(U["Parsa"], "select group_dashboard()")[0][0][0]
check("dashboard works right after create_group", infoA["group_id"] == gA and len(infoA["members"]) == 1 and infoA["invite_code"])
check("a brand new group has no name and no avatar", infoA["name"] is None and infoA["avatar_path"] is None)
run(U["Sobhan"], "select join_group(%s)", (infoA["invite_code"],))
gB = run(U["Akbar"], "select create_group()")[0][0][0]["group_id"]
cB = run(U["Akbar"], "select group_dashboard()")[0][0][0]["invite_code"]
run(U["Friend"], "select join_group(%s)", (cB,))
r, _ = run(U["Loner"], "select group_dashboard()")
check("a user without a group gets null from group_dashboard", r == [(None,)], str(r))
_, err = run(None, "select group_dashboard()", role="anon")
check("anon cannot call group_dashboard", err is not None)

d = run(U["Sobhan"], "select group_dashboard()")[0][0][0]
names = sorted(m["username"] for m in d["members"])
check("both members see the same two usernames", names == ["Parsa", "Sobhan"], str(names))
check("is_me is true only for the caller", [m["is_me"] for m in d["members"] if m["username"] == "Sobhan"] == [True])
check("invite code stays open while seats are free", bool(d["invite_code"]))
check("dashboard of A does not leak group B", all(m["username"] in ("Parsa", "Sobhan") for m in d["members"]))

# ---------- rename ----------
_, err = run(U["Sobhan"], "select rename_group(%s)", ("Night Owls",))
check("a member can rename the group", err is None, str(err))
check("the other member sees the new name", run(U["Parsa"], "select group_dashboard()->>'name'")[0] == [("Night Owls",)])
check("group B name untouched", run(U["Akbar"], "select group_dashboard()->>'name'")[0] == [(None,)])
_, err = run(U["Loner"], "select rename_group('x')")
check("a user without a group cannot rename", err is not None)
_, err = run(U["Parsa"], "select rename_group(%s)", ("x" * 41,))
check("a name over 40 characters is refused", err is not None)
run(U["Parsa"], "select rename_group(%s)", ("   ",))
check("a blank name resets to the default (null)", run(U["Parsa"], "select group_dashboard()->>'name'")[0] == [(None,)])
_, err = run(U["Akbar"], "update watch_groups set name='hack' where id=%s", (gA,))
r = admin("select name from watch_groups where id=%s", (gA,))
check("direct update of a group row from the client changes nothing", r == [(None,)], str(r) + str(err))

# ---------- avatars (database side) ----------
pa = f"users/{U['Parsa']}/a.webp"
_, err = run(U["Parsa"], "select set_my_avatar(%s)", (pa,))
check("a user can set their own avatar path", err is None, str(err))
check("the friend sees the avatar path", [m["avatar_path"] for m in run(U["Sobhan"], "select group_dashboard()")[0][0][0]["members"] if m["username"] == "Parsa"] == [pa])
_, err = run(U["Sobhan"], "select set_my_avatar(%s)", (pa,))
check("cannot point your avatar at someone else's folder", err is not None)
_, err = run(U["Parsa"], "select set_my_avatar(%s)", ("users/../x",))
check("malformed avatar path refused", err is not None)
_, err = run(U["Akbar"], "select set_group_avatar(%s)", (f"groups/{gA}/g.webp",))
check("cannot set another group's avatar", err is not None)
_, err = run(U["Parsa"], "select set_group_avatar(%s)", (f"groups/{gA}/g.webp",))
check("a member can set the group avatar", err is None, str(err))
_, err = run(U["Parsa"], "update profiles set avatar_path=%s where id=%s", (f"users/{U['Sobhan']}/z.webp", U["Sobhan"]))
check("no direct writes to profiles", err is not None)

# ---------- avatar storage policies ----------
def put(uid, path): return run(uid, "insert into storage.objects(bucket_id, name, owner) values ('avatars', %s, auth.uid())", (path,))[1]
check("own user folder upload allowed", put(U["Parsa"], f"users/{U['Parsa']}/a.webp") is None)
check("uploading into someone else's user folder is blocked", put(U["Parsa"], f"users/{U['Sobhan']}/a.webp") is not None)
check("group folder upload allowed for a member", put(U["Sobhan"], f"groups/{gA}/g.webp") is None)
check("group folder of another group is blocked", put(U["Akbar"], f"groups/{gA}/g.webp") is not None)
check("a user without a group cannot upload to a group folder", put(U["Loner"], f"groups/{gA}/g.webp") is not None)
check("writing outside users/ and groups/ is blocked", put(U["Parsa"], "other/x.webp") is not None)
vis = lambda uid: sorted(x[0] for x in run(uid, "select name from storage.objects")[0])
check("the friend can read your avatar file", f"users/{U['Parsa']}/a.webp" in vis(U["Sobhan"]))
check("members can read the group avatar", f"groups/{gA}/g.webp" in vis(U["Parsa"]))
check("other groups cannot read either file", vis(U["Akbar"]) == [] and vis(U["Loner"]) == [], str(vis(U["Akbar"])))
r, _ = run(U["Akbar"], "delete from storage.objects where name like 'users/%' returning name")
check("other groups cannot delete the files", r == [] and len(admin("select 1 from storage.objects")) == 2)
bucket = admin("select public, file_size_limit, allowed_mime_types from storage.buckets where id='avatars'")[0]
check("avatar bucket is private, 1 MB, images only", bucket[0] is False and bucket[1] == 1048576 and set(bucket[2]) == {"image/webp", "image/jpeg", "image/png"}, str(bucket))

# ---------- invitations ----------
more = [signup("Extra1"), signup("Extra2")]
for u in more:
    run(u, "select join_group(%s)", (run(U["Akbar"], "select group_dashboard()->>'invite_code'")[0][0][0],))
newCode = run(U["Akbar"], "select regenerate_invitation()")[1]
check("regenerate is refused while the group is full", newCode is not None and "group_full" in newCode, str(newCode))
for u in more: run(u, "select leave_group()")
run(U["Friend"], "select leave_group()")
c1 = run(U["Akbar"], "select group_dashboard()->>'invite_code'")[0][0][0]
check("after a friend leaves the remaining member has a code", c1 is not None)
c2 = run(U["Akbar"], "select regenerate_invitation()")[0][0][0]
check("regenerate gives a different code", c2 != c1 and len(c2) == 8)
check("only one open code exists afterwards", admin("select count(*) from group_invitations where group_id=%s and used_at is null", (gB,)) == [(1,)])
_, err = run(U["Loner"], "select join_group(%s)", (c1,))
check("the old code no longer works", err is not None and "invalid_code" in err, str(err))
run(U["Akbar"], "select revoke_invitation()")
check("revoke removes the open code", run(U["Akbar"], "select group_dashboard()->>'invite_code'")[0] == [(None,)])
_, err = run(U["Loner"], "select join_group(%s)", (c2,))
check("a revoked code cannot be used", err is not None, str(err))
c3 = run(U["Akbar"], "select regenerate_invitation()")[0][0][0]
_, err = run(U["Loner"], "select join_group(%s)", (c3,))
check("a fresh code works after revoke + regenerate", err is None, str(err))
_, err = run(U["Friend"], "select regenerate_invitation()")
check("someone without a group cannot regenerate", err is not None)
_, err = run(U["Friend"], "insert into group_invitations(code, group_id) values ('ABCDEFGH', %s)", (gB,))
check("no direct writes to invitations", err is not None)
check("group size is still capped at two", len(admin("select 1 from group_members where group_id=%s", (gB,))) == 2)

# ---------- notes ----------
def note(uid, gid, title, body="x"): return run(uid, "insert into group_notes(group_id, author_id, title, body) values (%s,%s,%s,%s) returning id::text", (gid, uid, title, body))
r, err = note(U["Parsa"], gA, "  Plan for Friday ", "chapter 3")
nid = r[0][0] if r else None
check("a member can create a note", nid is not None, str(err))
row = admin("select author_name, title from group_notes where id=%s", (nid,))[0]
check("author name comes from the profile and the title is trimmed", row == ("Parsa", "Plan for Friday"), str(row))
check("the friend sees the note", run(U["Sobhan"], "select count(*) from group_notes")[0] == [(1,)])
check("another group sees no notes", run(U["Akbar"], "select count(*) from group_notes")[0] == [(0,)] and run(U["Loner"], "select count(*) from group_notes")[0] == [(0,)])
_, err = note(U["Akbar"], gA, "intruder")
check("cannot add a note to another group", err is not None)
_, err2 = run(U["Sobhan"], "insert into group_notes(group_id, author_id, title) values (%s,%s,'spoof')", (gA, U["Parsa"]))
check("cannot add a note as someone else", err2 is not None)
_, err = note(U["Parsa"], gA, "   ")
check("blank title refused", err is not None)
_, err = note(U["Parsa"], gA, "t", "x" * 10001)
check("over-long body refused", err is not None)
_, err = run(U["Parsa"], "insert into group_notes(group_id, author_id, title, author_name) values (%s,%s,'t','Fake')", (gA, U["Parsa"]))
check("clients cannot set author_name", err is not None)
import time; time.sleep(1.1)
run(U["Parsa"], "update group_notes set body='chapter 4' where id=%s", (nid,))
row = admin("select body, updated_at > created_at from group_notes where id=%s", (nid,))[0]
check("the author can edit and updated_at moves forward", row == ("chapter 4", True), str(row))
r, _ = run(U["Sobhan"], "update group_notes set body='hijack' where id=%s returning id", (nid,))
check("the other member cannot edit someone's note", r == [] and admin("select body from group_notes where id=%s", (nid,)) == [("chapter 4",)])
r, _ = run(U["Akbar"], "update group_notes set body='hijack' where id=%s returning id", (nid,))
check("another group cannot edit it either", r == [])
_, err = run(U["Parsa"], "update group_notes set group_id=%s where id=%s", (gB, nid))
check("an author cannot move a note into another group", err is not None)
_, err = run(U["Parsa"], "update group_notes set author_id=%s where id=%s", (U["Sobhan"], nid))
check("an author cannot change who wrote it", err is not None)
r, _ = run(U["Sobhan"], "delete from group_notes where id=%s returning id", (nid,))
check("the other member cannot delete someone's note", r == [] and len(admin("select 1 from group_notes")) == 1)
r, _ = run(U["Parsa"], "delete from group_notes where id=%s returning id", (nid,))
check("the author can delete their note", len(r) == 1 and admin("select count(*) from group_notes") == [(0,)])
note(U["Sobhan"], gA, "second note")

# ---------- activity ----------
kinds = lambda uid: [(a, k) for a, k in run(uid, "select actor_name, kind from group_activity order by id")[0]]
check("clients cannot insert activity", run(U["Parsa"], "insert into group_activity(group_id, actor_name, kind) values (%s,'Parsa','note_added')", (gA,))[1] is not None)
check("clients cannot delete or edit activity", run(U["Parsa"], "delete from group_activity returning id")[1] is not None
      and run(U["Parsa"], "update group_activity set actor_name='x'")[1] is not None)
run(U["Parsa"], "insert into group_course_progress(group_id, video_id, fraction) values (%s,%s,0)", (gA, V))
check("a progress row at 0% logs nothing", ("Parsa", "episode_started") not in kinds(U["Parsa"]))
run(U["Parsa"], "insert into group_course_progress(group_id, video_id, fraction) values (%s,%s,0.3) on conflict (group_id, video_id) do update set fraction=excluded.fraction", (gA, V))
run(U["Sobhan"], "insert into group_course_progress(group_id, video_id, fraction) values (%s,%s,0.5) on conflict (group_id, video_id) do update set fraction=excluded.fraction", (gA, V))
check("starting an episode is logged once, for whoever moved it from 0", kinds(U["Parsa"]).count(("Parsa", "episode_started")) == 1 and ("Sobhan", "episode_started") not in kinds(U["Parsa"]), str(kinds(U["Parsa"])))
run(U["Sobhan"], "insert into group_course_progress(group_id, video_id, fraction) values (%s,%s,1) on conflict (group_id, video_id) do update set fraction=excluded.fraction", (gA, V))
run(U["Sobhan"], "insert into group_course_progress(group_id, video_id, fraction) values (%s,%s,1) on conflict (group_id, video_id) do update set fraction=excluded.fraction", (gA, V))
check("finishing is logged once, by the person who finished", kinds(U["Parsa"]).count(("Sobhan", "episode_completed")) == 1, str(kinds(U["Parsa"])))
run(U["Parsa"], "insert into group_course_progress(group_id, video_id, fraction) values (%s,%s,0.1) on conflict (group_id, video_id) do update set fraction=excluded.fraction", (gA, V))
check("a stale lower value logs nothing and does not lower progress", admin("select fraction from group_course_progress where video_id=%s and group_id=%s", (V, gA)) == [(1.0,)] and kinds(U["Parsa"]).count(("Sobhan", "episode_completed")) == 1)
run(U["Parsa"], "insert into group_course_progress(group_id, video_id, fraction, duration_seconds) values (%s,'py-2',1,600)", (gA,))
check("jumping straight to 100% logs only 'completed'", ("Parsa", "episode_completed") in kinds(U["Parsa"]) and kinds(U["Parsa"]).count(("Parsa", "episode_started")) == 1)
run(U["Parsa"], "update group_course_progress set fraction=1 where video_id='py-2' and group_id=%s", (gA,))
check("a known episode length is kept when a later save omits it", admin("select duration_seconds from group_course_progress where video_id='py-2'") == [(600,)])
_, err = run(U["Parsa"], "insert into group_course_progress(group_id, video_id, fraction, duration_seconds) values (%s,'py-3',0.5,0)", (gA,))
check("an impossible episode length is refused", err is not None)
check("note creation shows up in the feed", ("Sobhan", "note_added") in kinds(U["Parsa"]))
check("renaming shows up in the feed", ("Sobhan", "group_renamed") in kinds(U["Parsa"]))
check("joining shows up in the feed", ("Sobhan", "member_joined") in kinds(U["Parsa"]) and ("Parsa", "group_created") in kinds(U["Parsa"]))
check("group B's feed holds none of A's events", all(k[0] in ("Akbar", "Friend", "Loner", "Extra1", "Extra2") for k in kinds(U["Akbar"])), str(kinds(U["Akbar"])))
check("a group sees only its own activity rows", run(U["Akbar"], "select count(*) from group_activity where group_id=%s", (gA,))[0] == [(0,)])
check("B's feed shows the leave", ("Friend", "member_left") in kinds(U["Akbar"]), str(kinds(U["Akbar"])))
check("activity survives the person leaving (name snapshot)", run(U["Akbar"], "select count(*) from group_activity where actor_name='Friend'")[0][0][0] >= 2)

# ---------- last member leaves: everything goes ----------
run(U["Parsa"], "select leave_group()")
run(U["Sobhan"], "select leave_group()")
check("when the last member leaves, notes and activity of the group are deleted",
      admin("select count(*) from group_notes where group_id=%s", (gA,)) == [(0,)] and admin("select count(*) from group_activity where group_id=%s", (gA,)) == [(0,)])

bad = [n for n, ok in results if not ok]
print("\n%d checks, %d failed" % (len(results), len(bad)))
sys.exit(1 if bad else 0)
