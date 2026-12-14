"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlarmClock,
  ArrowRight,
  BellRing,
  BookOpen,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Flame,
  Megaphone,
  Sparkles,
  Target,
  Users,
  X,
} from "lucide-react";
import { shortDate } from "@/lib/server";
import {
  PROGRESS_STAGES,
  buildFallbackBookCoverDataUri,
  computeCircleChapterGate,
  type AppLang,
  type WebWorkspaceSnapshot,
} from "@/lib/webappData";
import { Btn, HeroCard, heroBtnCls, inputCls, Pill, SectionCard, StatTile } from "@/components/ui";

interface Props {
  lang: AppLang;
  isGuest: boolean;
  snapshot: WebWorkspaceSnapshot;
  selectedBookId: string;
  activeCircleId: string;
  onContinueReading: (bookId: string, chapterNo: number) => void;
  onNavigate: (
    tab: "read" | "circle" | "practice" | "me",
    sub?: string
  ) => void;
  onOpenPromoBookBatch?: (bookId: string) => void;
}

const PERSONAL_ALARM_KEY = "sparc.personal_study_alarm.v1";

interface PersonalAlarmPref {
  enabled: boolean;
  time: string; // HH:MM
  label: string;
  lastFiredDate?: string;
}

function playGentleAlarmChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.14, ctx.currentTime + idx * 0.18);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.18 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.18);
      osc.stop(ctx.currentTime + idx * 0.18 + 0.36);
    });
  } catch {
    // Ignore audio context autoplay restrictions
  }
}

