"use client";

import React, { useMemo, useState } from "react";
import {
  BellRing,
  CheckCircle2,
  Copy,
  MessageSquare,
  Plus,
  Settings,
  Share2,
  Star,
  Unlock,
  Users,
  Vote,
} from "lucide-react";
import { friendlyError, server, shortDate } from "@/lib/server";
import {
  PROGRESS_STAGES,
  computeCircleChapterGate,
  joinOrUnlockBookBatch,
  sendFacilitatorPushAlarm,
  type AppLang,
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
import {
  Btn,
  Card,
  Drawer,
  Empty,
  Pill,
  SectionCard,
  SegmentedPills,
  inputCls,
} from "@/components/ui";
import CircleDiscussionPanel from "./CircleDiscussionPanel";

interface Props {
  lang?: AppLang;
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
  onOpenWallet?: () => void;
}

const POKE_PRESETS = [
  "👋 চলুন একসাথে এই অধ্যায়টি শেষ করি! (Let's finish this chapter together!)",
  "⏰ আজকের ব্যাচের লাইভ সেশনে দেখা হচ্ছে! (See you in tonight's live session!)",
  "📖 ৮০% ব্যাচ গেট পূর্ণ করতে আপনার অনুশীলনীটি প্রয়োজন! (Your practice helps unlock our 80% Batch Gate!)",
  "🔥 আজ ২৫ মিনিট একসাথে অধ্যায়টি পড়ি! (Let's read 25 mins together today!)",
];

export default function WebCircleHub({
  lang = "en",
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
  onOpenWallet,
}: Props) {
  const isBn = lang === "bn";
  const [circleSegment, setCircleSegment] = useState<"discussion" | "peers" | "polls">("discussion");
  const [manageOpen, setManageOpen] = useState(false);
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

  // Join circle & 2nd+ batch unlock state
  const [joinCircleId, setJoinCircleId] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [joining, setJoining] = useState(false);
  const [unlockPrompt, setUnlockPrompt] = useState<{
    circleId: string;
    code?: string;
    feeBdt: number;
    balanceBdt: number;
    message: string;
  } | null>(null);

  // Peer Poke modal state
  const [pokeModalTarget, setPokeModalTarget] = useState<{ uid: string; name: string } | null>(null);
  const [customPokeMsg, setCustomPokeMsg] = useState("");

  // Facilitator Push Notification & Push Alarm modal state
  const [showAlarmModal, setShowAlarmModal] = useState(false);
  const [alarmMode, setAlarmMode] = useState<"alarm" | "push">("alarm");
  const [alarmTitle, setAlarmTitle] = useState("");
  const [alarmBody, setAlarmBody] = useState("");
  const [alarmWhen, setAlarmWhen] = useState("");
  const [sendingAlarm, setSendingAlarm] = useState(false);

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

  const handleJoinCircle = async (circleId: string, code?: string, payFromWallet = false) => {
    setJoining(true);
    try {
      const res = await joinOrUnlockBookBatch({
        circleId,
        inviteCode: code?.trim() || null,
        payFromWallet,
      });
      if (res.invalid_invite_code) {
        notify(isBn ? res.message_bn || "সঠিক আমন্ত্রণ কোড দিন।" : res.message_en || "Invalid invite code.", "err");
        return;
      }
      if (res.requires_unlock) {
        setUnlockPrompt({
          circleId,
          code,
          feeBdt: Number(res.fee_bdt ?? 250),
          balanceBdt: Number(res.wallet_balance_bdt ?? 0),
          message:
            (isBn ? res.message_bn : res.message_en) ||
            (isBn
              ? `আপনার ১ম বইয়ের স্টাডি ব্যাচ ফ্রি অ্যাক্সেসে চালু আছে! এই নতুন বইয়ের ব্যাচে যুক্ত হতে ৳${res.fee_bdt ?? 250} ওয়ালেট থেকে আনলক করুন।`
              : `Your 1st book study batch is free! Unlock this additional book batch for BDT ${res.fee_bdt ?? 250} from your wallet.`),
        });
        return;
      }
      if (res.joined) {
        notify(
          res.unlock_source === "first_free"
            ? isBn
              ? "🎁 অভিনন্দন! আপনার ১ম বইয়ের স্টাডি ব্যাচে সম্পূর্ণ ফ্রি অ্যাক্সেস চালু হয়েছে!"
              : "🎁 Joined! Your 1st Book Study Batch is unlocked for FREE!"
            : isBn
            ? "✓ স্টাডি ব্যাচে সফলভাবে যুক্ত হয়েছেন!"
            : "✓ Successfully joined Study Batch!",
          "ok"
        );
        setUnlockPrompt(null);
        setShowJoinModal(false);
        setJoinCode("");
        onSelectCircleId(circleId);
        onRefresh();
      }
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setJoining(false);
    }
  };

  const handleSendFacilitatorAlarm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCircle) return;
    if (!alarmBody.trim()) {
      notify(isBn ? "বার্তা লিখুন।" : "Please enter an alert message.", "err");
      return;
    }
    setSendingAlarm(true);
    try {
      await sendFacilitatorPushAlarm({
        circleId: activeCircle.id,
        title:
          alarmTitle.trim() ||
          (alarmMode === "alarm"
            ? `⏰ ${activeCircle.name} — Study Alarm`
            : `🔔 ${activeCircle.name} — Batch Notice`),
        message: alarmBody.trim(),
        isAlarm: alarmMode === "alarm",
        scheduledFor: alarmWhen ? new Date(alarmWhen).toISOString() : null,
        actionUrl: activeCircle.defaultMeetingUrl || "",
      });
      notify(
        alarmMode === "alarm"
          ? isBn
            ? "⏰ ব্যাচের সকল সদস্যের ফোনে পুশ অ্যালার্ম পাঠানো হয়েছে!"
            : "⏰ Ringing Push Alarm sent to all batch members!"
          : isBn
          ? "🔔 ব্যাচে পুশ নোটিফিকেশন পাঠানো হয়েছে!"
          : "🔔 Push Notification sent to batch members!",
        "ok"
      );
      setShowAlarmModal(false);
      setAlarmTitle("");
      setAlarmBody("");
      setAlarmWhen("");
      onRefresh();
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setSendingAlarm(false);
    }
  };

  const copyInviteMessage = () => {
    if (!activeCircle) return;
    const origin = typeof window !== "undefined" ? window.location.origin : "https://sparc-circle.vercel.app";
    const codePart = activeCircle.inviteCode ? ` (Invite Code: ${activeCircle.inviteCode})` : "";
    const text = `📚 Join our SPARC Study Batch "${activeCircle.name}" reading "${activeCircle.bookTitle}" together!${codePart}\nApp Link: ${origin}`;
    navigator.clipboard?.writeText(text);
    notify(isBn ? "📋 ব্যাচের আমন্ত্রণ বার্তা ও লিংক কপি হয়েছে!" : "📋 Batch invite message & link copied!", "ok");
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
      notify(isBn ? "⭐ ব্যাচ লিড ভোট সংরক্ষিত হয়েছে!" : "⭐ Batch Lead vote saved!", "ok");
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
      notify(isBn ? "🎭 সদস্যের ব্যাচ রোল আপডেট হয়েছে!" : "🎭 Member batch role updated!", "ok");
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
      notify(isBn ? "🔓 পরবর্তী অধ্যায় পুরো ব্যাচের জন্য আনলক করা হয়েছে!" : "🔓 Next chapter unlocked for the whole batch!", "ok");
      onRefresh();
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setBusyAction(null);
    }
  };

  const sendFriendlyPoke = async (receiverId: string, customMessage?: string) => {
    if (!activeCircle) return;
    const preset =
      (customMessage ?? "").trim() ||
      POKE_PRESETS[Math.floor(Math.random() * POKE_PRESETS.length)];
    setBusyAction(`poke-${receiverId}`);
    try {
      const { error } = await server().rpc("send_poke", {
        p_circle_id: activeCircle.id,
        p_chapter_no: activeCircle.currentGroupChapter,
        p_receiver_id: receiverId,
        p_preset_message: preset,
      });
      if (error) throw error;
      notify(isBn ? "👋 সহপাঠীকে Poke পাঠানো হয়েছে!" : "👋 Friendly Poke sent to batch peer!", "ok");
      setPokeModalTarget(null);
      setCustomPokeMsg("");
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
    <div className="max-w-4xl mx-auto space-y-5">
      {/* Top Circle Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <Users className="w-5 h-5 text-brand shrink-0" />
          <select
            value={activeCircle?.id ?? ""}
            onChange={(e) => onSelectCircleId(e.target.value)}
            className={`${inputCls} w-auto min-w-[210px] font-semibold`}
          >
            {circles.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.memberIds.length}/{c.maxMembers})
              </option>
            ))}
          </select>
          {activeCircle && (
            <span className="text-xs text-muted hidden sm:inline">
              {activeCircle.bookTitle} · {activeCircle.scheduleLabel}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Btn variant="ghost" onClick={() => setShowJoinModal(true)}>
            {isBn ? "ব্যাচে যোগ দিন" : "Join Batch"}
          </Btn>
          <Btn variant="soft" onClick={() => setShowCreateModal(true)}>
            <Plus className="w-4 h-4" /> {isBn ? "নতুন ব্যাচ (Starter)" : "Start Batch"}
          </Btn>
          {activeCircle && (canManageRoles || isAdminOrMentor) && (
            <>
              <Btn variant="ghost" onClick={() => setShowAlarmModal(true)}>
                <BellRing className="w-4 h-4 text-gold" />
                {isBn ? "পুশ অ্যালার্ম" : "Push Alarm"}
              </Btn>
              <Btn variant="ghost" onClick={() => setManageOpen(true)}>
                <Settings className="w-4 h-4" /> {isBn ? "ম্যানেজ" : "Manage"}
              </Btn>
            </>
          )}
        </div>
      </div>

      {!activeCircle ? (
        <SectionCard>
          <Empty>
            {isBn
              ? "এখনো কোনো স্টাডি ব্যাচ তৈরি হয়নি। উপরের বাটন থেকে প্রথম স্টাডি ব্যাচটি শুরু করুন!"
              : "No study batches yet. Start your first study batch using the button above!"}
          </Empty>
        </SectionCard>
      ) : (
        <>
          {/* Unread Incoming Peer Poke Banner right at top of Batch Hub */}
          {myIncomingPokes.some((p) => !p.quickReply) && (
            <div className="p-3.5 rounded-card bg-gold-soft/70 border border-gold/35 space-y-2">
              {myIncomingPokes
                .filter((p) => !p.quickReply)
                .slice(0, 2)
                .map((pk) => (
                  <div key={pk.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <p className="font-semibold text-ink">
                      👋 {pk.senderName} {isBn ? "আপনাকে Poke করেছেন:" : "poked you:"}{" "}
                      <span className="font-normal">“{pk.presetMessage}”</span>
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        isBn ? "পড়ছি 📖" : "Reading now 📖",
                        isBn ? "আজই শেষ করছি 🔥" : "Finishing today 🔥",
                        isBn ? "লাইভে দেখা হবে 🙌" : "See you live 🙌",
                      ].map((rep) => (
                        <button
                          key={rep}
                          type="button"
                          disabled={busyAction === `reply-${pk.id}`}
                          onClick={() => replyPoke(pk.id, rep)}
                          className="px-2.5 py-1 rounded-full bg-surface border border-line text-ink text-[11px] font-semibold hover:bg-surface-2 cursor-pointer"
                        >
                          {rep}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
            </div>
          )}

          {/* Single Slim 80% Batch Gate Card with Real Book Cover Thumbnail */}
          <SectionCard>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-2.5">
              <div className="flex items-center gap-3 min-w-0">
                {activeBook && (
                  <img
                    src={activeBook.coverUrl}
                    alt={activeBook.title}
                    className="w-12 h-16 rounded-lg object-cover border border-line shadow-2xs shrink-0"
                  />
                )}
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-ink">
                    {isBn ? "অধ্যায়" : "Chapter"} {cohortGate.currentGroupChapter} —{" "}
                    {isBn ? "ব্যাচ অগ্রগতি" : "Batch Progress"} {cohortGate.percent}%
                  </h2>
                  <p className="text-xs text-muted mt-0.5">
                    {cohortGate.gateMet
                      ? isBn
                        ? "লক্ষ্য পূর্ণ — পরবর্তী অধ্যায় সবার জন্য উন্মুক্ত"
                        : "Goal met — next chapter is unlocked for everyone"
                      : isBn
                      ? `পরের অধ্যায় খুলবে ৮০% হলে (${cohortGate.completedMembers}/${cohortGate.totalMembers} জন সম্পন্ন)`
                      : `Next chapter unlocks at 80% (${cohortGate.completedMembers}/${cohortGate.totalMembers} completed)`}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {!activeCircle.memberIds.includes(myUid) && (
                  <Btn onClick={() => handleJoinCircle(activeCircle.id)} busy={joining}>
                    {isBn ? "ব্যাচে যোগ দিন" : "Join Batch"}
                  </Btn>
                )}
                <Pill tone={cohortGate.gateMet ? "emerald" : "amber"}>
                  {cohortGate.percent}% / {cohortGate.thresholdPercent}%
                </Pill>
              </div>
            </div>

            <div className="relative h-2 w-full rounded-full bg-surface-2 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  cohortGate.gateMet ? "bg-brand" : "bg-gold"
                }`}
                style={{ width: `${Math.min(100, Math.max(4, cohortGate.percent))}%` }}
              />
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-ink/40"
                style={{ left: "80%" }}
                title="80% target"
              />
            </div>
          </SectionCard>

          {/* 3-Option Segmented Control — renders ONLY ONE focused view */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SegmentedPills
              value={circleSegment}
              onChange={setCircleSegment}
              options={[
                { key: "discussion", label: isBn ? "আলোচনা" : "Discussion" },
                {
                  key: "peers",
                  label: isBn
                    ? `সহপাঠী (${activeCircle.memberIds.length})`
                    : `Peers (${activeCircle.memberIds.length})`,
                },
                { key: "polls", label: isBn ? "পোল ও ডিবেট" : "Polls & Debate" },
              ]}
            />
            <Btn variant="ghost" onClick={copyInviteMessage}>
              <Share2 className="w-3.5 h-3.5" /> {isBn ? "আমন্ত্রণ লিংক" : "Invite"}
            </Btn>
          </div>

          {/* VIEW 1: DISCUSSION */}
          {circleSegment === "discussion" && (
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
          )}

          {/* VIEW 2: PEERS & POKES */}
          {circleSegment === "peers" && (
            <div className="space-y-4">
              {myIncomingPokes.length > 0 && (
                <SectionCard
                  title={
                    <span className="inline-flex items-center gap-1.5">
                      <BellRing className="w-4 h-4 text-gold" />
                      {isBn
                        ? `সহপাঠীদের রিমাইন্ডার (${myIncomingPokes.length})`
                        : `Peer Reminders (${myIncomingPokes.length})`}
                    </span>
                  }
                >
                  <div className="space-y-2">
                    {myIncomingPokes.slice(0, 4).map((pk) => (
                      <div
                        key={pk.id}
                        className="p-3 rounded-xl bg-gold-soft/50 border border-gold/25 text-xs space-y-2"
                      >
                        <p className="font-semibold text-ink">
                          {pk.senderName}: <span className="font-normal">“{pk.presetMessage}”</span>
                        </p>
                        {pk.quickReply ? (
                          <p className="text-[11px] text-brand font-semibold">
                            ✓ {pk.quickReply}
                          </p>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {[
                              "আজই শেষ করছি ইনশাআল্লাহ! 📖",
                              "অর্ধেক পড়া শেষ! 🔥",
                              "শুক্রবার দেখা হচ্ছে! 🙌",
                            ].map((rep) => (
                              <button
                                key={rep}
                                type="button"
                                disabled={busyAction === `reply-${pk.id}`}
                                onClick={() => replyPoke(pk.id, rep)}
                                className="px-2.5 py-1 rounded-full bg-surface border border-line text-ink text-[11px] font-medium hover:bg-surface-2 cursor-pointer"
                              >
                                {rep}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </SectionCard>
              )}

              <SectionCard
                title={isBn ? "সহপাঠী ও অগ্রগতি" : "Peers & Chapter Progress"}
                subtitle={
                  activeCircle.inviteCode
                    ? `${isBn ? "আমন্ত্রণ কোড:" : "Invite code:"} ${activeCircle.inviteCode}`
                    : undefined
                }
                right={
                  activeCircle.inviteCode ? (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(activeCircle.inviteCode);
                        notify(isBn ? "কোড কপি হয়েছে!" : "Invite code copied!", "ok");
                      }}
                      className="inline-flex items-center gap-1 text-xs font-mono bg-surface-2 px-2.5 py-1 rounded-full text-muted hover:text-ink cursor-pointer"
                    >
                      <Copy className="w-3 h-3" /> {activeCircle.inviteCode}
                    </button>
                  ) : undefined
                }
              >
                <div className="divide-y divide-line">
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
                    const isStarter = activeCircle.createdBy === uid;
                    const primaryRoleBadge = isCircleMentor
                      ? isBn
                        ? "মেন্টর"
                        : "Mentor"
                      : isLead
                      ? isBn
                        ? "ব্যাচ লিড"
                        : "Batch Lead"
                      : isStarter
                      ? isBn
                        ? "🚀 স্টার্টার"
                        : "🚀 Starter"
                      : isPresenter
                      ? isBn
                        ? "উপস্থাপক"
                        : "Presenter"
                      : uid === myUid
                      ? isBn
                        ? "আমি"
                        : "You"
                      : null;
                    const myVoted = activeCircle.circleLeadVotes[myUid] === uid;
                    const voteCount = Object.values(activeCircle.circleLeadVotes).filter(
                      (cand) => cand === uid
                    ).length;

                    return (
                      <div key={uid} className="py-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-medium text-ink truncate">
                              {prof?.name ?? (isBn ? "সদস্য" : "Member")}
                            </span>
                            {primaryRoleBadge && (
                              <Pill tone={isCircleMentor ? "blue" : isLead ? "amber" : "emerald"}>
                                {primaryRoleBadge}
                              </Pill>
                            )}
                            {isStarter && (isCircleMentor || isLead) && (
                              <Pill tone="slate">{isBn ? "🚀 স্টার্টার" : "🚀 Starter"}</Pill>
                            )}
                            <Pill tone={practiceDone ? "emerald" : "slate"}>
                              {practiceDone ? (isBn ? "সম্পন্ন" : "Done") : mStage}
                            </Pill>
                          </div>
                          <p className="text-xs text-muted mt-0.5 truncate">
                            {prof?.department ?? (isBn ? "সদস্য" : "Researcher")}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={busyAction === `lead-${uid}`}
                            onClick={() => voteLead(uid)}
                            title={isBn ? "ব্যাচ লিড ভোট" : "Vote Batch Lead"}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border cursor-pointer ${
                              myVoted
                                ? "bg-gold-soft border-gold/40 text-gold"
                                : "bg-surface border-line text-muted hover:text-ink"
                            }`}
                          >
                            <Star className="w-3 h-3" /> {voteCount}
                          </button>
                          {uid !== myUid && (
                            <button
                              type="button"
                              disabled={busyAction === `poke-${uid}`}
                              onClick={() =>
                                setPokeModalTarget({
                                  uid,
                                  name: prof?.name ?? (isBn ? "সহপাঠী" : "Batch Peer"),
                                })
                              }
                              className="px-2.5 py-1 rounded-full text-xs font-semibold bg-brand-soft text-brand hover:opacity-90 cursor-pointer"
                            >
                              👉 {isBn ? "Poke" : "Poke"}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </SectionCard>
            </div>
          )}

          {/* VIEW 3: POLLS & DEBATE */}
          {circleSegment === "polls" && (
            <div className="space-y-4">
              {circlePolls.length > 0 && (
                <SectionCard
                  title={
                    <span className="inline-flex items-center gap-1.5">
                      <Vote className="w-4 h-4 text-brand" />
                      {isBn ? "সাপ্তাহিক মতামত জরিপ" : "Weekly Circle Polls"}
                    </span>
                  }
                >
                  <div className="space-y-4">
                    {circlePolls.slice(0, 2).map((poll) => {
                      const totalVotes = Object.keys(poll.votesByUser).length;
                      const myChoice = poll.votesByUser[myUid];
                      return (
                        <div key={poll.id} className="space-y-2">
                          <p className="text-sm font-medium text-ink">{poll.question}</p>
                          <div className="space-y-1.5">
                            {poll.options.map((opt, idx) => {
                              const count = Object.values(poll.votesByUser).filter(
                                (v) => v === idx
                              ).length;
                              const pct =
                                totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
                              const chosen = myChoice === idx;
                              return (
                                <button
                                  key={idx}
                                  type="button"
                                  disabled={busyAction === `poll-${poll.id}`}
                                  onClick={() => votePollOption(poll.id, idx)}
                                  className={`w-full text-left px-3.5 py-2.5 rounded-xl border text-xs flex items-center justify-between transition cursor-pointer ${
                                    chosen
                                      ? "bg-brand-soft border-brand font-semibold text-brand"
                                      : "bg-surface-2/60 border-line hover:bg-surface-2 text-ink"
                                  }`}
                                >
                                  <span>{opt}</span>
                                  <span className="text-[11px] text-muted">
                                    {count} ({pct}%)
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </SectionCard>
              )}

              <SectionCard
                title={
                  <span className="inline-flex items-center gap-1.5">
                    <MessageSquare className="w-4 h-4 text-brand" />
                    {isBn ? "অধ্যায়ভিত্তিক একাডেমিক বিতর্ক" : "Scholarly Chapter Debate"}
                  </span>
                }
                subtitle={
                  activeThread
                    ? activeThread.title
                    : isBn
                    ? `অধ্যায় ${activeCircle.currentGroupChapter}-এর মূল যুক্তির পক্ষে, বিপক্ষে বা সমন্বিত সংশ্লেষণ লিখুন`
                    : `Share a support, counter or synthesis point for Chapter ${activeCircle.currentGroupChapter}`
                }
              >
                <form
                  onSubmit={postDebate}
                  className="space-y-3 bg-surface-2/60 p-4 rounded-xl border border-line mb-4"
                >
                  {!activeThread && (
                    <input
                      value={newThreadTitle}
                      onChange={(e) => setNewThreadTitle(e.target.value)}
                      placeholder={isBn ? "বিতর্কের শিরোনাম (ঐচ্ছিক)" : "Debate topic (optional)"}
                      className={inputCls}
                    />
                  )}
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { key: "support", label: isBn ? "পক্ষে যুক্তি" : "Support" },
                        { key: "counter", label: isBn ? "পাল্টা যুক্তি" : "Counter" },
                        { key: "synthesis", label: isBn ? "সংশ্লেষণ" : "Synthesis" },
                      ] as const
                    ).map((s) => (
                      <button
                        key={s.key}
                        type="button"
                        onClick={() => setStance(s.key)}
                        className={`px-3 py-1 rounded-full text-xs font-medium border cursor-pointer ${
                          stance === s.key
                            ? "bg-brand text-brand-on border-brand"
                            : "bg-surface text-ink border-line"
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
                    placeholder={
                      isBn
                        ? "তথ্য ও যুক্তিসহ আপনার সংক্ষিপ্ত মতামত লিখুন…"
                        : "Write your evidence-based argument…"
                    }
                    className={inputCls}
                  />
                  <div className="flex justify-end">
                    <Btn type="submit" busy={postingDebate}>
                      {isBn ? "মতামত যুক্ত করুন" : "Post Argument"}
                    </Btn>
                  </div>
                </form>

                <div className="space-y-2.5">
                  {threadComments.length === 0 ? (
                    <Empty>
                      {isBn
                        ? "এখনো কোনো মন্তব্য নেই — প্রথম যুক্তিটি আপনিই তুলে ধরুন!"
                        : "No comments yet — start the debate above."}
                    </Empty>
                  ) : (
                    threadComments.map((cm) => (
                      <div
                        key={cm.id}
                        className="p-3.5 rounded-xl border border-line bg-surface space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-ink">{cm.authorName}</span>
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
                                ? isBn
                                  ? "পক্ষে"
                                  : "Support"
                                : cm.stance === "counter"
                                ? isBn
                                  ? "পাল্টা"
                                  : "Counter"
                                : isBn
                                ? "সংশ্লেষণ"
                                : "Synthesis"}
                            </Pill>
                          </div>
                          <span className="text-[11px] text-muted">{shortDate(cm.createdAt)}</span>
                        </div>
                        <p className="text-xs text-ink/90 leading-relaxed whitespace-pre-wrap">
                          {cm.body}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </SectionCard>
            </div>
          )}

          {/* Manage Circle Drawer (Role Management, Gate Override, Schedule & 6-Stage Breakdown) */}
          <Drawer
            open={manageOpen}
            onClose={() => setManageOpen(false)}
            title={isBn ? `ব্যাচ ম্যানেজ — ${activeCircle.name}` : `Manage Batch — ${activeCircle.name}`}
            subtitle={
              isBn
                ? "রোল নির্ধারণ, ৮০% ব্যাচ গেট ওভাররাইড ও অধ্যায়ের ধাপ"
                : "Assign roles, batch gate override & chapter stages"
            }
          >
            <div className="space-y-5">
              {/* Gate Override */}
              <SectionCard
                title={isBn ? "৮০% ব্যাচ গেট" : "80% Batch Gate"}
                subtitle={`${cohortGate.completedMembers}/${cohortGate.totalMembers} (${cohortGate.percent}%)`}
                right={
                  !cohortGate.gateMet && (
                    <Btn
                      variant="soft"
                      busy={busyAction === "force-unlock"}
                      onClick={unlockCohortChapter}
                    >
                      <Unlock className="w-3.5 h-3.5" />
                      {isBn ? "পরের অধ্যায় আনলক" : "Unlock Next"}
                    </Btn>
                  )
                }
              >
                <p className="text-xs text-muted">
                  {isBn
                    ? `বর্তমান অধ্যায় ${cohortGate.currentGroupChapter} · মেন্টর বা অ্যাডমিন চাইলে ৮০%-এর আগেই পরবর্তী অধ্যায় খুলে দিতে পারেন।`
                    : `Chapter ${cohortGate.currentGroupChapter} · Managers can unlock the next chapter early if needed.`}
                </p>
              </SectionCard>

              {/* My 6-Stage Progress Breakdown */}
              <SectionCard
                title={isBn ? "আমার ৬-ধাপ অগ্রগতি" : "My 6-Stage Progress"}
                subtitle={currentStage}
              >
                <div className="grid grid-cols-2 gap-2">
                  {PROGRESS_STAGES.map((st) => {
                    const done = st.step <= currentStep;
                    return (
                      <div
                        key={st.key}
                        className={`p-2.5 rounded-xl border text-xs flex items-center justify-between ${
                          done
                            ? "bg-brand-soft border-brand/30 text-brand font-medium"
                            : "bg-surface-2 border-line text-muted"
                        }`}
                      >
                        <span>
                          {st.step}. {isBn ? st.bn : st.key}
                        </span>
                        {done && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                      </div>
                    );
                  })}
                </div>
              </SectionCard>

              {/* Role Assignment & Peer Buddies */}
              {canManageRoles && (
                <SectionCard
                  title={isBn ? "সদস্যদের রোল ও বাডি" : "Member Roles & Peer Buddies"}
                >
                  <div className="divide-y divide-line">
                    {activeCircle.memberIds.map((uid) => {
                      const prof = profileMap[uid];
                      const isLead = activeCircle.circleLeadId === uid;
                      const isCircleMentor = activeCircle.supervisorId === uid;
                      const isPresenter = activeSession?.presenterUserId === uid;
                      const buddyId =
                        peerBuddyByKey[
                          `${activeCircle.id}_${activeCircle.currentGroupChapter}_${uid}`
                        ] ?? "";
                      return (
                        <div key={uid} className="py-3 space-y-2">
                          <div className="text-xs font-semibold text-ink">
                            {prof?.name ?? "Member"}
                          </div>
                          <div className="flex flex-wrap gap-1.5 text-[11px]">
                            <button
                              type="button"
                              disabled={
                                isLead || busyAction === `role-assign_circle_lead-${uid}`
                              }
                              onClick={() => manageCircleRole("assign_circle_lead", uid)}
                              className="px-2.5 py-1 rounded-full bg-gold-soft text-gold font-medium disabled:opacity-40 cursor-pointer"
                            >
                              {isLead ? "✓ Lead" : isBn ? "লিড দিন" : "Set Lead"}
                            </button>
                            <button
                              type="button"
                              disabled={
                                isPresenter || busyAction === `role-assign_presenter-${uid}`
                              }
                              onClick={() => manageCircleRole("assign_presenter", uid)}
                              className="px-2.5 py-1 rounded-full bg-brand-soft text-brand font-medium disabled:opacity-40 cursor-pointer"
                            >
                              {isPresenter
                                ? "✓ Presenter"
                                : isBn
                                ? "উপস্থাপক করুন"
                                : "Set Presenter"}
                            </button>
                            {isAdminOrMentor && !isCircleMentor && (
                              <button
                                type="button"
                                disabled={busyAction === `role-assign_mentor-${uid}`}
                                onClick={() => manageCircleRole("assign_mentor", uid)}
                                className="px-2.5 py-1 rounded-full bg-surface-2 text-ink font-medium cursor-pointer"
                              >
                                {isBn ? "মেন্টর দিন" : "Set Mentor"}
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
                                className="px-2 py-1 rounded-full bg-surface border border-line text-ink text-[11px]"
                              >
                                <option value="">{isBn ? "পিয়ার বাডি…" : "Peer buddy…"}</option>
                                {activeCircle.memberIds
                                  .filter((other) => other !== uid)
                                  .map((other) => (
                                    <option key={other} value={other}>
                                      {profileMap[other]?.name ?? "Peer"}
                                    </option>
                                  ))}
                              </select>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </SectionCard>
              )}
            </div>
          </Drawer>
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
              <h3 className="text-base font-bold text-slate-900">
                🧭 {isBn ? "নতুন স্টাডি ব্যাচ তৈরি করুন" : "Start a New Study Batch"}
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-slate-400 hover:text-slate-700 font-bold"
              >
                ✕
              </button>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">
                {isBn ? "স্টাডি ব্যাচের নাম" : "Study Batch Name"}
              </label>
              <input
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={
                  isBn
                    ? "যেমন: ঢাবি সমাজবিজ্ঞান পাঠচক্র — ব্যাচ ২"
                    : "e.g. DU Sociology Reading Circle — Batch 2"
                }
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
              প্রাইভেট ব্যাচ (আমন্ত্রণ কোড লাগবে)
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
                {isBn ? "বাতিল" : "Cancel"}
              </Btn>
              <Btn type="submit" busy={creating}>
                {isBn ? "ব্যাচ শুরু করুন (Starter)" : "Start Study Batch"}
              </Btn>
            </div>
          </form>
        </div>
      )}

      {/* Join Batch Modal */}
      {showJoinModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl border border-slate-200">
            <div className="flex justify-between items-center">
              <h3 className="text-base font-bold text-slate-900">
                🔑 {isBn ? "স্টাডি ব্যাচে যোগ দিন" : "Join a Study Batch"}
              </h3>
              <button
                type="button"
                onClick={() => setShowJoinModal(false)}
                className="text-slate-400 hover:text-slate-700 font-bold"
              >
                ✕
              </button>
            </div>

            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-900">
              🎁{" "}
              {isBn
                ? "আপনার ১ম বইয়ের স্টাডি ব্যাচে সম্পূর্ণ ফ্রি অ্যাক্সেস পাবেন! অতিরিক্ত বইয়ের ব্যাচে ওয়ালেট থেকে সহজেই আনলক করা যাবে।"
                : "Your 1st Book Study Batch is 100% FREE! Additional book study batches can be unlocked directly via your wallet."}
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">
                {isBn ? "ব্যাচ নির্বাচন করুন" : "Select Study Batch"}
              </label>
              <select
                value={joinCircleId}
                onChange={(e) => setJoinCircleId(e.target.value)}
                className={inputCls}
              >
                <option value="">{isBn ? "-- ব্যাচ বেছে নিন --" : "-- Choose a Study Batch --"}</option>
                {circles.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.isPrivate ? "🔒 " : "🌐 "}
                    {c.name} — {c.bookTitle}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">
                {isBn ? "আমন্ত্রণ কোড (প্রাইভেট ব্যাচ হলে)" : "Invite Code (for private batch)"}
              </label>
              <input
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value)}
                placeholder={isBn ? "কোড থাকলে লিখুন" : "Optional invite code"}
                className={inputCls}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Btn variant="ghost" onClick={() => setShowJoinModal(false)}>
                {isBn ? "বাতিল" : "Cancel"}
              </Btn>
              <Btn
                disabled={!joinCircleId}
                busy={joining}
                onClick={() => handleJoinCircle(joinCircleId, joinCode)}
              >
                {isBn ? "যোগ দিন" : "Join Batch"}
              </Btn>
            </div>
          </div>
        </div>
      )}

      {/* Peer-to-Peer Study Poke Modal */}
      {pokeModalTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-surface rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl border border-line">
            <div className="flex justify-between items-center">
              <h3 className="text-base font-bold text-ink">
                👉 {isBn ? `${pokeModalTarget.name}-কে Poke পাঠান` : `Poke ${pokeModalTarget.name}`}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setPokeModalTarget(null);
                  setCustomPokeMsg("");
                }}
                className="text-muted hover:text-ink font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>
            <p className="text-xs text-muted">
              {isBn
                ? "ব্যাচের যেকোনো সহপাঠীকে পড়ার উৎসাহ বা লাইভ সেশনের রিমাইন্ডার হিসেবে বন্ধুসুলভ Poke পাঠান:"
                : "Send a quick study nudge or live session reminder to your batch peer:"}
            </p>
            <div className="space-y-2">
              {POKE_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={busyAction === `poke-${pokeModalTarget.uid}`}
                  onClick={() => sendFriendlyPoke(pokeModalTarget.uid, preset)}
                  className="w-full text-left px-3 py-2.5 rounded-xl border border-line bg-surface-2 hover:border-brand/50 hover:bg-brand-soft/40 text-xs font-medium text-ink transition cursor-pointer"
                >
                  {preset}
                </button>
              ))}
            </div>
            <div className="space-y-2 pt-1 border-t border-line">
              <label className="text-xs font-semibold text-muted">
                {isBn ? "অথবা নিজের বার্তা লিখুন" : "Or write a custom poke message"}
              </label>
              <div className="flex gap-2">
                <input
                  value={customPokeMsg}
                  onChange={(e) => setCustomPokeMsg(e.target.value)}
                  placeholder={isBn ? "যেমন: অধ্যায় ৩ এর নোট শেয়ার করবেন?" : "e.g. Ready for Ch 3 quiz tonight?"}
                  className={inputCls}
                />
                <Btn
                  disabled={!customPokeMsg.trim()}
                  busy={busyAction === `poke-${pokeModalTarget.uid}`}
                  onClick={() => sendFriendlyPoke(pokeModalTarget.uid, customPokeMsg)}
                >
                  {isBn ? "পাঠান" : "Send"}
                </Btn>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Facilitator / Mentor Push Notification & Ringing Push Alarm Modal */}
      {showAlarmModal && activeCircle && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSendFacilitatorAlarm}
            className="bg-surface rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl border border-line"
          >
            <div className="flex justify-between items-center">
              <h3 className="text-base font-bold text-ink flex items-center gap-2">
                <BellRing className="w-4 h-4 text-gold" />
                {isBn ? "ফ্যাসিলিটেটর পুশ নোটিফিকেশন ও অ্যালার্ম" : "Facilitator Push Notification & Alarm"}
              </h3>
              <button
                type="button"
                onClick={() => setShowAlarmModal(false)}
                className="text-muted hover:text-ink font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <SegmentedPills
              value={alarmMode}
              onChange={setAlarmMode}
              options={[
                { key: "alarm", label: isBn ? "⏰ রিংগিং পুশ অ্যালার্ম" : "⏰ Ringing Push Alarm" },
                { key: "push", label: isBn ? "🔔 সাধারণ পুশ নোটিফিকেশন" : "🔔 Standard Push" },
              ]}
            />

            <p className="text-xs text-muted">
              {alarmMode === "alarm"
                ? isBn
                  ? `ব্যাচ "${activeCircle.name}"-এর সকল সদস্যের ফোনে ও ওয়েবে উচ্চ-গুরুত্বের অ্যালার্ম রিং ও পপ-আপ ব্যানার বাজবে।`
                  : `Triggers a high-priority ringing study alarm & banner on all "${activeCircle.name}" batch members' devices.`
                : isBn
                ? `ব্যাচ "${activeCircle.name}"-এর সকল সদস্যের কাছে তাৎক্ষণিক পুশ নোটিফিকেশন যাবে।`
                : `Sends an instant push notification to all members of "${activeCircle.name}".`}
            </p>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-ink">
                {isBn ? "শিরোনাম (ঐচ্ছিক)" : "Title (optional)"}
              </label>
              <input
                value={alarmTitle}
                onChange={(e) => setAlarmTitle(e.target.value)}
                placeholder={
                  alarmMode === "alarm"
                    ? `⏰ ${activeCircle.name} — Live Study Alarm`
                    : `🔔 ${activeCircle.name} — Batch Update`
                }
                className={inputCls}
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-ink">
                {isBn ? "বার্তা" : "Alert Message"}
              </label>
              <textarea
                required
                rows={3}
                value={alarmBody}
                onChange={(e) => setAlarmBody(e.target.value)}
                placeholder={
                  isBn
                    ? "যেমন: রাত ৯টায় অধ্যায় ৩-এর লাইভ সেশন শুরু হচ্ছে! সবাই জয়েন করুন।"
                    : "e.g. Chapter 3 Live Session starts in 10 minutes! Tap to join now."
                }
                className={inputCls}
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-ink">
                {isBn ? "সময় নির্ধারণ (ফাঁকা রাখলে এখনই বাজবে)" : "Schedule Time (leave empty to ring immediately)"}
              </label>
              <input
                type="datetime-local"
                value={alarmWhen}
                onChange={(e) => setAlarmWhen(e.target.value)}
                className={inputCls}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Btn variant="ghost" onClick={() => setShowAlarmModal(false)}>
                {isBn ? "বাতিল" : "Cancel"}
              </Btn>
              <Btn type="submit" busy={sendingAlarm}>
                {alarmMode === "alarm"
                  ? isBn
                    ? "⏰ পুশ অ্যালার্ম পাঠান"
                    : "⏰ Send Push Alarm"
                  : isBn
                  ? "🔔 নোটিফিকেশন পাঠান"
                  : "🔔 Send Push"}
              </Btn>
            </div>
          </form>
        </div>
      )}

      {/* 2nd+ Book Study Batch Unlock Modal (1st Book Batch Free Policy) */}
      {unlockPrompt && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-surface rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl border border-line">
            <div className="flex justify-between items-center">
              <h3 className="text-base font-bold text-ink">
                📚 {isBn ? "নতুন বইয়ের স্টাডি ব্যাচ আনলক" : "Unlock Additional Book Study Batch"}
              </h3>
              <button
                type="button"
                onClick={() => setUnlockPrompt(null)}
                className="text-muted hover:text-ink font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>
            <p className="text-sm text-ink leading-relaxed">{unlockPrompt.message}</p>
            <div className="rounded-xl bg-surface-2 border border-line p-3 flex items-center justify-between text-xs">
              <div>
                <p className="text-muted">{isBn ? "ব্যাচ অ্যাক্সেস ফি" : "Batch Access Fee"}</p>
                <p className="text-base font-bold text-ink">৳{unlockPrompt.feeBdt.toFixed(0)}</p>
              </div>
              <div className="text-right">
                <p className="text-muted">{isBn ? "আপনার ওয়ালেট ব্যালেন্স" : "Your Wallet Balance"}</p>
                <p
                  className={`text-base font-bold ${
                    unlockPrompt.balanceBdt >= unlockPrompt.feeBdt ? "text-brand" : "text-danger"
                  }`}
                >
                  ৳{unlockPrompt.balanceBdt.toFixed(0)}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Btn variant="ghost" onClick={() => setUnlockPrompt(null)}>
                {isBn ? "পরে" : "Later"}
              </Btn>
              {unlockPrompt.balanceBdt < unlockPrompt.feeBdt && onOpenWallet && (
                <Btn
                  variant="soft"
                  onClick={() => {
                    setUnlockPrompt(null);
                    onOpenWallet();
                  }}
                >
                  💳 {isBn ? "ওয়ালেট টপ-আপ" : "Top Up Wallet"}
                </Btn>
              )}
              <Btn
                disabled={unlockPrompt.balanceBdt < unlockPrompt.feeBdt}
                busy={joining}
                onClick={() =>
                  handleJoinCircle(unlockPrompt.circleId, unlockPrompt.code, true)
                }
              >
                🔓 {isBn ? `৳${unlockPrompt.feeBdt.toFixed(0)} দিয়ে ব্যাচ আনলক করুন` : `Unlock Batch (৳${unlockPrompt.feeBdt.toFixed(0)})`}
              </Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
