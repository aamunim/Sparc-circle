"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Video } from "lucide-react";
import { friendlyError, server } from "@/lib/server";
import { Btn, Card, Empty, ErrorBox, Loading, Pill, SectionTitle, inputCls } from "@/components/ui";
import type { TabProps } from "@/components/SparcAdminPortal";

interface CircleRow {
  id: string;
  name: string;
  book_id: string;
  created_by: string;
  status: string;
  min_members_required: number;
  max_members: number;
  supervisor_id: string | null;
  supervisor_assignment_type: string | null;
  circle_lead_id: string | null;
  is_private: boolean;
  invite_code: string | null;
  session_schedule_label: string;
  default_meeting_url: string;
  current_group_chapter: number;
}

export default function CirclesTab({ me, notify }: TabProps) {
  const [circles, setCircles] = useState<CircleRow[]>([]);
  const [books, setBooks] = useState<Record<string, string>>({});
  const [people, setPeople] = useState<Record<string, string>>({});
  const [memberCount, setMemberCount] = useState<Record<string, number>>({});
  const [circleMembers, setCircleMembers] = useState<Record<string, string[]>>({});
  const [practiceDoneCount, setPracticeDoneCount] = useState<Record<string, number>>({});
  const [presenterByCircle, setPresenterByCircle] = useState<Record<string, string>>({});
  const [mentors, setMentors] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const sb = server();
      let q = sb
        .from("study_circles")
        .select(
          "id,name,book_id,created_by,status,min_members_required,max_members,supervisor_id,supervisor_assignment_type,circle_lead_id,is_private,invite_code,session_schedule_label,default_meeting_url,current_group_chapter"
        )
        .order("created_at", { ascending: false });
      if (me.access === "supervisor") q = q.eq("supervisor_id", me.id);
      const { data, error } = await q;
      if (error) throw error;
      const rows = (data ?? []) as CircleRow[];
      setCircles(rows);

      const bookIds = Array.from(new Set(rows.map((r) => r.book_id)));
      if (bookIds.length) {
        const { data: bs } = await sb.from("books").select("id,title").in("id", bookIds);
        setBooks(Object.fromEntries((bs ?? []).map((b) => [b.id, b.title])));
      }
      const ids = rows.map((r) => r.id);
      const extraUserIds: string[] = [];
      if (ids.length) {
        const [{ data: mem }, { data: pubProg }, { data: sess }] = await Promise.all([
          sb.from("study_circle_members").select("circle_id,user_id,invite_status").in("circle_id", ids),
          sb.from("group_chapter_progress_public").select("circle_id,chapter_no,user_id,status").in("circle_id", ids),
          sb.from("online_sessions").select("circle_id,chapter_no,presenter_user_id,status,created_at").in("circle_id", ids),
        ]);

        const counts: Record<string, number> = {};
        const memMap: Record<string, string[]> = {};
        (mem ?? []).forEach((m: { circle_id: string; user_id: string; invite_status: string }) => {
          if (m.invite_status === "joined") {
            counts[m.circle_id] = (counts[m.circle_id] ?? 0) + 1;
            (memMap[m.circle_id] ??= []).push(m.user_id);
            extraUserIds.push(m.user_id);
          }
        });
        setMemberCount(counts);
        setCircleMembers(memMap);

        const chByCircle: Record<string, number> = Object.fromEntries(
          rows.map((r) => [r.id, r.current_group_chapter || 1])
        );
        const doneUsers: Record<string, Set<string>> = {};
        (pubProg ?? []).forEach((p: { circle_id: string; chapter_no: number; user_id: string; status: string }) => {
          const targetCh = chByCircle[p.circle_id] ?? 1;
          if (
            Number(p.chapter_no) === targetCh &&
            (p.status === "Exercises Submitted" || p.status === "Learning Verified")
          ) {
            (doneUsers[p.circle_id] ??= new Set()).add(p.user_id);
          }
        });
        setPracticeDoneCount(
          Object.fromEntries(Object.entries(doneUsers).map(([cid, set]) => [cid, set.size]))
        );

        const presMap: Record<string, string> = {};
        (sess ?? []).forEach((s: { circle_id: string; chapter_no: number | null; presenter_user_id: string | null; status: string }) => {
          if (s.status !== "cancelled" && s.presenter_user_id) {
            const targetCh = chByCircle[s.circle_id] ?? 1;
            if ((s.chapter_no ?? targetCh) === targetCh) {
              presMap[s.circle_id] = s.presenter_user_id;
              extraUserIds.push(s.presenter_user_id);
            }
          }
        });
        setPresenterByCircle(presMap);
      }
      const personIds = Array.from(
        new Set(
          [
            ...rows.flatMap((r) => [r.supervisor_id, r.circle_lead_id, r.created_by]),
            ...extraUserIds,
          ].filter(Boolean) as string[]
        )
      );
      const { data: ms } = await sb
        .from("profiles")
        .select("id,name")
        .or("base_role.eq.supervisor,base_role.eq.admin")
        .order("name");
      setMentors(ms ?? []);
      const map: Record<string, string> = Object.fromEntries((ms ?? []).map((m) => [m.id, m.name]));
      const missing = personIds.filter((id) => !map[id]);
      if (missing.length) {
        const { data: ps } = await sb.from("profiles").select("id,name").in("id", missing);
        (ps ?? []).forEach((p) => (map[p.id] = p.name));
      }
      setPeople(map);
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setLoading(false);
    }
  }, [me]);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = circles.filter(
    (c) => !search.trim() || c.name.toLowerCase().includes(search.toLowerCase()) || (books[c.book_id] ?? "").toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-4">
      <SectionTitle
        onRefresh={load}
        loading={loading}
        right={<input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="সার্কেল বা বই খুঁজুন…" className={`${inputCls} w-56 py-1.5 text-xs`} />}
      >
        👥 স্টাডি সার্কেল {me.access === "supervisor" ? "(আমি মেন্টর)" : `(${circles.length})`}
      </SectionTitle>
      <ErrorBox message={err} />
      {loading && circles.length === 0 && <Loading />}
      {!loading && filtered.length === 0 && <Empty>কোনো সার্কেল পাওয়া যায়নি।</Empty>}
      {filtered.map((c) => (
        <CircleCard
          key={c.id}
          c={c}
          bookTitle={books[c.book_id] ?? "—"}
          members={memberCount[c.id] ?? 0}
          memberIds={circleMembers[c.id] ?? []}
          practiceCompleted={practiceDoneCount[c.id] ?? 0}
          presenterId={presenterByCircle[c.id] ?? ""}
          people={people}
          mentors={mentors}
          canAssign={me.access === "admin"}
          canManageRoles={me.access === "admin" || me.access === "supervisor"}
          notify={notify}
          onSaved={load}
        />
      ))}
    </div>
  );
}