export default function WebToday({
  lang,
  isGuest,
  snapshot,
  selectedBookId,
  activeCircleId,
  onContinueReading,
  onNavigate,
  onOpenPromoBookBatch,
}: Props) {
  const isBn = lang === "bn";
  const [announcementDismissed, setAnnouncementDismissed] = useState(false);
  const [promoIdx, setPromoIdx] = useState(0);

  // Personal Study Alarm state
  const [alarmPref, setAlarmPref] = useState<PersonalAlarmPref>({
    enabled: false,
    time: "20:30",
    label: "30-min Focused Chapter Reading",
  });
  const [alarmRingingNow, setAlarmRingingNow] = useState(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(PERSONAL_ALARM_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as PersonalAlarmPref;
        setAlarmPref({
          enabled: Boolean(parsed.enabled),
          time: parsed.time || "20:30",
          label: parsed.label || "30-min Focused Chapter Reading",
          lastFiredDate: parsed.lastFiredDate,
        });
      }
    } catch {
      // Ignore storage error
    }
  }, []);

  const saveAlarmPref = (next: PersonalAlarmPref) => {
    setAlarmPref(next);
    try {
      window.localStorage.setItem(PERSONAL_ALARM_KEY, JSON.stringify(next));
    } catch {
      // Ignore
    }
    if (next.enabled && typeof window !== "undefined" && "Notification" in window) {
      if (Notification.permission === "default") {
        Notification.requestPermission().catch(() => null);
      }
    }
  };

  useEffect(() => {
    if (!alarmPref.enabled) return;
    const id = window.setInterval(() => {
      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      const today = now.toISOString().slice(0, 10);
      if (hhmm === alarmPref.time && alarmPref.lastFiredDate !== today) {
        const updated = { ...alarmPref, lastFiredDate: today };
        saveAlarmPref(updated);
        setAlarmRingingNow(true);
        playGentleAlarmChime();
        if ("Notification" in window && Notification.permission === "granted") {
          new Notification("⏰ SPARC Personal Study Alarm", {
            body: alarmPref.label || "Time for your daily study batch reading!",
          });
        }
      }
    }, 15_000);
    return () => window.clearInterval(id);
  }, [alarmPref]);

  const myJoinedBookIds = useMemo(() => {
    const s = new Set<string>();
    snapshot.circles.forEach((c) => {
      if (c.memberIds.includes(snapshot.meProfile.id) && c.bookId) {
        s.add(c.bookId);
      }
    });
    return s;
  }, [snapshot.circles, snapshot.meProfile.id]);

  const promoBooks = useMemo(() => {
    const unjoined = snapshot.books.filter((b) => !myJoinedBookIds.has(b.id));
    return unjoined.length > 0 ? unjoined : snapshot.books;
  }, [snapshot.books, myJoinedBookIds]);

  useEffect(() => {
    if (promoBooks.length <= 1) return;
    const t = window.setInterval(() => {
      setPromoIdx((i) => (i + 1) % promoBooks.length);
    }, 5500);
    return () => window.clearInterval(t);
  }, [promoBooks.length]);

  const activeCircle = useMemo(() => {
    return (
      snapshot.circles.find((c) => c.id === activeCircleId) ??
      snapshot.circles.find((c) => c.memberIds.includes(snapshot.meProfile.id)) ??
      snapshot.circles[0] ??
      null
    );
  }, [snapshot.circles, activeCircleId, snapshot.meProfile.id]);

  const activeBook = useMemo(() => {
    if (activeCircle) {
      const cb = snapshot.books.find((b) => b.id === activeCircle.bookId);
      if (cb) return cb;
    }
    return (
      snapshot.books.find((b) => b.id === selectedBookId) ??
      snapshot.books[0] ??
      null
    );
  }, [snapshot.books, activeCircle, selectedBookId]);

  const gate = useMemo(
    () =>
      computeCircleChapterGate(
        activeCircle,
        activeBook,
        snapshot.publicMemberChapterStages,
        snapshot.myProgress,
        snapshot.meProfile.role || snapshot.meProfile.baseRole,
        isGuest ? null : snapshot.meProfile.id
      ),
    [
      activeCircle,
      activeBook,
      snapshot.publicMemberChapterStages,
      snapshot.myProgress,
      snapshot.meProfile,
      isGuest,
    ]
  );

  const currentChapter = useMemo(() => {
    if (!activeBook || activeBook.chapters.length === 0) return null;
    const chNo = gate.currentGroupChapter || 1;
    return (
      activeBook.chapters.find((c) => c.chapterNo === chNo) ??
      activeBook.chapters[0]
    );
  }, [activeBook, gate.currentGroupChapter]);

  const myChapterProgressPct = useMemo(() => {
    if (!currentChapter) return 0;
    const prog = snapshot.myProgress.find(
      (p) =>
        p.chapterId === currentChapter.id ||
        (activeCircle &&
          p.circleId === activeCircle.id &&
          p.chapterNo === currentChapter.chapterNo)
    );
    if (!prog) return 0;
    const step = PROGRESS_STAGES.find((s) => s.key === prog.status)?.step ?? 1;
    return Math.round(((step - 1) / 5) * 100);
  }, [snapshot.myProgress, currentChapter, activeCircle]);

  const nextSession = useMemo(() => {
    const circleIds = new Set(snapshot.circles.map((c) => c.id));
    const preferred =
      snapshot.sessions.find((s) => s.circleId === activeCircle?.id) ??
      snapshot.sessions.find((s) => circleIds.has(s.circleId)) ??
      snapshot.sessions[0] ??
      null;
    return preferred;
  }, [snapshot.sessions, snapshot.circles, activeCircle?.id]);

  const greeting = useMemo(() => {
    const h = new Date().getHours();
    const first = (snapshot.meProfile.name || (isBn ? "পাঠক" : "Scholar")).split(/\s+/)[0];
    if (isBn) {
      if (h < 12) return `শুভ সকাল, ${first}`;
      if (h < 17) return `শুভ অপরাহ্ন, ${first}`;
      return `শুভ সন্ধ্যা, ${first}`;
    }
    if (h < 12) return `Good morning, ${first}`;
    if (h < 17) return `Good afternoon, ${first}`;
    return `Good evening, ${first}`;
  }, [snapshot.meProfile.name, isBn]);

  const cust = snapshot.customization;
  const noticeText = isBn
    ? cust.announcementBn || cust.announcementEn
    : cust.announcementEn || cust.announcementBn;

  const questionCount = currentChapter?.questions.length ?? 0;
  const currentPromoBook = promoBooks[promoIdx % Math.max(promoBooks.length, 1)] ?? null;
  const hasFreeFirstSlot = myJoinedBookIds.size === 0;

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      {/* Personal Study Alarm Ringing Banner */}
      {alarmRingingNow && (
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-card bg-amber-50 border-2 border-amber-400 text-amber-950 shadow-md">
          <div className="flex items-center gap-3">
            <BellRing className="w-5 h-5 text-amber-600 animate-bounce shrink-0" />
            <div>
              <p className="text-sm font-bold">
                {isBn ? "⏰ আপনার পার্সোনাল স্টাডি অ্যালার্ম বাজছে!" : "⏰ Your Personal Study Alarm is ringing!"}
              </p>
              <p className="text-xs">{alarmPref.label}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {activeBook && (
              <Btn
                onClick={() => {
                  setAlarmRingingNow(false);
                  onContinueReading(activeBook.id, currentChapter?.chapterNo ?? 1);
                }}
              >
                {isBn ? "এখনই পড়ুন" : "Start Reading"}
              </Btn>
            )}
            <Btn variant="ghost" onClick={() => setAlarmRingingNow(false)}>
              {isBn ? "বন্ধ করুন" : "Dismiss"}
            </Btn>
          </div>
        </div>
      )}

      {/* Calm Greeting */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-ink tracking-tight">{greeting}</h1>
          <p className="text-sm text-muted mt-0.5">
            {isBn
              ? "আজকের পাঠ ও স্টাডি ব্যাচ কার্যক্রম এক নজরে"
              : "Your focused reading & study batch overview for today"}
          </p>
        </div>
        {activeCircle && (
          <Pill tone="emerald">
            <Users className="w-3.5 h-3.5" />
            {activeCircle.name}
          </Pill>
        )}
      </div>

      {/* Dismissible Announcement Banner */}
      {cust.showAnnouncement && noticeText && !announcementDismissed && (
        <div className="flex items-center gap-3 px-4 py-3 rounded-card bg-gold-soft border border-gold/25 text-ink shadow-card">
          <Megaphone className="w-4 h-4 text-gold shrink-0" />
          <p className="text-xs sm:text-sm font-medium flex-1">{noticeText}</p>
          <button
            type="button"
            onClick={() => setAnnouncementDismissed(true)}
            aria-label="Dismiss announcement"
            className="p-1 rounded-full text-muted hover:text-ink hover:bg-surface-2 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Hero Card with Real Book Cover Thumbnail */}
      {activeBook ? (
        <HeroCard
          eyebrow={isBn ? "পড়া চালিয়ে যান" : "Continue Reading"}
          title={
            currentChapter
              ? `${activeBook.title} — ${isBn ? "অধ্যায়" : "Ch."} ${currentChapter.chapterNo}: ${currentChapter.title}`
              : activeBook.title
          }
          body={
            <div className="flex items-center gap-3.5 pt-1">
              <img
                src={activeBook.coverUrl || buildFallbackBookCoverDataUri(activeBook.title, activeBook.author, 0)}
                alt={activeBook.title}
                className="w-14 h-20 rounded-xl object-cover border border-white/25 shadow-md shrink-0"
              />
              <div className="space-y-1 text-xs sm:text-sm">
                <p className="font-medium">{activeBook.author}</p>
                <p className="opacity-90">
                  {isBn
                    ? `ব্যক্তিগত অগ্রগতি ${myChapterProgressPct}% · ১ম বইয়ের ব্যাচ ফ্রি`
                    : `Personal progress ${myChapterProgressPct}% · 1st Book Batch Free`}
                </p>
              </div>
            </div>
          }
          progress={myChapterProgressPct}
          action={
            <button
              type="button"
              onClick={() =>
                onContinueReading(
                  activeBook.id,
                  currentChapter?.chapterNo ?? 1
                )
              }
              className={heroBtnCls}
            >
              <BookOpen className="w-4 h-4" />
              {isBn ? "পড়া চালিয়ে যান" : "Continue Reading"}
              <ArrowRight className="w-4 h-4" />
            </button>
          }
        />
      ) : (
        <SectionCard
          title={isBn ? "লাইব্রেরি প্রস্তুত হচ্ছে" : "Your library is waiting"}
          subtitle={
            isBn
              ? "শুরু করতে Read ট্যাব থেকে আপনার প্রথম একাডেমিক বই নির্বাচন করুন।"
              : "Open the Read tab to choose your first academic book or PDF."
          }
          right={
            <Btn onClick={() => onNavigate("read")}>
              {isBn ? "বই দেখুন" : "Browse Read"}
            </Btn>
          }
        >
          <p className="text-sm text-muted">
            {isBn
              ? "কোনো বই নির্বাচিত হলে এখানেই আপনার চলমান অধ্যায় দেখা যাবে।"
              : "Once a book is available, your active chapter and reading progress will appear here."}
          </p>
        </SectionCard>
      )}

      {/* Auto-Sliding Multi-Book Study Batch Discovery Carousel Banner */}
      {currentPromoBook && snapshot.books.length > 0 && (
        <div className="rounded-card border border-brand/25 bg-gradient-to-r from-brand-soft/80 via-surface to-gold-soft/50 p-4 shadow-card">
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
            <img
              src={
                currentPromoBook.coverUrl ||
                buildFallbackBookCoverDataUri(currentPromoBook.title, currentPromoBook.author, promoIdx)
              }
              alt={currentPromoBook.title}
              className="w-16 h-24 rounded-xl object-cover border border-line shadow-sm shrink-0"
            />
            <div className="flex-1 min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-brand text-brand-on">
                  <Sparkles className="w-3 h-3" />
                  {isBn ? currentPromoBook.promoBadgeBn : currentPromoBook.promoBadgeEn}
                </span>
                <Pill tone={hasFreeFirstSlot || myJoinedBookIds.has(currentPromoBook.id) ? "emerald" : "amber"}>
                  {hasFreeFirstSlot || myJoinedBookIds.has(currentPromoBook.id)
                    ? isBn
                      ? "🎁 ১ম বইয়ের ব্যাচ ফ্রি"
                      : "🎁 1st Book Batch Free"
                    : isBn
                    ? `নতুন বইয়ের ব্যাচ · ৳${currentPromoBook.batchFeeBdt}`
                    : `Additional Book Batch · BDT ${currentPromoBook.batchFeeBdt}`}
                </Pill>
              </div>
              <h3 className="text-sm sm:text-base font-bold text-ink truncate">
                {currentPromoBook.title}
              </h3>
              <p className="text-xs text-muted line-clamp-2">
                {isBn
                  ? currentPromoBook.promoHeadlineBn || currentPromoBook.subtitle
                  : currentPromoBook.promoHeadlineEn || currentPromoBook.subtitle}
              </p>
            </div>

            <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
              {promoBooks.length > 1 && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setPromoIdx((i) => (i - 1 + promoBooks.length) % promoBooks.length)}
                    className="p-1.5 rounded-lg border border-line bg-surface hover:bg-surface-2 text-ink cursor-pointer"
                    aria-label="Previous batch"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPromoIdx((i) => (i + 1) % promoBooks.length)}
                    className="p-1.5 rounded-lg border border-line bg-surface hover:bg-surface-2 text-ink cursor-pointer"
                    aria-label="Next batch"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              <Btn
                onClick={() => {
                  if (onOpenPromoBookBatch) {
                    onOpenPromoBookBatch(currentPromoBook.id);
                  } else {
                    onNavigate("circle");
                  }
                }}
              >
                {isBn ? "ব্যাচে যুক্ত হোন →" : "Join Batch →"}
              </Btn>
            </div>
          </div>
        </div>
      )}

      {/* 2-Column Stat Tiles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <StatTile
          icon={Target}
          label={isBn ? "স্টাডি ব্যাচ অগ্রগতি" : "Study Batch Progress"}
          value={`${gate.percent}% / ${gate.thresholdPercent}%`}
          hint={
            activeCircle
              ? gate.gateMet
                ? isBn
                  ? `অধ্যায় ${gate.currentGroupChapter} লক্ষ্য পূর্ণ — পরবর্তী অধ্যায় উন্মুক্ত`
                  : `Ch. ${gate.currentGroupChapter} goal met — next chapter unlocked`
                : isBn
                ? `${gate.completedMembers}/${gate.totalMembers} জন শেষ করেছে · পরের অধ্যায় খুলবে ৮০% হলে`
                : `${gate.completedMembers}/${gate.totalMembers} completed · Unlocks next at 80%`
              : isBn
              ? "একটি স্টাডি ব্যাচে যোগ দিন"
              : "Join a study batch to sync progress"
          }
          onClick={() => onNavigate("circle")}
        >
          <div className="mt-3 h-1.5 w-full rounded-full bg-surface-2 overflow-hidden">
            <div
              className="h-full bg-brand rounded-full transition-all"
              style={{ width: `${Math.min(100, gate.percent)}%` }}
            />
          </div>
        </StatTile>

        <StatTile
          icon={Flame}
          label={isBn ? "পাঠের স্ট্রিক ও পয়েন্ট" : "Reading Streak & Points"}
          value={`${snapshot.meProfile.streakDays} ${isBn ? "দিন" : "days"}`}
          hint={
            isBn
              ? `${snapshot.meProfile.points} পয়েন্ট · দৈনিক লক্ষ্য ${snapshot.meProfile.dailyGoalMinutes} মিনিট`
              : `${snapshot.meProfile.points} pts · Daily goal ${snapshot.meProfile.dailyGoalMinutes} min`
          }
          onClick={() => onNavigate("me", "leaderboard")}
        />
      </div>

      {/* Personal Study Alarm Setter */}
      <SectionCard
        title={
          <span className="inline-flex items-center gap-2">
            <AlarmClock className="w-4 h-4 text-brand" />
            {isBn ? "⏰ পার্সোনাল স্টাডি অ্যালার্ম" : "⏰ Personal Study Alarm"}
          </span>
        }
        subtitle={
          isBn
            ? "নিজের সুবিধামতো প্রতিদিনের পড়ার অ্যালার্ম সময় নির্ধারণ করুন"
            : "Set your own daily study reminder alarm on this device"
        }
        right={
          <Pill tone={alarmPref.enabled ? "emerald" : "slate"}>
            {alarmPref.enabled
              ? isBn
                ? `চালু (${alarmPref.time})`
                : `Active (${alarmPref.time})`
              : isBn
              ? "বন্ধ"
              : "Off"}
          </Pill>
        }
      >
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <input
            type="time"
            value={alarmPref.time}
            onChange={(e) => saveAlarmPref({ ...alarmPref, time: e.target.value })}
            className={`${inputCls} sm:w-36 font-bold`}
          />
          <input
            value={alarmPref.label}
            onChange={(e) => saveAlarmPref({ ...alarmPref, label: e.target.value })}
            placeholder={isBn ? "অ্যালার্ম নোট (যেমন: অধ্যায় ৩ পড়া)" : "Study target label..."}
            className={`${inputCls} flex-1`}
          />
          <Btn
            variant={alarmPref.enabled ? "ghost" : "primary"}
            onClick={() => saveAlarmPref({ ...alarmPref, enabled: !alarmPref.enabled })}
          >
            {alarmPref.enabled
              ? isBn
                ? "অ্যালার্ম বন্ধ করুন"
                : "Turn Off"
              : isBn
              ? "⏰ অ্যালার্ম চালু করুন"
              : "⏰ Enable Alarm"}
          </Btn>
        </div>
      </SectionCard>

      {/* Focused Bottom Row: Next Live Session + Today's Exercise */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <SectionCard
          title={
            <span className="inline-flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-brand" />
              {isBn ? "পরবর্তী লাইভ সেশন" : "Next Live Session"}
            </span>
          }
          right={
            <Btn variant="ghost" onClick={() => onNavigate("practice", "live")}>
              {isBn ? "লাইভ রুম" : "Live Room"}
            </Btn>
          }
        >
          {nextSession ? (
            <div className="space-y-1.5">
              <p className="text-sm font-medium text-ink">{nextSession.title}</p>
              <p className="text-xs text-muted">
                {shortDate(nextSession.scheduledAt)} ·{" "}
                {isBn ? "উপস্থাপক:" : "Presenter:"} {nextSession.presenterName}
              </p>
            </div>
          ) : (
            <p className="text-sm text-muted">
              {isBn
                ? "এখনো কোনো নির্ধারিত সেশন নেই। ব্যাচ মেন্টর নতুন সময় নির্ধারণ করবেন।"
                : "No live session scheduled yet. Your batch mentor will post the next time."}
            </p>
          )}
        </SectionCard>

        <SectionCard
          title={
            <span className="inline-flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-gold" />
              {isBn ? "আজকের অনুশীলনী" : "Today's Exercise"}
            </span>
          }
          right={
            <Btn variant="ghost" onClick={() => onNavigate("practice", "practice")}>
              {isBn ? "অনুশীলন খুলুন" : "Open Practice"}
            </Btn>
          }
        >
          {currentChapter ? (
            <div className="space-y-1.5">
              <p className="text-sm font-medium text-ink">
                {isBn ? "অধ্যায়" : "Chapter"} {currentChapter.chapterNo}: {currentChapter.title}
              </p>
              <p className="text-xs text-muted">
                {questionCount > 0
                  ? isBn
                    ? `${questionCount}টি প্রশ্ন প্রস্তুত — গেম বা কুইজ মোডে অনুশীলন করুন`
                    : `${questionCount} questions ready — practice in quiz or game mode`
                  : isBn
                  ? "রিডিং প্রাকটিস ও গেম মোড এখানে উপলব্ধ"
                  : "Reading practice and gamified modes available"}
              </p>
            </div>
          ) : (
            <p className="text-sm text-muted">
              {isBn
                ? "প্রথমে একটি বই নির্বাচন করলে অধ্যায়ের অনুশীলনী দেখা যাবে।"
                : "Select a book to view its chapter exercises."}
            </p>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
