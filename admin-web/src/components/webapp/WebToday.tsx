"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  CalendarClock,
  ClipboardCheck,
  Flame,
  Megaphone,
  Target,
  Users,
  X,
} from "lucide-react";
import { shortDate } from "@/lib/server";
import {
  PROGRESS_STAGES,
  computeCircleChapterGate,
  type AppLang,
  type WebWorkspaceSnapshot,
} from "@/lib/webappData";
import { Btn, HeroCard, heroBtnCls, Pill, SectionCard, StatTile } from "@/components/ui";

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
}

export default function WebToday({
  lang,
  isGuest,
  snapshot,
  selectedBookId,
  activeCircleId,
  onContinueReading,
  onNavigate,
}: Props) {
  const isBn = lang === "bn";
  const [announcementDismissed, setAnnouncementDismissed] = useState(false);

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

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      {/* Calm Greeting */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-ink tracking-tight">{greeting}</h1>
          <p className="text-sm text-muted mt-0.5">
            {isBn
              ? "আজকের পাঠ ও সার্কেল কার্যক্রম এক নজরে"
              : "Your focused reading & circle overview for today"}
          </p>
        </div>
        {activeCircle && (
          <Pill tone="emerald">
            <Users className="w-3.5 h-3.5" />
            {activeCircle.name}
          </Pill>
        )}
      </div>

      {/* Dismissible Announcement Banner (Shown ONLY on Today) */}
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

      {/* Hero Card: Single Primary CTA -> Continue Reading */}
      {activeBook ? (
        <HeroCard
          eyebrow={isBn ? "পড়া চালিয়ে যান" : "Continue Reading"}
          title={
            currentChapter
              ? `${activeBook.title} — ${isBn ? "অধ্যায়" : "Ch."} ${currentChapter.chapterNo}: ${currentChapter.title}`
              : activeBook.title
          }
          body={
            <div className="flex flex-wrap items-center gap-3 text-xs sm:text-sm">
              <span>
                {activeBook.author}
              </span>
              <span>·</span>
              <span>
                {isBn
                  ? `ব্যক্তিগত অগ্রগতি ${myChapterProgressPct}%`
                  : `Personal progress ${myChapterProgressPct}%`}
              </span>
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

      {/* 2-Column Stat Tiles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <StatTile
          icon={Target}
          label={isBn ? "সার্কেল কোহর্ট অগ্রগতি" : "Circle Cohort Progress"}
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
              ? "একটি স্টাডি সার্কেলে যোগ দিন"
              : "Join a study circle to sync progress"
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
                ? "এখনো কোনো নির্ধারিত সেশন নেই। সার্কেল মেন্টর নতুন সময় নির্ধারণ করবেন।"
                : "No live session scheduled yet. Your circle mentor will post the next time."}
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