function CircleCard({
  c,
  bookTitle,
  members,
  memberIds,
  practiceCompleted,
  presenterId,
  people,
  mentors,
  canAssign,
  canManageRoles,
  notify,
  onSaved,
}: {
  c: CircleRow;
  bookTitle: string;
  members: number;
  memberIds: string[];
  practiceCompleted: number;
  presenterId: string;
  people: Record<string, string>;
  mentors: { id: string; name: string }[];
  canAssign: boolean;
  canManageRoles: boolean;
  notify: TabProps["notify"];
  onSaved: () => void;
}) {
  const [mentor, setMentor] = useState(c.supervisor_id ?? "");
  const [lead, setLead] = useState(c.circle_lead_id ?? "");
  const [presenter, setPresenter] = useState(presenterId);
  const [minMembers, setMinMembers] = useState(c.min_members_required);
  const [busy, setBusy] = useState(false);
  const pct = Math.min(100, Math.round((members / Math.max(1, c.min_members_required)) * 100));
  const cohortPct = members > 0 ? Math.round((practiceCompleted / members) * 100) : 0;

  const save = async () => {
    setBusy(true);
    try {
      if (canAssign) {
        const { error } = await server().rpc("admin_manage_roles_and_orders_rpc", {
          p_circle_id: c.id,
          p_mentor_id: mentor && mentor !== c.supervisor_id ? mentor : null,
          p_min_members: minMembers !== c.min_members_required ? minMembers : null,
        });
        if (error) throw error;
      }
      if (canManageRoles && lead && lead !== (c.circle_lead_id ?? "")) {
        const { error } = await server().rpc("manage_circle_roles_rpc", {
          p_circle_id: c.id,
          p_action: "assign_circle_lead",
          p_target_user_id: lead,
          p_chapter_no: c.current_group_chapter,
        });
        if (error) throw error;
      }
      if (canManageRoles && presenter && presenter !== presenterId) {
        const { error } = await server().rpc("manage_circle_roles_rpc", {
          p_circle_id: c.id,
          p_action: "assign_presenter",
          p_target_user_id: presenter,
          p_chapter_no: c.current_group_chapter,
        });
        if (error) throw error;
      }
      notify(`${c.name}: রোল ও সার্কেল তথ্য আপডেট হয়েছে।`);
      onSaved();
    } catch (e) {
      notify(friendlyError(e), "err");
    } finally {
      setBusy(false);
    }
  };

  const [alarmOpen, setAlarmOpen] = useState(false);
  const [alarmMode, setAlarmMode] = useState<"push" | "alarm">("alarm");
  const [alarmTitle, setAlarmTitle] = useState("");
  const [alarmMsg, setAlarmMsg] = useState("");
  const [alarmWhen, setAlarmWhen] = useState("");
  const [sendingAlarm, setSendingAlarm] = useState(false);

  const forceUnlockNext = async () => {
    setBusy(true);
    try {
      const { error } = await server().rpc("evaluate_circle_chapter_progression_rpc", {
        p_circle_id: c.id,
        p_force_unlock: true,
      });
      if (error) throw error;
      notify(`${c.name}: পরবর্তী অধ্যায় আনলক করা হয়েছে।`);
      onSaved();
    } catch (e) {
      notify(friendlyError(e), "err");
    } finally {
      setBusy(false);
    }
  };

  const sendPushOrAlarm = async () => {
    if (!alarmMsg.trim()) {
      notify("বার্তা লিখুন।", "err");
      return;
    }
    setSendingAlarm(true);
    try {
      const isoWhen = alarmWhen ? new Date(alarmWhen).toISOString() : null;
      const { error } = await server().rpc("send_facilitator_push_alarm_rpc", {
        p_circle_id: c.id,
        p_title:
          alarmTitle.trim() ||
          (alarmMode === "alarm" ? `⏰ ${c.name} — স্টাডি অ্যালার্ম` : `🔔 ${c.name} — ব্যাচ নোটিশ`),
        p_message: alarmMsg.trim(),
        p_is_alarm: alarmMode === "alarm",
        p_scheduled_for: isoWhen,
        p_action_url: c.default_meeting_url || "",
      });
      if (error) throw error;
      notify(
        alarmMode === "alarm"
          ? `⏰ ${c.name} ব্যাচের সকল সদস্যের ফোনে পুশ অ্যালার্ম পাঠানো হয়েছে!`
          : `🔔 ${c.name} ব্যাচে পুশ নোটিফিকেশন পাঠানো হয়েছে!`
      );
      setAlarmMsg("");
      setAlarmTitle("");
      setAlarmWhen("");
      setAlarmOpen(false);
    } catch (e) {
      notify(friendlyError(e), "err");
    } finally {
      setSendingAlarm(false);
    }
  };

  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap justify-between items-start gap-3">
        <div>
          <h3 className="text-base font-bold">
            {c.name} {c.is_private && <Pill tone="blue">🔒 প্রাইভেট {c.invite_code ? `• ${c.invite_code}` : ""}</Pill>}
          </h3>
          <p className="text-xs text-slate-600">
            📚 {bookTitle} • চলতি অধ্যায় {c.current_group_chapter} • 🗓️ {c.session_schedule_label}
          </p>
        </div>
        <Pill tone={c.status === "active" ? "green" : c.status === "forming" ? "amber" : "slate"}>
          {c.status === "active" ? "সক্রিয়" : c.status === "forming" ? "গঠনাধীন" : "সম্পন্ন"}
        </Pill>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-2 text-xs">
        <div className="bg-slate-50 rounded-lg px-3 py-2">
          🎓 মেন্টর: <strong>{c.supervisor_id ? people[c.supervisor_id] ?? "—" : "নিয়োগ বাকি"}</strong>
          {c.supervisor_assignment_type === "admin_assigned" && <span className="text-slate-500"> (অ্যাডমিন)</span>}
        </div>
        <div className="bg-slate-50 rounded-lg px-3 py-2">
          ⭐ ব্যাচ লিড: <strong>{c.circle_lead_id ? people[c.circle_lead_id] ?? "—" : "—"}</strong>
        </div>
        <div className="bg-slate-50 rounded-lg px-3 py-2">
          🎤 উপস্থাপক (অধ্যায় {c.current_group_chapter}): <strong>{presenterId ? people[presenterId] ?? "—" : "নির্ধারিত নয়"}</strong>
        </div>
        <div className="bg-slate-50 rounded-lg px-3 py-2">
          🚀 স্টার্টার: <strong>{people[c.created_by] ?? "—"}</strong>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden">
            <div className="bg-[#0F5132] h-full" style={{ width: `${pct}%` }} />
          </div>
          <p className="text-[11px] text-slate-600 mt-1">
            সদস্য {members} / ন্যূনতম {c.min_members_required} (সর্বোচ্চ {c.max_members})
          </p>
        </div>

        <div>
          <div className="relative w-full bg-slate-200 h-2 rounded-full overflow-hidden">
            <div
              className={`h-full ${cohortPct >= 80 ? "bg-emerald-600" : "bg-amber-500"}`}
              style={{ width: `${Math.min(100, cohortPct)}%` }}
            />
            <div className="absolute top-0 bottom-0 w-0.5 bg-slate-900/70" style={{ left: "80%" }} />
          </div>
          <p className="text-[11px] text-slate-600 mt-1">
            📊 ব্যাচ অধ্যায় {c.current_group_chapter} রিডিং প্র্যাকটিস: <strong>{practiceCompleted}/{members} জন ({cohortPct}% / ৮০%)</strong>
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        {canAssign && (
          <>
            <div className="space-y-1">
              <label className="text-[11px] font-semibold">🎓 মেন্টর নিয়োগ</label>
              <select value={mentor} onChange={(e) => setMentor(e.target.value)} className={`${inputCls} py-1.5 text-xs w-48`}>
                <option value="">— নির্বাচন করুন —</option>
                {mentors.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-semibold">ন্যূনতম সদস্য</label>
              <input
                type="number"
                min={2}
                value={minMembers}
                onChange={(e) => setMinMembers(Math.max(2, Number(e.target.value) || 2))}
                className={`${inputCls} py-1.5 text-xs w-20`}
              />
            </div>
          </>
        )}
        {canManageRoles && memberIds.length > 0 && (
          <>
            <div className="space-y-1">
              <label className="text-[11px] font-semibold">⭐ ব্যাচ লিড</label>
              <select value={lead} onChange={(e) => setLead(e.target.value)} className={`${inputCls} py-1.5 text-xs w-44`}>
                <option value="">— নির্বাচন করুন —</option>
                {memberIds.map((uid) => (
                  <option key={uid} value={uid}>
                    {people[uid] ?? uid.slice(0, 6)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-semibold">🎤 উপস্থাপক</label>
              <select value={presenter} onChange={(e) => setPresenter(e.target.value)} className={`${inputCls} py-1.5 text-xs w-44`}>
                <option value="">— নির্বাচন করুন —</option>
                {memberIds.map((uid) => (
                  <option key={uid} value={uid}>
                    {people[uid] ?? uid.slice(0, 6)}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}
        {(canAssign || canManageRoles) && (
          <>
            <Btn onClick={save} busy={busy}>সংরক্ষণ</Btn>
            <Btn variant="ghost" onClick={forceUnlockNext} busy={busy}>
              🔓 পরবর্তী অধ্যায় আনলক
            </Btn>
            <Btn variant="ghost" onClick={() => setAlarmOpen((v) => !v)}>
              ⏰ Push Alarm / Notice
            </Btn>
          </>
        )}
        <a
          href={c.default_meeting_url}
          target="_blank"
          rel="noreferrer"
          className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold"
        >
          <Video className="w-3.5 h-3.5" /> লাইভ সেশনে যোগ দিন
        </a>
      </div>

      {alarmOpen && (canAssign || canManageRoles) && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-bold text-amber-950">
              ⏰ ফ্যাসিলিটেটর / মেন্টর পুশ নোটিফিকেশন ও পুশ অ্যালার্ম ({c.name})
            </p>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setAlarmMode("alarm")}
                className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                  alarmMode === "alarm" ? "bg-amber-600 text-white" : "bg-white border border-amber-300 text-amber-900"
                }`}
              >
                ⏰ Push Alarm (Ring)
              </button>
              <button
                type="button"
                onClick={() => setAlarmMode("push")}
                className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                  alarmMode === "push" ? "bg-[#0F5132] text-white" : "bg-white border border-slate-300 text-slate-800"
                }`}
              >
                🔔 Push Notification
              </button>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <input
              value={alarmTitle}
              onChange={(e) => setAlarmTitle(e.target.value)}
              placeholder={alarmMode === "alarm" ? "Alarm Title (e.g. Live Session Starting in 10m!)" : "Notification Title"}
              className={`${inputCls} bg-white text-xs`}
            />
            <input
              type="datetime-local"
              value={alarmWhen}
              onChange={(e) => setAlarmWhen(e.target.value)}
              className={`${inputCls} bg-white text-xs`}
              title="Optional scheduled alarm time (leave empty to ring immediately)"
            />
          </div>
          <textarea
            rows={2}
            value={alarmMsg}
            onChange={(e) => setAlarmMsg(e.target.value)}
            placeholder="Write study reminder, reading target, or live session alarm message for all batch members..."
            className={`${inputCls} bg-white text-xs`}
          />
          <div className="flex justify-end gap-2">
            <Btn variant="ghost" onClick={() => setAlarmOpen(false)}>Cancel</Btn>
            <Btn onClick={sendPushOrAlarm} busy={sendingAlarm}>
              {alarmMode === "alarm" ? "⏰ Send Ringing Push Alarm" : "🔔 Send Push Notification"}
            </Btn>
          </div>
        </div>
      )}
    </Card>
  );
}
