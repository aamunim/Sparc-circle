"use client";

import React, { useMemo, useState } from "react";
import {
  BellRing,
  CheckCircle2,
  Copy,
  MessageSquare,
  Plus,
  Share2,
  Star,
  Users,
  Vote,
} from "lucide-react";
import { friendlyError, server, shortDate } from "@/lib/server";
import {
  PROGRESS_STAGES,
  computeCircleChapterGate,
  type ProgressStage,
  type WebBook,
  type WebCircle,
  type WebDebateComment,
  type WebDebateThread,
  type WebDiscussionPost,
  type WebPoke,
  type WebPoll,
  type WebProfile,
  type WebProgress,
  type WebSession,
} from "@/lib/webappData";
import { Btn, Card, Empty, Pill, inputCls } from "@/components/ui";
import CircleDiscussionPanel from "./CircleDiscussionPanel";

interface Props {
  myUid: string;
  myRole: string;
  profiles: WebProfile[];
  books: WebBook[];
  circles: WebCircle[];
  activeCircleId: string;
  onSelectCircleId: (id: string) => void;
  publicMemberStages: Record<string, Record<string, ProgressStage>>;
  publicMemberChapterStages: Record<string, Record<number, Record<string, ProgressStage>>>;
  peerBuddyByKey: Record<string, string>;
  myProgress: WebProgress[];
  sessions: WebSession[];
  polls: WebPoll[];
  debateThreads: WebDebateThread[];
  debateComments: WebDebateComment[];
  circleDiscussions: WebDiscussionPost[];
  pokes: WebPoke[];
  notify: (msg: string, tone?: "ok" | "err") => void;
  onRefresh: () => void;
}

const POKE_PRESETS = [
  "সহপাঠী, এই সপ্তাহের অধ্যায় পড়া কেমন চলছে? 📚",
  "শুক্রবারের লাইভ সেশনে আপনার মতামত শোনার অপেক্ষায় আছি! 🎯",
  "চলেন আজ ২৫ মিনিট একসাথে অধ্যায়টি পড়ি! 🔥",
];

export default function WebCircleHub({
  myUid,
  myRole,
  profiles,
  books,
  circles,
  activeCircleId,
  onSelectCircleId,
  publicMemberStages,
  publicMemberChapterStages,
  peerBuddyByKey,
  myProgress,
  sessions,
  polls,
  debateThreads,
  debateComments,
  circleDiscussions,
  pokes,
  notify,
  onRefresh,
}: Props) {
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showJoinModal, setShowJoinModal] = useState(false);

  // Create circle form
  const [newName, setNewName] = useState("");
  const [newBookId, setNewBookId] = useState(books[0]?.id ?? "");
  const [newMinMembers, setNewMinMembers] = useState(5);
  const [newSchedule, setNewSchedule] = useState("শুক্রবার রাত ৮:৩০");
  const [newPrivate, setNewPrivate] = useState(false);
  const [newInviteCode, setNewInviteCode] = useState("");
  const [creating, setCreating] = useState(false);

  // Join circle form
  const [joinCircleId, setJoinCircleId] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [joining, setJoining] = useState(false);

  // Debate composer
  const [stance, setStance] = useState<"support" | "counter" | "synthesis">("support");
  const [commentBody, setCommentBody] = useState("");
  const [postingDebate, setPostingDebate] = useState(false);
  const [newThreadTitle, setNewThreadTitle] = useState("");

  // Busy trackers
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const profileMap = useMemo(() => {
    const m: Record<string, WebProfile> = {};
    profiles.forEach((p) => {
      m[p.id] = p;
    });
    return m;
  }, [profiles]);

  const myJoinedCircles = useMemo(
    () => circles.filter((c) => c.memberIds.includes(myUid)),
    [circles, myUid]
  );

  const activeCircle = useMemo(
    () =>
      circles.find((c) => c.id === activeCircleId) ??
      myJoinedCircles[0] ??
      circles[0] ??
      null,
    [circles, activeCircleId, myJoinedCircles]
  );

  const myCurrentProg = useMemo(() => {
    if (!activeCircle) return null;
    return (
      myProgress.find(
        (p) => p.circleId === activeCircle.id && p.chapterNo === activeCircle.currentGroupChapter
      ) ?? null
    );
  }, [myProgress, activeCircle]);

  const currentStage: ProgressStage = myCurrentProg?.status ?? "Not Started";
  const currentStep = PROGRESS_STAGES.find((s) => s.key === currentStage)?.step ?? 1;

  const activeBook = useMemo(
    () => books.find((b) => b.id === activeCircle?.bookId) ?? books[0] ?? null,
    [books, activeCircle]
  );

  const cohortGate = useMemo(
    () =>
      computeCircleChapterGate(
        activeCircle,
        activeBook,
        publicMemberChapterStages,
        myProgress,
        myRole,
        myUid
      ),
    [activeCircle, activeBook, publicMemberChapterStages, myProgress, myRole, myUid]
  );

  const activeSession = useMemo(() => {
    if (!activeCircle) return null;
    return (
      sessions.find(
        (s) =>
          s.circleId === activeCircle.id &&
          (s.chapterNo ?? 1) === activeCircle.currentGroupChapter
      ) ?? null
    );
  }, [sessions, activeCircle]);

  const canManageRoles = useMemo(() => {
    const r = myRole.toLowerCase();
    return (
      r === "admin" ||
      r === "supervisor" ||
      r === "mentor" ||
      Boolean(
        activeCircle &&
          (activeCircle.supervisorId === myUid ||
            activeCircle.circleLeadId === myUid ||
            activeCircle.createdBy === myUid)
      )
    );
  }, [myRole, activeCircle, myUid]);

  const isAdminOrMentor = useMemo(() => {
    const r = myRole.toLowerCase();
    return (
      r === "admin" ||
      r === "supervisor" ||
      r === "mentor" ||
      Boolean(activeCircle && activeCircle.supervisorId === myUid)
    );
  }, [myRole, activeCircle, myUid]);

  const circlePolls = useMemo(
    () => (activeCircle ? polls.filter((p) => !p.circleId || p.circleId === activeCircle.id) : []),
    [polls, activeCircle]
  );

  const circleThreads = useMemo(
    () => (activeCircle ? debateThreads.filter((t) => !t.circleId || t.circleId === activeCircle.id) : []),
    [debateThreads, activeCircle]
  );
  const activeThread = circleThreads[0] ?? debateThreads[0] ?? null;

  const threadComments = useMemo(
    () =>
      activeThread
        ? debateComments.filter((c) => !c.threadId || c.threadId === activeThread.id)
        : debateComments,
    [debateComments, activeThread]
  );

  const myIncomingPokes = useMemo(
    () => pokes.filter((p) => p.receiverId === myUid),
    [pokes, myUid]
  );

  const handleCreateCircle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newBookId) return;
    setCreating(true);
    try {
      const roomSlug = `SPARC_${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
      const { data, error } = await server().rpc("create_custom_circle_rpc", {
        p_name: newName.trim(),
        p_book_id: newBookId,
        p_min_members: Math.max(2, newMinMembers),
        p_max_members: 25,
        p_is_private: newPrivate,
        ...(newPrivate && newInviteCode.trim() ? { p_invite_code: newInviteCode.trim() } : {}),
        p_schedule_label: newSchedule.trim() || "শুক্রবার রাত ৮:৩০",
        p_meeting_url: `https://meet.jit.si/${roomSlug}`,
        p_rules: "নিয়মিত অধ্যায় পড়া ও সহপাঠীদের প্রতি শ্রদ্ধাশীল থেকে আলোচনায় অংশ নেওয়া।",
      });
      if (error) throw error;
      const cid = (data as { circle_id?: string } | null)?.circle_id;
      notify("🎉 নতুন স্টাডি সার্কেল সফলভাবে তৈরি হয়েছে!", "ok");
      setShowCreateModal(false);
      setNewName("");
      onRefresh();
      if (cid) onSelectCircleId(cid);
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setCreating(false);
    }
  };

  const handleJoinCircle = async (circleId: string, code?: string) => {
    setJoining(true);
    try {
      const { error } = await server().rpc("join_circle_with_code_rpc", {
        p_circle_id: circleId,
        ...(code && code.trim() ? { p_invite_code: code.trim() } : {}),
      });
      if (error) throw error;
      notify("✓ স্টাডি সার্কেলে সফলভাবে যুক্ত হয়েছেন!", "ok");
      setShowJoinModal(false);
      setJoinCode("");
      onSelectCircleId(circleId);
      onRefresh();
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setJoining(false);
    }
  };

  const copyInviteMessage = () => {
    if (!activeCircle) return;
    const origin = typeof window !== "undefined" ? window.location.origin : "https://sparc-circle.vercel.app";
    const codePart = activeCircle.inviteCode ? ` (আমন্ত্রণ কোড: ${activeCircle.inviteCode})` : "";
    const text = `📚 SPARC Study Circle-এ আমাদের "${activeCircle.name}" সার্কেলে "${activeCircle.bookTitle}" বইটি একসাথে পড়ার আমন্ত্রণ!${codePart}\nওয়েব অ্যাপ লিংক: ${origin}`;
    navigator.clipboard?.writeText(text);
    notify("📋 সার্কেলের আমন্ত্রণ বার্তা ও ওয়েব লিংক কপি হয়েছে!", "ok");
  };

  const voteLead = async (candidateId: string) => {
    if (!activeCircle) return;
    setBusyAction(`lead-${candidateId}`);
    try {
      const { error } = await server().rpc("vote_circle_lead_rpc", {
        p_circle_id: activeCircle.id,
        p_candidate_id: candidateId,
      });
      if (error) throw error;
      notify("⭐ সার্কেল লিড ভোট সংরক্ষিত হয়েছে!", "ok");
      onRefresh();
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setBusyAction(null);
    }
  };

  const manageCircleRole = async (
    action: "assign_mentor" | "assign_circle_lead" | "assign_presenter" | "assign_peer_buddy",
    targetUserId: string,
    secondaryUserId?: string
  ) => {
    if (!activeCircle) return;
    setBusyAction(`role-${action}-${targetUserId}`);
    try {
      const { error } = await server().rpc("manage_circle_roles_rpc", {
        p_circle_id: activeCircle.id,
        p_action: action,
        p_target_user_id: targetUserId,
        p_chapter_no: activeCircle.currentGroupChapter,
        p_secondary_user_id: secondaryUserId ?? null,
      });
      if (error) throw error;
      notify("🎭 সদস্যের সার্কেল রোল আপডেট হয়েছে!", "ok");
      onRefresh();
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setBusyAction(null);
    }
  };

  const unlockCohortChapter = async () => {
    if (!activeCircle) return;
    setBusyAction("force-unlock");
    try {
      const { error } = await server().rpc("evaluate_circle_chapter_progression_rpc", {
        p_circle_id: activeCircle.id,
        p_force_unlock: true,
      });
      if (error) throw error;
      notify("🔓 পরবর্তী অধ্যায় পুরো সার্কেলের জন্য আনলক করা হয়েছে!", "ok");
      onRefresh();
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setBusyAction(null);
    }
  };

  const sendFriendlyPoke = async (receiverId: string) => {
    if (!activeCircle) return;
    const preset = POKE_PRESETS[Math.floor(Math.random() * POKE_PRESETS.length)];
    setBusyAction(`poke-${receiverId}`);
    try {
      const { error } = await server().rpc("send_poke", {
        p_circle_id: activeCircle.id,
        p_chapter_no: activeCircle.currentGroupChapter,
        p_receiver_id: receiverId,
        p_preset_message: preset,
      });
      if (error) throw error;
      notify("👋 সহপাঠীকে বন্ধুসুলভ রিমাইন্ডার (Poke) পাঠানো হয়েছে!", "ok");
      onRefresh();
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setBusyAction(null);
    }
  };

  const replyPoke = async (pokeId: string, reply: string) => {
    setBusyAction(`reply-${pokeId}`);
    try {
      const { error } = await server()
        .from("pokes")
        .update({ quick_reply: reply, replied_at: new Date().toISOString() })
        .eq("id", pokeId);
      if (error) throw error;
      notify("✓ কুইক রিপ্লাই পাঠানো হয়েছে!", "ok");
      onRefresh();
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setBusyAction(null);
    }
  };

  const votePollOption = async (pollId: string, optIdx: number) => {
    setBusyAction(`poll-${pollId}`);
    try {
      const { error } = await server().from("chapter_poll_votes").upsert(
        {
          poll_id: pollId,
          user_id: myUid,
          option_index: optIdx,
        },
        { onConflict: "poll_id,user_id" }
      );
      if (error) throw error;
      notify("🗳️ আপনার ভোট সংরক্ষিত হয়েছে!", "ok");
      onRefresh();
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setBusyAction(null);
    }
  };

  const postDebate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCircle || !commentBody.trim()) return;
    setPostingDebate(true);
    try {
      const sb = server();
      let threadId = activeThread?.id ?? "";
      if (!threadId) {
        const title =
          newThreadTitle.trim() ||
          `অধ্যায় ${activeCircle.currentGroupChapter}: মূল যুক্তি ও প্রাসঙ্গিকতা নিয়ে বিতর্ক`;
        const { data: created, error: te } = await sb
          .from("debate_threads")
          .insert({
            circle_id: activeCircle.id,
            chapter_no: activeCircle.currentGroupChapter,
            title,
          })
          .select("id")
          .single();
        if (te) throw te;
        threadId = String((created as { id?: string } | null)?.id ?? "");
      }
      const { error } = await sb.from("debate_comments").insert({
        thread_id: threadId,
        author_id: myUid,
        stance,
        body: commentBody.trim(),
      });
      if (error) throw error;
      setCommentBody("");
      setNewThreadTitle("");
      notify("💬 আপনার একাডেমিক মতামত বিতর্ক থ্রেডে যুক্ত হয়েছে!", "ok");
      onRefresh();
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setPostingDebate(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Circle Selector & Action Header */}
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <Users className="w-5 h-5 text-[#0F5132]" />
          <select
            value={activeCircle?.id ?? ""}
            onChange={(e) => onSelectCircleId(e.target.value)}
            className={`${inputCls} w-auto min-w-[230px] font-bold`}
          >
            {circles.map((c) => (
              <option key={c.id} value={c.id}>
                {c.memberIds.includes(myUid) ? "🟢 " : "⚪ "}
                {c.name} ({c.memberIds.length}/{c.maxMembers})
              </option>
            ))}
          </select>
          {activeCircle && (
            <Pill tone={activeCircle.status === "active" ? "emerald" : "amber"}>
              {activeCircle.status === "active" ? "সক্রিয় কোহর্ট" : "গঠনমূলক পর্যায়"}
            </Pill>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Btn variant="ghost" onClick={() => setShowJoinModal(true)}>
            🔑 অন্য সার্কেলে যোগ দিন
          </Btn>
          <Btn onClick={() => setShowCreateModal(true)}>
            <Plus className="w-4 h-4 mr-1" /> নতুন সার্কেল খুলুন
          </Btn>
        </div>
      </Card>

      {!activeCircle ? (
        <Empty>এখনো কোনো স্টাডি সার্কেল তৈরি হয়নি। উপরের বাটন থেকে প্রথম সার্কেলটি খুলুন!</Empty>
      ) : (
        <>
          {/* Circle Hero + 6-Stage Stepper */}
          <Card className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <h2 className="text-lg font-bold text-slate-900">{activeCircle.name}</h2>
                <p className="text-xs text-slate-600">
                  📖 বই: <strong>{activeCircle.bookTitle}</strong> • বর্তমান দলগত অধ্যায়:{" "}
                  <strong>অধ্যায় {activeCircle.currentGroupChapter}</strong> • সময়সূচি:{" "}
                  <strong>{activeCircle.scheduleLabel}</strong>
                </p>
                <p className="text-xs text-slate-500">
                  🎓 মেন্টর:{" "}
                  <strong>
                    {activeCircle.supervisorId
                      ? profileMap[activeCircle.supervisorId]?.name ?? "নির্ধারিত মেন্টর"
                      : "অ্যাডমিন শীঘ্রই নির্ধারণ করবেন"}
                  </strong>{" "}
                  • ⭐ সার্কেল লিড:{" "}
                  <strong>
                    {activeCircle.circleLeadId
                      ? profileMap[activeCircle.circleLeadId]?.name ?? "নির্বাচিত লিড"
                      : "ভোটের মাধ্যমে নির্বাচন করুন"}
                  </strong>
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {!activeCircle.memberIds.includes(myUid) && (
                  <Btn onClick={() => handleJoinCircle(activeCircle.id)} busy={joining}>
                    এই সার্কেলে যোগ দিন
                  </Btn>
                )}
                <Btn variant="amber" onClick={copyInviteMessage}>
                  <Share2 className="w-3.5 h-3.5 mr-1.5" /> বন্ধুদের আমন্ত্রণ লিংক কপি
                </Btn>
              </div>
            </div>

            {/* 6-Stage Cohort Stepper */}
            <div className="pt-3 border-t border-slate-100">
              <p className="text-xs font-bold text-slate-700 mb-2.5">
                📊 আপনার বর্তমান অধ্যায় অগ্রগতি (অধ্যায় {activeCircle.currentGroupChapter}):{" "}
                <span className="text-[#0F5132]">{currentStage}</span>
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                {PROGRESS_STAGES.map((st) => {
                  const done = st.step <= currentStep;
                  const isNow = st.step === currentStep;
                  return (
                    <div
                      key={st.key}
                      className={`p-2.5 rounded-xl border text-xs transition ${
                        isNow
                          ? "bg-[#0F5132] text-white border-[#0F5132] font-bold shadow-xs"
                          : done
                          ? "bg-emerald-50 text-emerald-950 border-emerald-200 font-semibold"
                          : "bg-slate-50 text-slate-400 border-slate-200"
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] opacity-80">
                        <span>ধাপ {st.step}</span>
                        {done && <CheckCircle2 className="w-3.5 h-3.5" />}
                      </div>
                      <p className="mt-1 leading-tight">{st.bn}</p>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 80% Cohort Reading Practice Gate */}
            <div className="pt-3 border-t border-slate-100 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    📊 ৮০% কোহর্ট রিডিং প্র্যাকটিস গেট (অধ্যায় {cohortGate.currentGroupChapter})
                  </p>
                  <p className="text-[11px] text-slate-500">
                    সার্কেলের কমপক্ষে ৮০% সদস্য অধ্যায় {cohortGate.currentGroupChapter}-এর অনুশীলনী জমা দিলে পরবর্তী অধ্যায় সবার জন্য আনলক হবে।
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Pill tone={cohortGate.gateMet ? "emerald" : "amber"}>
                    {cohortGate.completedMembers}/{cohortGate.totalMembers} জন সম্পন্ন • {cohortGate.percent}% / ৮০%
                  </Pill>
                  {(canManageRoles || isAdminOrMentor) && !cohortGate.gateMet && (
                    <Btn
                      variant="ghost"
                      busy={busyAction === "force-unlock"}
                      onClick={unlockCohortChapter}
                    >
                      🔓 মেন্টর ওভাররাইড আনলক
                    </Btn>
                  )}
                </div>
              </div>

              <div className="relative h-3 w-full rounded-full bg-slate-100 overflow-hidden border border-slate-200">
                <div
                  className={`h-full transition-all duration-500 ${
                    cohortGate.gateMet ? "bg-emerald-600" : "bg-amber-500"
                  }`}
                  style={{ width: `${Math.min(100, Math.max(4, cohortGate.percent))}%` }}
                />
                <div
                  className="absolute top-0 bottom-0 w-0.5 bg-slate-800/70"
                  style={{ left: "80%" }}
                  title="৮০% কোহর্ট সীমা"
                />
              </div>

              {cohortGate.pendingUserIds.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="text-slate-500 font-medium">⏳ রিডিং প্র্যাকটিস বাকি:</span>
                  {cohortGate.pendingUserIds.map((pid) => {
                    const pName = profileMap[pid]?.name ?? "সহপাঠী";
                    return (
                      <span
                        key={pid}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-900"
                      >
                        {pName}
                        {pid !== myUid && (
                          <button
                            type="button"
                            disabled={busyAction === `poke-${pid}`}
                            onClick={() => sendFriendlyPoke(pid)}
                            className="text-emerald-700 font-bold hover:underline cursor-pointer"
                            title="বন্ধুকে রিমাইন্ডার পাঠান"
                          >
                            👋 Poke
                          </button>
                        )}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* LEFT: Member Progress Matrix + Circle Lead Voting + Pokes */}
            <div className="lg:col-span-5 space-y-4">
              <Card className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900">
                    👥 সহপাঠীদের অগ্রগতি ও সার্কেল লিড ভোট ({activeCircle.memberIds.length})
                  </h3>
                  {activeCircle.inviteCode && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(activeCircle.inviteCode);
                        notify("কোড কপি হয়েছে!", "ok");
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-mono bg-slate-100 px-2 py-0.5 rounded cursor-pointer"
                    >
                      <Copy className="w-3 h-3" /> {activeCircle.inviteCode}
                    </button>
                  )}
                </div>

                <div className="space-y-2.5">
                  {activeCircle.memberIds.map((uid) => {
                    const prof = profileMap[uid];
                    const mStage =
                      (uid === myUid
                        ? currentStage
                        : publicMemberChapterStages[activeCircle.id]?.[
                            activeCircle.currentGroupChapter
                          ]?.[uid] ?? publicMemberStages[activeCircle.id]?.[uid]) ??
                      "Not Started";
                    const practiceDone =
                      mStage === "Exercises Submitted" || mStage === "Learning Verified";
                    const isLead = activeCircle.circleLeadId === uid;
                    const isCircleMentor = activeCircle.supervisorId === uid;
                    const isPresenter = activeSession?.presenterUserId === uid;
                    const memberBaseRole = (prof?.baseRole || prof?.role || "member").toLowerCase();
                    const buddyId =
                      peerBuddyByKey[
                        `${activeCircle.id}_${activeCircle.currentGroupChapter}_${uid}`
                      ] ?? "";
                    const myVoted = activeCircle.circleLeadVotes[myUid] === uid;
                    const voteCount = Object.values(activeCircle.circleLeadVotes).filter(
                      (cand) => cand === uid
                    ).length;

                    return (
                      <div
                        key={uid}
                        className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 space-y-1">
                            <p className="text-xs font-bold text-slate-900 flex flex-wrap items-center gap-1">
                              <span>{prof?.name ?? "গবেষক"}</span>
                              {(prof?.role === "admin" || prof?.baseRole === "admin") && (
                                <Pill tone="red">🛡️ অ্যাডমিন</Pill>
                              )}
                              {isCircleMentor && <Pill tone="blue">🎓 মেন্টর</Pill>}
                              {isLead && <Pill tone="amber">⭐ লিড</Pill>}
                              {isPresenter && <Pill tone="emerald">🎤 উপস্থাপক</Pill>}
                              {!isCircleMentor && !isLead && !isPresenter && (
                                <Pill tone="slate">
                                  {memberBaseRole === "researcher" ? "🔬 গবেষক" : "🚀 উদ্যোক্তা"}
                                </Pill>
                              )}
                              {uid === myUid && <Pill tone="emerald">আমি</Pill>}
                            </p>
                            <p className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5">
                              <span>{prof?.department ?? "একাডেমিক সদস্য"}</span>
                              <span>•</span>
                              <span
                                className={
                                  practiceDone
                                    ? "text-emerald-700 font-semibold"
                                    : "text-amber-700 font-medium"
                                }
                              >
                                {practiceDone
                                  ? `✓ অধ্যায় ${activeCircle.currentGroupChapter} প্র্যাকটিস সম্পন্ন`
                                  : `⏳ ${mStage}`}
                              </span>
                              {buddyId && profileMap[buddyId] && (
                                <span className="text-indigo-700 font-medium">
                                  • 🤝 বাডি: {profileMap[buddyId].name}
                                </span>
                              )}
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={busyAction === `lead-${uid}`}
                              onClick={() => voteLead(uid)}
                              title="সার্কেল লিড হিসেবে ভোট দিন"
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                                myVoted
                                  ? "bg-amber-100 border-amber-300 text-amber-950"
                                  : "bg-white border-slate-200 text-slate-600 hover:bg-slate-100"
                              }`}
                            >
                              <Star className="w-3 h-3" /> {voteCount}
                            </button>

                            {uid !== myUid && (
                              <button
                                type="button"
                                disabled={busyAction === `poke-${uid}`}
                                onClick={() => sendFriendlyPoke(uid)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-50 hover:bg-emerald-100 text-[#0F5132] border border-emerald-200 cursor-pointer"
                              >
                                👋 Poke
                              </button>
                            )}
                          </div>
                        </div>

                        {canManageRoles && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-200/60 text-[11px]">
                            <button
                              type="button"
                              disabled={isLead || busyAction === `role-assign_circle_lead-${uid}`}
                              onClick={() => manageCircleRole("assign_circle_lead", uid)}
                              className="px-2 py-0.5 rounded bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 disabled:opacity-40 cursor-pointer"
                            >
                              {isLead ? "✓ সার্কেল লিড" : "⭐ লিড দিন"}
                            </button>
                            <button
                              type="button"
                              disabled={isPresenter || busyAction === `role-assign_presenter-${uid}`}
                              onClick={() => manageCircleRole("assign_presenter", uid)}
                              className="px-2 py-0.5 rounded bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-200 disabled:opacity-40 cursor-pointer"
                            >
                              {isPresenter ? "✓ উপস্থাপক" : "🎤 উপস্থাপক করুন"}
                            </button>
                            {isAdminOrMentor && !isCircleMentor && (
                              <button
                                type="button"
                                disabled={busyAction === `role-assign_mentor-${uid}`}
                                onClick={() => manageCircleRole("assign_mentor", uid)}
                                className="px-2 py-0.5 rounded bg-violet-50 hover:bg-violet-100 text-violet-900 border border-violet-200 cursor-pointer"
                              >
                                🎓 মেন্টর দিন
                              </button>
                            )}
                            {activeCircle.memberIds.length > 1 && (
                              <select
                                value={buddyId}
                                disabled={busyAction === `role-assign_peer_buddy-${uid}`}
                                onChange={(e) => {
                                  if (e.target.value) {
                                    manageCircleRole("assign_peer_buddy", uid, e.target.value);
                                  }
                                }}
                                className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700 text-[11px]"
                              >
                                <option value="">🤝 পিয়ার বাডি…</option>
                                {activeCircle.memberIds
                                  .filter((other) => other !== uid)
                                  .map((other) => (
                                    <option key={other} value={other}>
                                      🤝 {profileMap[other]?.name ?? "সহপাঠী"}
                                    </option>
                                  ))}
                              </select>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </Card>

              {/* Incoming Pokes Box */}
              {myIncomingPokes.length > 0 && (
                <Card className="space-y-2.5 bg-amber-50/40 border-amber-200">
                  <h3 className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                    <BellRing className="w-4 h-4 text-amber-600" /> সহপাঠীদের রিমাইন্ডার ({myIncomingPokes.length})
                  </h3>
                  {myIncomingPokes.slice(0, 4).map((pk) => (
                    <div key={pk.id} className="p-2.5 rounded-lg bg-white border border-amber-200 text-xs space-y-1.5">
                      <p className="font-semibold text-slate-800">
                        {pk.senderName}: <span className="font-normal">“{pk.presetMessage}”</span>
                      </p>
                      {pk.quickReply ? (
                        <p className="text-[11px] text-emerald-700 font-semibold">✓ আপনার উত্তর: {pk.quickReply}</p>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {["আজই শেষ করছি ইনশাআল্লাহ! 📖", "অর্ধেক পড়া শেষ! 🔥", "শুক্রবার দেখা হচ্ছে! 🙌"].map(
                            (rep) => (
                              <button
                                key={rep}
                                type="button"
                                disabled={busyAction === `reply-${pk.id}`}
                                onClick={() => replyPoke(pk.id, rep)}
                                className="px-2 py-0.5 rounded bg-amber-100 hover:bg-amber-200 text-amber-950 text-[11px] font-medium cursor-pointer"
                              >
                                {rep}
                              </button>
                            )
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </Card>
              )}
            </div>

            {/* RIGHT: Group Discussions, Weekly Poll & Structured Academic Debate Thread */}
            <div className="lg:col-span-7 space-y-4">
              {/* Group Discussions */}
              <CircleDiscussionPanel
                circle={activeCircle}
                chapterNo={activeCircle.currentGroupChapter}
                myUid={myUid}
                canManage={canManageRoles}
                presenterUserId={activeSession?.presenterUserId ?? null}
                discussions={circleDiscussions}
                notify={notify}
                onRefresh={onRefresh}
              />

              {/* Polls */}
              {circlePolls.length > 0 && (
                <Card className="space-y-3">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <Vote className="w-4 h-4 text-[#0F5132]" /> সাপ্তাহিক মতামত জরিপ (Poll)
                  </h3>
                  {circlePolls.slice(0, 2).map((poll) => {
                    const totalVotes = Object.keys(poll.votesByUser).length;
                    const myChoice = poll.votesByUser[myUid];
                    return (
                      <div key={poll.id} className="space-y-2">
                        <p className="text-xs font-semibold text-slate-800">{poll.question}</p>
                        <div className="space-y-1.5">
                          {poll.options.map((opt, idx) => {
                            const count = Object.values(poll.votesByUser).filter((v) => v === idx).length;
                            const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
                            const chosen = myChoice === idx;
                            return (
                              <button
                                key={idx}
                                type="button"
                                disabled={busyAction === `poll-${poll.id}`}
                                onClick={() => votePollOption(poll.id, idx)}
                                className={`w-full text-left px-3 py-2 rounded-xl border text-xs flex items-center justify-between transition cursor-pointer ${
                                  chosen
                                    ? "bg-emerald-50 border-[#0F5132] font-bold text-[#0F5132]"
                                    : "bg-slate-50 border-slate-200 hover:bg-slate-100 text-slate-800"
                                }`}
                              >
                                <span>{opt}</span>
                                <span className="text-[11px] text-slate-500">
                                  {count} ভোট ({pct}%)
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </Card>
              )}

              {/* Structured Academic Debate */}
              <Card className="space-y-4">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <MessageSquare className="w-4 h-4 text-[#0F5132]" /> অধ্যায়ভিত্তিক একাডেমিক বিতর্ক (Scholarly Debate)
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {activeThread
                      ? activeThread.title
                      : `অধ্যায় ${activeCircle.currentGroupChapter}-এর মূল যুক্তির পক্ষে, বিপক্ষে বা সমন্বিত সংশ্লেষণ লিখুন`}
                  </p>
                </div>

                <form onSubmit={postDebate} className="space-y-2.5 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                  {!activeThread && (
                    <input
                      value={newThreadTitle}
                      onChange={(e) => setNewThreadTitle(e.target.value)}
                      placeholder="বিতর্কের শিরোনাম (ঐচ্ছিক)"
                      className={inputCls}
                    />
                  )}
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { key: "support", label: "🟢 পক্ষে যুক্তি (Support)" },
                        { key: "counter", label: "🔴 পাল্টা যুক্তি (Counter)" },
                        { key: "synthesis", label: "🟡 সংশ্লেষণ (Synthesis)" },
                      ] as const
                    ).map((s) => (
                      <button
                        key={s.key}
                        type="button"
                        onClick={() => setStance(s.key)}
                        className={`px-3 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                          stance === s.key
                            ? "bg-[#0F5132] text-white border-[#0F5132]"
                            : "bg-white text-slate-700 border-slate-200"
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                  <textarea
                    required
                    rows={3}
                    value={commentBody}
                    onChange={(e) => setCommentBody(e.target.value)}
                    placeholder="তথ্য ও যুক্তিসহ আপনার সংক্ষিপ্ত একাডেমিক মতামত লিখুন…"
                    className={inputCls}
                  />
                  <div className="flex justify-end">
                    <Btn type="submit" busy={postingDebate}>
                      বিতর্কে যুক্ত করুন
                    </Btn>
                  </div>
                </form>

                <div className="space-y-2.5 max-h-96 overflow-y-auto">
                  {threadComments.length === 0 ? (
                    <p className="text-xs text-slate-500 text-center py-4">
                      এখনো কোনো মন্তব্য নেই — প্রথম যুক্তিটি আপনিই তুলে ধরুন!
                    </p>
                  ) : (
                    threadComments.map((cm) => (
                      <div key={cm.id} className="p-3 rounded-xl border border-slate-200 bg-white space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-slate-900">{cm.authorName}</span>
                            <Pill
                              tone={
                                cm.stance === "support"
                                  ? "emerald"
                                  : cm.stance === "counter"
                                  ? "red"
                                  : "amber"
                              }
                            >
                              {cm.stance === "support"
                                ? "পক্ষে"
                                : cm.stance === "counter"
                                ? "পাল্টা যুক্তি"
                                : "সংশ্লেষণ"}
                            </Pill>
                          </div>
                          <span className="text-[11px] text-slate-400">{shortDate(cm.createdAt)}</span>
                        </div>
                        <p className="text-xs text-slate-800 leading-relaxed whitespace-pre-wrap">{cm.body}</p>
                      </div>
                    ))
                  )}
                </div>
              </Card>
            </div>
          </div>
        </>
      )}

      {/* Create Circle Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateCircle}
            className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl border border-slate-200"
          >
            <div className="flex justify-between items-center">
              <h3 className="text-base font-bold text-slate-900">🧭 নতুন স্টাডি সার্কেল তৈরি করুন</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-slate-400 hover:text-slate-700 font-bold"
              >
                ✕
              </button>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">সার্কেলের নাম</label>
              <input
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="যেমন: ঢাবি সমাজবিজ্ঞান পাঠচক্র — কোহর্ট ২"
                className={inputCls}
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">নির্বাচিত বই</label>
              <select value={newBookId} onChange={(e) => setNewBookId(e.target.value)} className={inputCls}>
                {books.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">ন্যূনতম সদস্য</label>
                <input
                  type="number"
                  min={2}
                  max={25}
                  value={newMinMembers}
                  onChange={(e) => setNewMinMembers(Number(e.target.value) || 5)}
                  className={inputCls}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">সাপ্তাহিক সময়</label>
                <input
                  value={newSchedule}
                  onChange={(e) => setNewSchedule(e.target.value)}
                  className={inputCls}
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={newPrivate}
                onChange={(e) => setNewPrivate(e.target.checked)}
              />
              প্রাইভেট সার্কেল (আমন্ত্রণ কোড লাগবে)
            </label>

            {newPrivate && (
              <input
                required
                value={newInviteCode}
                onChange={(e) => setNewInviteCode(e.target.value)}
                placeholder="গোপন আমন্ত্রণ কোড (যেমন: DU2026)"
                className={inputCls}
              />
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Btn variant="ghost" onClick={() => setShowCreateModal(false)}>
                বাতিল
              </Btn>
              <Btn type="submit" busy={creating}>
                সার্কেল তৈরি করুন
              </Btn>
            </div>
          </form>
        </div>
      )}

      {/* Join Circle Modal */}
      {showJoinModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl border border-slate-200">
            <div className="flex justify-between items-center">
              <h3 className="text-base font-bold text-slate-900">🔑 স্টাডি সার্কেলে যোগ দিন</h3>
              <button
                type="button"
                onClick={() => setShowJoinModal(false)}
                className="text-slate-400 hover:text-slate-700 font-bold"
              >
                ✕
              </button>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">সার্কেল নির্বাচন করুন</label>
              <select
                value={joinCircleId}
                onChange={(e) => setJoinCircleId(e.target.value)}
                className={inputCls}
              >
                <option value="">-- সার্কেল বেছে নিন --</option>
                {circles.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.isPrivate ? "🔒 " : "🌐 "}
                    {c.name} — {c.bookTitle}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">আমন্ত্রণ কোড (প্রাইভেট সার্কেল হলে)</label>
              <input
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value)}
                placeholder="কোড থাকলে লিখুন"
                className={inputCls}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Btn variant="ghost" onClick={() => setShowJoinModal(false)}>
                বাতিল
              </Btn>
              <Btn
                disabled={!joinCircleId}
                busy={joining}
                onClick={() => handleJoinCircle(joinCircleId, joinCode)}
              >
                যোগ দিন
              </Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
