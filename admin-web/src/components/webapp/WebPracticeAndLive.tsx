"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  ExternalLink,
  Flag,
  KeyRound,
  LayoutGrid,
  ListChecks,
  Play,
  Presentation,
  RefreshCw,
  Settings,
  ShieldCheck,
  Star,
  Trophy,
  Unlock,
  Video,
} from "lucide-react";
import { friendlyError, server, shortDate } from "@/lib/server";
import {
  addLiveSessionPdf,
  computeCircleChapterGate,
  deleteLiveSessionPdf,
  saveSingleQuestionAnswer,
  type AppLang,
  type ProgressStage,
  type QuizReleaseMode,
  type WebBook,
  type WebChapter,
  type WebCircle,
  type WebCustomization,
  type WebDiscussionPost,
  type WebGamifiedRun,
  type WebLiveSessionFile,
  type WebProfile,
  type WebProgress,
  type WebQuestion,
  type WebQuizDuel,
  type WebSession,
} from "@/lib/webappData";
import {
  Btn,
  Card,
  Drawer,
  Empty,
  HeroCard,
  heroBtnCls,
  Pill,
  SectionCard,
  SegmentedPills,
  inputCls,
} from "@/components/ui";
import GamifiedPracticeArena from "@/components/webapp/GamifiedPracticeArena";
import CircleDiscussionPanel from "@/components/webapp/CircleDiscussionPanel";

interface Props {
  lang?: AppLang;
  initialSubTab?: "practice" | "live";
  myUid: string;
  myRole?: string;
  myName: string;
  myPoints?: number;
  myBadges?: string[];
  profiles?: WebProfile[];
  gamifiedRuns?: WebGamifiedRun[];
  quizDuels?: WebQuizDuel[];
  customization: WebCustomization;
  books: WebBook[];
  circles: WebCircle[];
  activeCircleId: string;
  onSelectCircleId: (id: string) => void;
  selectedChapterNo: number;
  onSelectChapterNo: (no: number) => void;
  myProgress: WebProgress[];
  publicMemberChapterStages?: Record<string, Record<number, Record<string, ProgressStage>>>;
  sessions: WebSession[];
  liveSessionFiles?: WebLiveSessionFile[];
  circleDiscussions?: WebDiscussionPost[];
  notify: (msg: string, tone?: "ok" | "err") => void;
  onRefresh: () => void;
}

interface InstantCheckResult {
  locked: boolean;
  is_auto_scored: boolean;
  is_correct: boolean;
  awarded_marks: number | null;
  max_marks: number;
  correct_answer: string;
  explanation_bn: string;
  explanation_en: string;
  model_points: string[];
}

const QUESTION_TYPE_META: Record<
  string,
  { bn: string; en: string; emoji: string; placeholder: string }
> = {
  fill_blank: {
    bn: "শূন্যস্থান পূরণ",
    en: "Fill in the Blank",
    emoji: "✏️",
    placeholder: "শূন্যস্থান লিখুন…",
  },
  one_word: {
    bn: "এক কথায় উত্তর",
    en: "One Word",
    emoji: "🔤",
    placeholder: "এক শব্দে বা সংক্ষিপ্ত পরিভাষায় উত্তর লিখুন…",
  },
  mcq: {
    bn: "বহুনির্বাচনী (MCQ)",
    en: "MCQ",
    emoji: "🔘",
    placeholder: "",
  },
  true_false: {
    bn: "সত্য / মিথ্যা",
    en: "True / False",
    emoji: "⚖️",
    placeholder: "",
  },
  matching: {
    bn: "ভিজ্যুয়াল মিলকরণ",
    en: "Matching",
    emoji: "🔗",
    placeholder: "1-c, 2-d, 3-a, 4-b",
  },
  short_answer: {
    bn: "সংক্ষিপ্ত উত্তর",
    en: "Short Answer",
    emoji: "📝",
    placeholder: "পাঠ্যবইয়ের আলোকে সংক্ষিপ্ত ও সুস্পষ্ট উত্তর লিখুন…",
  },
  compare: {
    bn: "তুলনামূলক বিশ্লেষণ",
    en: "Compare",
    emoji: "⚖️",
    placeholder: "তুলনার প্রতিটি মানদণ্ড উল্লেখ করে পার্থক্য ও সাদৃশ্য লিখুন…",
  },
  scenario: {
    bn: "পরিস্থিতিভিত্তিক কেস",
    en: "Scenario",
    emoji: "🧭",
    placeholder: "বইয়ের যুক্তি ও প্রমাণের আলোকে উক্ত পরিস্থিতির জবাব দিন…",
  },
  application: {
    bn: "প্রায়োগিক অনুশীলন",
    en: "Application",
    emoji: "🛠️",
    placeholder: "বাস্তব গবেষণা বা কাজের ক্ষেত্রে কীভাবে প্রয়োগ করবেন তা লিখুন…",
  },
  critical_thinking: {
    bn: "সমালোচনামূলক চিন্তন",
    en: "Critical Thinking",
    emoji: "💡",
    placeholder: "আপনার যুক্তিসংগত মতামত, বাস্তব প্রেক্ষাপট ও সমাধানের উপায় লিখুন…",
  },
};

function resolveQuestionCategory(q: WebQuestion): string {
  const c = (q.category ?? "").trim().toLowerCase();
  if (c in QUESTION_TYPE_META) return c;
  if (c.includes("fill")) return "fill_blank";
  if (c.includes("one")) return "one_word";
  if (c.includes("true") || c.includes("false")) return "true_false";
  if (c.includes("match")) return "matching";
  if (c.includes("compare")) return "compare";
  if (c.includes("scenario") || c.includes("case")) return "scenario";
  if (c.includes("applic")) return "application";
  if (c.includes("critical")) return "critical_thinking";
  const sec = (q.sectionCode ?? "").toUpperCase();
  if (sec === "A") return "fill_blank";
  if (sec === "B") return "one_word";
  if (sec === "C") return "mcq";
  if (sec === "D") return "true_false";
  if (sec === "E") return "matching";
  return q.isAutoScored ? (q.options.length > 0 ? "mcq" : "fill_blank") : "short_answer";
}

function cleanPrimaryPromptBn(q: WebQuestion): string {
  let text = (q.promptBn ?? "").trim();
  if (q.bookPageRef) {
    const escaped = q.bookPageRef.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    text = text.replace(new RegExp(`\\s*\\[${escaped}\\]\\s*$`), "").trim();
  }
  if (q.promptEn && q.promptEn.trim()) {
    const enTrim = q.promptEn.trim();
    const suffix = `\n(${enTrim})`;
    if (text.endsWith(suffix)) {
      text = text.slice(0, -suffix.length).trim();
    }
    // Also strip inline trailing "(English...)" when promptEn already holds the English prompt
    text = text.replace(/\s*\([A-Za-z0-9][^()]*\)\s*$/, "").trim();
  }
  return text || q.promptEn || "";
}

function resolveBilingualPrompts(q: WebQuestion): { primaryText: string; secondaryBn: string } {
  const cleanBn = cleanPrimaryPromptBn(q);
  const cleanEn = (q.promptEn ?? "").trim();
  if (cleanEn && cleanEn !== cleanBn) {
    return { primaryText: cleanEn, secondaryBn: cleanBn };
  }
  // If promptBn had "বাংলা (English)" and promptEn was empty, extract English first
  const parenMatch = cleanBn.match(/^(.*[\u0980-\u09FF].*?)\s*\(([A-Za-z0-9][^()]{8,})\)\s*$/);
  if (parenMatch) {
    return { primaryText: parenMatch[2].trim(), secondaryBn: parenMatch[1].trim() };
  }
  return { primaryText: cleanEn || cleanBn, secondaryBn: "" };
}

function splitOptionEnBn(raw: string): { mainEn: string; subBn: string } {
  const trimmed = raw.trim();
  // Format A: "English — বাংলা"
  const dashIdx = trimmed.indexOf(" — ");
  if (dashIdx > 0) {
    const left = trimmed.slice(0, dashIdx).trim();
    const right = trimmed.slice(dashIdx + 3).trim();
    if (/[\u0980-\u09FF]/.test(right)) {
      return { mainEn: left, subBn: right };
    }
  }
  // Format B: "বাংলা (English)"
  const pm = trimmed.match(/^(.*[\u0980-\u09FF].*?)\s*\(([A-Za-z0-9][^()]{3,})\)\s*$/);
  if (pm) {
    return { mainEn: pm[2].trim(), subBn: pm[1].trim() };
  }
  return { mainEn: trimmed, subBn: "" };
}

function parseNumberedClauses(src: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!src) return out;
  const regex = /\((\d+)\)\s*(.+?)(?=\s*(?:\|\s*)?\(\d+\)|$)/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(src)) !== null) {
    const num = m[1];
    const lbl = m[2].replace(/[\s|.;,]+$/, "").trim();
    if (num && lbl && !out[num]) {
      out[num] = lbl;
    }
  }
  return out;
}

function extractMatchingItems(q: WebQuestion): { num: string; labelEn: string; labelBn: string }[] {
  const enMap = parseNumberedClauses((q.promptEn ?? "").trim());
  const bnMap = parseNumberedClauses((q.promptBn ?? "").trim());
  const nums = Array.from(new Set([...Object.keys(enMap), ...Object.keys(bnMap)])).sort(
    (a, b) => Number(a) - Number(b)
  );
  if (nums.length >= 2) {
    return nums.map((num) => {
      const en = enMap[num] ?? "";
      const bnRaw = (bnMap[num] ?? "").replace(/\s*\([A-Za-z0-9][^()]*\)\s*$/, "").trim();
      if (en) {
        return { num, labelEn: en, labelBn: bnRaw !== en ? bnRaw : "" };
      }
      return { num, labelEn: bnRaw || `Item ${num}`, labelBn: "" };
    });
  }
  const count = Math.max(q.options.length, q.maxMarks, 4);
  return Array.from({ length: count }, (_, idx) => ({
    num: String(idx + 1),
    labelEn: `Premise ${idx + 1}`,
    labelBn: `বাম কলামের বিষয় (${idx + 1})`,
  }));
}

function parseMatchingAnswerMap(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  const regex = /(\d+)\s*[-:=–>.)]+\s*([a-zA-Z])/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(raw || "")) !== null) {
    out[m[1]] = m[2].toLowerCase();
  }
  return out;
}

function serializeMatchingAnswerMap(
  items: { num: string }[],
  map: Record<string, string>
): string {
  return items
    .filter((it) => map[it.num])
    .map((it) => `${it.num}-${map[it.num]}`)
    .join(", ");
}

function extractOptionKey(opt: string, index: number): { key: string; cleanText: string } {
  const m = opt.trim().match(/^\(([a-zA-Z])\)\s*(.*)$/);
  if (m) {
    return { key: m[1].toLowerCase(), cleanText: m[2].trim() };
  }
  const fallbackKey = String.fromCharCode(97 + index);
  return { key: fallbackKey, cleanText: opt.trim() };
}

function deterministicShuffle(opts: string[], seedStr: string): string[] {
  const copy = [...opts];
  let hash = 0;
  for (let i = 0; i < seedStr.length; i++) {
    hash = (hash * 31 + seedStr.charCodeAt(i)) | 0;
  }
  for (let i = copy.length - 1; i > 0; i--) {
    hash = (hash * 1664525 + 1013904223) | 0;
    const j = Math.abs(hash) % (i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function formatSeconds(sec: number): string {
  const safe = Math.max(0, sec);
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function formatCountdownUntil(isoTarget: string | null | undefined, nowMs: number): string {
  if (!isoTarget) return "মেন্টরের ঘোষণার পর";
  const diffSec = Math.max(0, Math.floor((new Date(isoTarget).getTime() - nowMs) / 1000));
  if (diffSec <= 0) return "এখনই উন্মুক্ত হচ্ছে…";
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (hrs > 0) return `${hrs} ঘণ্টা ${mins} মিনিট পর`;
  return `${mins} মিনিট ${secs} সেকেন্ড পর`;
}

function buildSlideEmbedUrl(url: string): string {
  const clean = url.trim();
  if (!clean) return "";
  // Google Slides: convert /edit or /view to /embed
  const gSlidesMatch = clean.match(/https:\/\/docs\.google\.com\/presentation\/d\/([a-zA-Z0-9_-]+)/);
  if (gSlidesMatch) {
    return `https://docs.google.com/presentation/d/${gSlidesMatch[1]}/embed?start=false&loop=false&delayms=5000`;
  }
  // Google Drive file preview
  const gDriveMatch = clean.match(/https:\/\/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (gDriveMatch) {
    return `https://drive.google.com/file/d/${gDriveMatch[1]}/preview`;
  }
  // Canva view -> embed
  if (clean.includes("canva.com/design/") && !clean.includes("embed")) {
    return clean.includes("?") ? `${clean}&embed` : `${clean}?embed`;
  }
  return clean;
}

export default function WebPracticeAndLive({
  lang = "en",
  initialSubTab = "practice",
  myUid,
  myRole = "member",
  myName,
  myPoints = 0,
  myBadges = [],
  profiles = [],
  gamifiedRuns = [],
  quizDuels = [],
  customization,
  books,
  circles,
  activeCircleId,
  onSelectCircleId,
  selectedChapterNo,
  onSelectChapterNo,
  myProgress,
  publicMemberChapterStages = {},
  sessions,
  liveSessionFiles = [],
  circleDiscussions = [],
  notify,
  onRefresh,
}: Props) {
  const isBn = lang === "bn";
  const [subTab, setSubTab] = useState<"practice" | "live">(initialSubTab);
  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);
  const [manageOpen, setManageOpen] = useState(false);
  const [selectedBookIdOverride, setSelectedBookIdOverride] = useState<string>("");

  // Exercise Studio 2.0 Navigation States
  const [stageScreen, setStageScreen] = useState<"launchpad" | "player" | "result">("launchpad");
  const [viewMode, setViewMode] = useState<"card" | "sheet">("card");
  const [currentIdx, setCurrentIdx] = useState<number>(0);
  const [activeMatchingLeft, setActiveMatchingLeft] = useState<string>("1");
  const [flaggedIds, setFlaggedIds] = useState<Record<string, boolean>>({});
  const [instantFeedbackByQ, setInstantFeedbackByQ] = useState<Record<string, InstantCheckResult>>({});
  const [checkingInstantQId, setCheckingInstantQId] = useState<string>("");
  const [submittedQuestionIds, setSubmittedQuestionIds] = useState<Record<string, boolean>>({});
  const [savingQuestionId, setSavingQuestionId] = useState<string>("");
  const [resultFilter, setResultFilter] = useState<"all" | "wrong" | "lo">("all");

  const [checkedSections, setCheckedSections] = useState<string[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [ratings, setRatings] = useState<number[]>([4, 4, 4]);
  const [reattemptMode, setReattemptMode] = useState(false);
  const [remainingTimerSec, setRemainingTimerSec] = useState<number | null>(null);
  const [nowTickMs, setNowTickMs] = useState<number>(() => Date.now());

  const [busyStage, setBusyStage] = useState(false);
  const [submittingQuiz, setSubmittingQuiz] = useState(false);
  const [savingRatings, setSavingRatings] = useState(false);
  const [embedLiveOpen, setEmbedLiveOpen] = useState(false);
  const [slideUrlInput, setSlideUrlInput] = useState("");
  const [selectedPresenterId, setSelectedPresenterId] = useState("");
  const [savingSlide, setSavingSlide] = useState(false);
  const [uploadingSlidePdf, setUploadingSlidePdf] = useState(false);
  const [activeSessionPdfUrl, setActiveSessionPdfUrl] = useState<string>("");
  const [liveSplitPdfOpen, setLiveSplitPdfOpen] = useState<boolean>(false);
  const [unlockingGate, setUnlockingGate] = useState(false);
  const [showSlideEmbed, setShowSlideEmbed] = useState(true);

  const preferredCircle = useMemo(() => {
    const byExplicit = circles.find((c) => c.id === activeCircleId);
    if (byExplicit) return byExplicit;
    const withQuestions = circles.find((c) => {
      const b = books.find((bk) => bk.id === c.bookId);
      return b?.chapters.some((ch) => ch.questions.length > 0);
    });
    return (
      withQuestions ??
      circles.find((c) => c.memberIds.includes(myUid)) ??
      circles[0] ??
      null
    );
  }, [circles, activeCircleId, books, myUid]);

  const activeBook: WebBook | null = useMemo(() => {
    if (selectedBookIdOverride) {
      const b = books.find((bk) => bk.id === selectedBookIdOverride);
      if (b) return b;
    }
    if (preferredCircle) {
      const b = books.find((bk) => bk.id === preferredCircle.bookId);
      if (b) return b;
    }
    return books.find((bk) => bk.chapters.some((ch) => ch.questions.length > 0)) ?? books[0] ?? null;
  }, [books, selectedBookIdOverride, preferredCircle]);

  const activeCircle: WebCircle | null = useMemo(() => {
    if (activeBook) {
      const matching =
        circles.find((c) => c.id === activeCircleId && c.bookId === activeBook.id) ??
        circles.find((c) => c.bookId === activeBook.id && c.memberIds.includes(myUid)) ??
        circles.find((c) => c.bookId === activeBook.id);
      if (matching) return matching;
    }
    return preferredCircle;
  }, [circles, activeCircleId, activeBook, myUid, preferredCircle]);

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

  const canManageLive = useMemo(() => {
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

  const activeChapter: WebChapter | null = useMemo(() => {
    if (!activeBook) return null;
    const maxCh = cohortGate.isManagerBypass
      ? Number.MAX_SAFE_INTEGER
      : cohortGate.maxUnlockedChapterNo;
    const safeNo = Math.min(selectedChapterNo, maxCh);
    return (
      activeBook.chapters.find((c) => c.chapterNo === safeNo) ??
      activeBook.chapters[0] ??
      null
    );
  }, [activeBook, selectedChapterNo, cohortGate]);

  const currentProgress = useMemo(() => {
    if (!activeCircle || !activeChapter) return null;
    return (
      myProgress.find(
        (p) => p.circleId === activeCircle.id && p.chapterNo === activeChapter.chapterNo
      ) ?? null
    );
  }, [myProgress, activeCircle, activeChapter]);

  const isSubmitted =
    currentProgress?.status === "Exercises Submitted" ||
    currentProgress?.status === "Learning Verified";

  const quizMode: QuizReleaseMode = activeChapter?.quizMode ?? "instant_on_submit";
  const isAnswerReleased = useMemo(() => {
    if (!activeChapter) return true;
    if (quizMode !== "delayed_publish") return true;
    if (activeChapter.answerKeyPublished) return true;
    if (activeChapter.answerPublishAt && new Date(activeChapter.answerPublishAt).getTime() <= nowTickMs) {
      return true;
    }
    return false;
  }, [activeChapter, quizMode, nowTickMs]);

  // Reset per-chapter state cleanly when switching chapters
  useEffect(() => {
    const initialAns = currentProgress?.submittedAnswers ?? {};
    setCheckedSections(currentProgress?.completedSections ?? []);
    setAnswers(initialAns);
    const savedMap: Record<string, boolean> = {};
    Object.entries(initialAns).forEach(([qid, val]) => {
      if ((val ?? "").trim()) savedMap[qid] = true;
    });
    setSubmittedQuestionIds(savedMap);
    setInstantFeedbackByQ({});
    setCurrentIdx(0);
    setReattemptMode(false);
    setRemainingTimerSec(null);
    if (currentProgress?.selfRatings && currentProgress.selfRatings.length > 0) {
      setRatings(currentProgress.selfRatings);
    } else if (activeChapter && activeChapter.learningOutcomes.length > 0) {
      setRatings(activeChapter.learningOutcomes.map(() => 4));
    } else {
      setRatings([4, 4, 4]);
    }
    setStageScreen(isSubmitted ? "result" : "launchpad");
  }, [activeChapter?.id, isSubmitted]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep submitted answers synced if updated remotely
  useEffect(() => {
    if (currentProgress?.submittedAnswers && Object.keys(currentProgress.submittedAnswers).length > 0) {
      setAnswers((prev) => ({ ...currentProgress.submittedAnswers, ...prev }));
      setSubmittedQuestionIds((prev) => {
        const next = { ...prev };
        Object.entries(currentProgress.submittedAnswers).forEach(([qid, val]) => {
          if ((val ?? "").trim()) next[qid] = true;
        });
        return next;
      });
    }
  }, [currentProgress?.submittedAnswers]);

  // Live 1s ticker for Timed Quiz OR Delayed Publish Countdown
  useEffect(() => {
    const needsDelayedTick =
      stageScreen === "result" && quizMode === "delayed_publish" && !isAnswerReleased;
    const needsQuizTimer = stageScreen === "player" && remainingTimerSec !== null && remainingTimerSec > 0;
    if (!needsDelayedTick && !needsQuizTimer) return;

    const id = window.setInterval(() => {
      setNowTickMs(Date.now());
      if (needsQuizTimer) {
        setRemainingTimerSec((prev) => {
          if (prev === null) return null;
          if (prev <= 1) return 0;
          return prev - 1;
        });
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [stageScreen, quizMode, isAnswerReleased, remainingTimerSec]);

  // Auto-refresh once when scheduled publish time arrives so unlocked Answer Key loads!
  useEffect(() => {
    if (
      quizMode === "delayed_publish" &&
      activeChapter?.answerPublishAt &&
      !activeChapter.answerKeyPublished &&
      new Date(activeChapter.answerPublishAt).getTime() <= nowTickMs &&
      activeChapter.questions.every((q) => !q.correctAnswer)
    ) {
      onRefresh();
    }
  }, [quizMode, activeChapter, nowTickMs, onRefresh]);

  const ensureCircleForBook = async (): Promise<string> => {
    if (activeCircle && (!activeBook || activeCircle.bookId === activeBook.id)) {
      if (myUid && !activeCircle.memberIds.includes(myUid)) {
        await server()
          .from("study_circle_members")
          .upsert({ circle_id: activeCircle.id, user_id: myUid, invite_status: "joined" });
      }
      return activeCircle.id;
    }
    if (!activeBook) throw new Error("প্রথমে একটি বই নির্বাচন করুন।");
    const sb = server();
    const { data: created, error } = await sb
      .from("study_circles")
      .insert({
        name: `${activeBook.title} — পাঠচক্র`,
        book_id: activeBook.id,
        created_by: myUid,
        circle_lead_id: myUid,
        min_members_required: activeBook.minMembersRequired || 5,
        status: "active",
      })
      .select("id")
      .single();
    if (error) throw error;
    const cid = String((created as { id?: string } | null)?.id ?? "");
    if (cid) {
      await sb
        .from("study_circle_members")
        .upsert({ circle_id: cid, user_id: myUid, invite_status: "joined" });
      onSelectCircleId(cid);
    }
    return cid;
  };

  const declareStage = async (stageLabel: "Reading in Progress" | "Reading Completed") => {
    if (!activeChapter) return;
    if (!myUid) {
      notify("অগ্রগতি সংরক্ষণ করতে সাইন ইন করুন।", "err");
      return;
    }
    setBusyStage(true);
    try {
      const cid = await ensureCircleForBook();
      const payload: Record<string, unknown> = {
        circle_id: cid,
        user_id: myUid,
        chapter_id: activeChapter.id,
        chapter_no: activeChapter.chapterNo,
        status: stageLabel,
        completed_sections: checkedSections,
      };
      if (stageLabel === "Reading Completed") {
        payload.reading_completed_at = new Date().toISOString();
      }
      const { error } = await server()
        .from("chapter_progress")
        .upsert(payload, { onConflict: "circle_id,user_id,chapter_no" });
      if (error) throw error;
      notify(
        stageLabel === "Reading Completed"
          ? "🎉 অভিনন্দন! পড়া সম্পন্ন ঘোষিত হয়েছে!"
          : "✓ পাঠের অগ্রগতি সংরক্ষিত হয়েছে!",
        "ok"
      );
      onRefresh();
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setBusyStage(false);
    }
  };

  const submitSingleQuestionNow = async (q: WebQuestion, andAdvance = false) => {
    if (!activeChapter) return;
    const val = (answers[q.id] ?? "").trim();
    if (!val) {
      notify(isBn ? "সাবমিট করার আগে আপনার উত্তর লিখুন বা নির্বাচন করুন।" : "Please enter or select an answer before submitting.", "err");
      return;
    }
    setSavingQuestionId(q.id);
    try {
      if (myUid) {
        const cid = await ensureCircleForBook();
        await saveSingleQuestionAnswer({
          circleId: cid,
          chapterId: activeChapter.id,
          questionId: q.id,
          answer: val,
        });
      }
      setSubmittedQuestionIds((prev) => ({ ...prev, [q.id]: true }));
      notify(isBn ? "✓ এই প্রশ্নের উত্তর সাবমিট ও সংরক্ষিত হয়েছে।" : "✓ Answer submitted and saved.", "ok");
      if (andAdvance && viewMode === "card" && currentIdx < activeChapter.questions.length - 1) {
        window.setTimeout(() => {
          setCurrentIdx((i) => Math.min(i + 1, activeChapter.questions.length - 1));
        }, 260);
      }
    } catch (e) {
      notify(friendlyError(e), "err");
    } finally {
      setSavingQuestionId("");
    }
  };

  const submitExercises = async (isReattempt = false) => {
    if (!activeChapter) return;
    if (!myUid) {
      notify("অনুশীলনী জমা দিতে অনুগ্রহ করে সাইন ইন করুন।", "err");
      return;
    }
    setSubmittingQuiz(true);
    try {
      const sb = server();
      const cid = await ensureCircleForBook();
      let progressId = currentProgress?.id ?? "";
      if (!progressId) {
        const { data: upserted, error: ue } = await sb
          .from("chapter_progress")
          .upsert(
            {
              circle_id: cid,
              user_id: myUid,
              chapter_id: activeChapter.id,
              chapter_no: activeChapter.chapterNo,
              status: "Reading Completed",
              completed_sections: checkedSections,
              reading_completed_at: new Date().toISOString(),
            },
            { onConflict: "circle_id,user_id,chapter_no" }
          )
          .select("id")
          .single();
        if (ue) throw ue;
        progressId = String((upserted as { id?: string } | null)?.id ?? "");
      } else if (
        !isReattempt &&
        currentProgress &&
        !["Reading Completed", "Exercises Submitted", "Learning Verified"].includes(
          currentProgress.status
        )
      ) {
        await sb
          .from("chapter_progress")
          .update({
            status: "Reading Completed",
            reading_completed_at: new Date().toISOString(),
          })
          .eq("id", progressId);
      }

      const answerList = activeChapter.questions.map((q) => ({
        question_id: q.id,
        answer: (answers[q.id] ?? "").trim(),
      }));

      const { data, error } = await sb.rpc("submit_chapter_exercises", {
        p_progress_id: progressId,
        p_answers: answerList,
        p_is_reattempt: isReattempt,
      });
      if (error) throw error;
      const score = (data as { auto_score?: number } | null)?.auto_score ?? 0;
      setReattemptMode(false);
      setRemainingTimerSec(null);
      setStageScreen("result");

      if (quizMode === "delayed_publish" && !isAnswerReleased) {
        notify("🔒 আপনার উত্তরপত্র নিরাপদে জমা হয়েছে! নির্ধারিত সময়ে ফলাফল ও উত্তরপত্র প্রকাশিত হবে।", "ok");
      } else {
        notify(
          isReattempt
            ? `🔄 পুনঃচেষ্টা সংরক্ষিত হয়েছে! নতুন অটো-স্কোর: ${score}`
            : `✅ অনুশীলনী সফলভাবে জমা হয়েছে! তাৎক্ষণিক অটো-স্কোর: ${score}`,
          "ok"
        );
      }
      onRefresh();
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setSubmittingQuiz(false);
    }
  };

  // Auto-submit if countdown timer reaches 0
  useEffect(() => {
    if (remainingTimerSec === 0 && stageScreen === "player" && !submittingQuiz && !isSubmitted) {
      notify("⏱️ নির্ধারিত সময় শেষ! আপনার উত্তরপত্র স্বয়ংক্রিয়ভাবে জমা হচ্ছে…", "ok");
      void submitExercises(false);
    }
  }, [remainingTimerSec]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveSelfRatings = async () => {
    if (!currentProgress?.id) {
      notify("প্রথমে পাঠ শুরু বা অনুশীলনী জমা দিন।", "err");
      return;
    }
    setSavingRatings(true);
    try {
      const { error } = await server()
        .from("chapter_progress")
        .update({ self_ratings: ratings })
        .eq("id", currentProgress.id);
      if (error) throw error;
      notify("⭐ আপনার শিখনফল আত্মমূল্যায়ন সংরক্ষিত হয়েছে!", "ok");
      onRefresh();
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setSavingRatings(false);
    }
  };

  const startExercisePlayer = (forReattempt = false) => {
    if (!activeChapter) return;
    if (forReattempt) {
      setReattemptMode(true);
      const firstAutoIdx = activeChapter.questions.findIndex((q) => q.isAutoScored);
      setCurrentIdx(firstAutoIdx >= 0 ? firstAutoIdx : 0);
    } else {
      setCurrentIdx(0);
    }
    if (
      !isSubmitted &&
      (activeChapter.quizTimeLimitMinutes ?? 0) > 0 &&
      remainingTimerSec === null
    ) {
      setRemainingTimerSec((activeChapter.quizTimeLimitMinutes ?? 20) * 60);
    }
    setStageScreen("player");
  };

  // Category Breakdown Counts for Launchpad & Scorecard
  const questions = activeChapter?.questions ?? [];
  const categoryStats = useMemo(() => {
    const counts = {
      fill_blank: { q: 0, marks: 0, earned: 0 },
      one_word: { q: 0, marks: 0, earned: 0 },
      mcq: { q: 0, marks: 0, earned: 0 },
      true_false: { q: 0, marks: 0, earned: 0 },
      matching: { q: 0, marks: 0, earned: 0 },
      open: { q: 0, marks: 0, earned: 0 },
    };
    questions.forEach((q) => {
      const cat = resolveQuestionCategory(q);
      const bucket =
        cat === "fill_blank"
          ? counts.fill_blank
          : cat === "one_word"
          ? counts.one_word
          : cat === "mcq"
          ? counts.mcq
          : cat === "true_false"
          ? counts.true_false
          : cat === "matching"
          ? counts.matching
          : counts.open;
      bucket.q += 1;
      bucket.marks += q.maxMarks;
      if (q.isAutoScored) {
        bucket.earned += currentProgress?.awardedMarksByQId?.[q.id] ?? 0;
      } else {
        bucket.earned += currentProgress?.openQuestionScores?.[q.id] ?? 0;
      }
    });
    return counts;
  }, [questions, currentProgress]);

  const autoMaxMarks = useMemo(
    () => questions.filter((q) => q.isAutoScored).reduce((s, q) => s + q.maxMarks, 0),
    [questions]
  );
  const openMaxMarks = useMemo(
    () => questions.filter((q) => !q.isAutoScored).reduce((s, q) => s + q.maxMarks, 0),
    [questions]
  );
  const answeredCount = useMemo(
    () => questions.filter((q) => (answers[q.id] ?? "").trim().length > 0).length,
    [questions, answers]
  );

  // Live Sessions Helpers
  const circleSessions = useMemo(
    () => (activeCircle ? sessions.filter((s) => s.circleId === activeCircle.id) : sessions),
    [sessions, activeCircle]
  );

  const activeChapterSession = useMemo(() => {
    const targetCh = activeChapter?.chapterNo ?? activeCircle?.currentGroupChapter ?? 1;
    return (
      circleSessions.find((s) => (s.chapterNo ?? 1) === targetCh) ??
      circleSessions[0] ??
      null
    );
  }, [circleSessions, activeChapter, activeCircle]);

  const liveMeetingUrl = useMemo(() => {
    return (
      activeChapterSession?.meetingUrl ||
      circleSessions[0]?.meetingUrl ||
      activeCircle?.defaultMeetingUrl ||
      `${customization.customJitsiUrl}/SPARC_${(activeCircle?.id ?? "Cohort").slice(0, 8)}`
    );
  }, [activeChapterSession, circleSessions, activeCircle, customization.customJitsiUrl]);
  const isJitsiRoom = useMemo(
    () =>
      /jit\.si|jitsi/i.test(liveMeetingUrl) ||
      (customization.customJitsiUrl && liveMeetingUrl.startsWith(customization.customJitsiUrl)),
    [liveMeetingUrl, customization.customJitsiUrl]
  );

  const upsertLiveSlide = async (overrideSlideUrl?: string, overridePresenterId?: string) => {
    if (!activeCircle) return;
    const chNo = activeChapter?.chapterNo ?? activeCircle.currentGroupChapter ?? 1;
    const cleanUrl = (overrideSlideUrl ?? slideUrlInput).trim();
    const presenterToSave = overridePresenterId ?? (selectedPresenterId || activeChapterSession?.presenterUserId || null);
    if (!cleanUrl && !overridePresenterId) {
      notify("স্লাইড লিংক দিন অথবা পিডিএফ ফাইল আপলোড করুন।", "err");
      return;
    }
    setSavingSlide(true);
    try {
      const { error } = await server().rpc("upsert_live_session_slide_rpc", {
        p_circle_id: activeCircle.id,
        p_chapter_no: chNo,
        p_slide_url: cleanUrl || null,
        p_presenter_user_id: presenterToSave,
        p_title: `${activeCircle.name} — অধ্যায় ${chNo} লাইভ সেশন`,
      });
      if (error) throw error;
      if (!overridePresenterId) setSlideUrlInput("");
      notify("✓ লাইভ সেশন স্লাইড ও উপস্থাপক সংরক্ষিত হয়েছে!", "ok");
      onRefresh();
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setSavingSlide(false);
    }
  };

  const uploadLiveSlidePdf = async (file: File) => {
    if (!activeCircle) return;
    setUploadingSlidePdf(true);
    try {
      const chNo = activeChapter?.chapterNo ?? activeCircle.currentGroupChapter ?? 1;
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const storagePath = `session-slides/${activeCircle.id}/ch${chNo}_${Date.now()}_${safeName}`;
      const sb = server();
      const up = await sb.storage.from("sparc-books").upload(storagePath, file, {
        upsert: true,
        contentType: file.type || "application/pdf",
      });
      if (up.error) throw up.error;
      const pubUrl = sb.storage.from("sparc-books").getPublicUrl(storagePath).data.publicUrl;
      await addLiveSessionPdf({
        circleId: activeCircle.id,
        chapterNo: chNo,
        title: file.name.replace(/\.pdf$/i, "") || `Ch ${chNo} Presentation PDF`,
        fileName: file.name,
        fileUrl: pubUrl,
        fileSizeBytes: file.size,
      });
      setActiveSessionPdfUrl(pubUrl);
      setLiveSplitPdfOpen(true);
      notify("✓ লাইভ সেশনের পিডিএফ ফাইল সফলভাবে আপলোড হয়েছে!", "ok");
      onRefresh();
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setUploadingSlidePdf(false);
    }
  };

  const attachSessionSlide = async (sessionId: string) => {
    if (!slideUrlInput.trim()) return;
    setSavingSlide(true);
    try {
      const { error } = await server()
        .from("online_sessions")
        .update({
          slide_upload_url: slideUrlInput.trim(),
          slide_uploaded_at: new Date().toISOString(),
        })
        .eq("id", sessionId);
      if (error) throw error;
      setSlideUrlInput("");
      notify("✓ প্রেজেন্টেশন স্লাইড লিংক যুক্ত হয়েছে!", "ok");
      onRefresh();
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setSavingSlide(false);
    }
  };

  const unlockCohortChapter = async () => {
    if (!activeCircle) return;
    setUnlockingGate(true);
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
      setUnlockingGate(false);
    }
  };

  // Interactive Question Body Renderer (Inline Fill-in-Blank, Visual Connector Matching, Shuffled MCQ, etc.)
  const renderInteractiveQuestionCard = (q: WebQuestion, showHeader = true) => {
    const seqIdx = questions.findIndex((item) => item.id === q.id);
    const displayNo = seqIdx >= 0 ? seqIdx + 1 : q.questionNo;
    const cat = resolveQuestionCategory(q);
    const meta = QUESTION_TYPE_META[cat] ?? QUESTION_TYPE_META.short_answer;
    const val = answers[q.id] ?? "";
    const chapterLocked = isSubmitted && !(reattemptMode && q.isAutoScored);
    const isIndividuallySubmitted = Boolean(submittedQuestionIds[q.id]) && !chapterLocked;
    const locked = chapterLocked || isIndividuallySubmitted;
    const { primaryText, secondaryBn } = resolveBilingualPrompts(q);
    const awarded =
      isSubmitted && isAnswerReleased && !reattemptMode
        ? currentProgress?.awardedMarksByQId?.[q.id]
        : undefined;

    const diff = (q.difficulty ?? "Moderate").toLowerCase();
    const diffLabel = diff.includes("easy")
      ? isBn ? "🟢 সহজ" : "🟢 Easy"
      : diff.includes("challeng") || diff.includes("hard")
      ? isBn ? "🔴 কঠিন" : "🔴 Challenging"
      : isBn ? "🟡 মাঝারি" : "🟡 Moderate";
    const domainLabel =
      (q.domain ?? "").toLowerCase().includes("prac")
        ? isBn ? "🛠️ প্রায়োগিক" : "🛠️ Practical"
        : isBn ? "📘 তাত্ত্বিক" : "📘 Theoretical";

    const effectivePageRef = (() => {
      const direct = (q.bookPageRef ?? "").trim();
      if (direct) return direct;
      const fromPrompt = `${q.promptBn ?? ""} ${q.promptEn ?? ""}`.match(
        /\[((?:pp?\.?|পৃষ্ঠা|পৃ\.?|PDF)\s*[^\[\]]+)\]/i
      );
      if (fromPrompt?.[1]) return fromPrompt[1].trim();
      const printed = (activeChapter?.printedPages ?? "").trim();
      const pdf = (activeChapter?.pdfPages ?? "").trim();
      if (printed && pdf) {
        const pLbl = /^pp?\./i.test(printed) ? printed : `pp. ${printed}`;
        const pdfClean = pdf.replace(/^PDF\s*/i, "");
        return `${pLbl} (PDF ${pdfClean})`;
      }
      if (printed) return /^pp?\./i.test(printed) ? printed : `pp. ${printed}`;
      if (activeChapter?.totalPages) return `pp. 1–${Math.max(1, activeChapter.totalPages)}`;
      return "";
    })();

    const displayOptions =
      cat === "mcq" && activeChapter?.shuffleOptions
        ? deterministicShuffle(q.options, `${myUid || "guest"}:${q.id}`)
        : q.options;

    return (
      <div key={q.id} className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs space-y-4">
        {showHeader && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-[#0F5132] text-white">
                {isBn ? `প্রশ্ন ${displayNo}` : `Q${displayNo}`}
              </span>
              <Pill tone={q.isAutoScored ? "emerald" : "blue"}>
                {meta.emoji} {isBn ? `অংশ ${q.sectionCode}: ${meta.bn}` : `Sec ${q.sectionCode}: ${meta.en}`}
              </Pill>
              {effectivePageRef && (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-amber-50 border border-amber-300 text-amber-950">
                  📖 {isBn ? `বইয়ের পৃষ্ঠা: ${effectivePageRef}` : `Book Page: ${effectivePageRef}`}
                </span>
              )}
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-50 border border-slate-200 text-slate-700">
                {diffLabel}
              </span>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-50 border border-slate-200 text-slate-700">
                {domainLabel}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {awarded != null && q.isAutoScored && (
                <span
                  className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold ${
                    awarded >= q.maxMarks
                      ? "bg-emerald-100 text-emerald-950"
                      : awarded > 0
                      ? "bg-amber-100 text-amber-950"
                      : "bg-red-100 text-red-800"
                  }`}
                >
                  {awarded >= q.maxMarks
                    ? `✓ Correct (+${awarded}/${q.maxMarks})`
                    : awarded > 0
                    ? `⚡ Partial (+${awarded}/${q.maxMarks})`
                    : `✗ Wrong (0/${q.maxMarks})`}
                </span>
              )}
              <span className="px-3 py-0.5 rounded-full text-xs font-extrabold bg-slate-100 text-slate-800 border border-slate-200">
                {isBn ? `মান: ${q.maxMarks}` : `Marks: ${q.maxMarks}`}
              </span>
            </div>
          </div>
        )}

        {/* Question Prompt: ALWAYS English First (Dark Bold) + Bengali Translation Below (Lighter Muted) */}
        {cat === "fill_blank" ? (
          <div className="space-y-2 p-4 rounded-2xl bg-[#F8F7F4] border border-emerald-200/80">
            <div className="text-base font-bold text-slate-900 leading-loose">
              {/_{2,}/.test(primaryText) ? (
                primaryText.split(/(_{2,})/g).map((seg, sIdx) =>
                  /^_{2,}$/.test(seg) ? (
                    <input
                      key={sIdx}
                      type="text"
                      disabled={locked}
                      value={val}
                      onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                      placeholder="Type answer…"
                      className="inline-block w-44 px-3 py-1 mx-1.5 rounded-xl border-2 border-[#0F5132] bg-emerald-50/90 text-[#0F5132] font-extrabold text-sm text-center shadow-xs focus:outline-none focus:bg-white"
                    />
                  ) : (
                    <React.Fragment key={sIdx}>{seg}</React.Fragment>
                  )
                )
              ) : (
                <>
                  <p className="mb-2">{primaryText}</p>
                  <input
                    type="text"
                    disabled={locked}
                    value={val}
                    onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                    placeholder="Type missing word/number…"
                    className={`${inputCls} bg-white font-bold`}
                  />
                </>
              )}
            </div>
            {secondaryBn && (
              <p className="text-xs font-normal text-slate-400 leading-relaxed">
                {secondaryBn.replace(/_{2,}/g, val.trim() ? `[ ${val.trim()} ]` : "[ ______ ]")}
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-1">
            <p className="text-base font-bold text-slate-900 leading-relaxed">{primaryText}</p>
            {secondaryBn && (
              <p className="text-xs font-normal text-slate-400 leading-relaxed">{secondaryBn}</p>
            )}
          </div>
        )}

        {cat === "one_word" && (
          <input
            type="text"
            disabled={locked}
            value={val}
            onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
            placeholder={isBn ? meta.placeholder : "Enter one-word / short term answer…"}
            className={`${inputCls} bg-[#F8F7F4] py-3 text-sm font-bold border-slate-300`}
          />
        )}

        {cat === "true_false" && (
          <div className="grid grid-cols-2 gap-3">
            {[
              { value: "True", en: "✓ True", bn: "সত্য" },
              { value: "False", en: "✗ False", bn: "মিথ্যা" },
            ].map((tf) => {
              const norm = val.trim().toLowerCase();
              const chosen =
                tf.value === "True"
                  ? norm === "true" || norm === "সত্য"
                  : norm === "false" || norm === "মিথ্যা";
              return (
                <button
                  key={tf.value}
                  type="button"
                  disabled={locked}
                  onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: tf.value }))}
                  className={`py-3 px-4 rounded-2xl border-2 text-left transition flex items-center justify-between ${
                    locked ? "opacity-80 cursor-not-allowed" : "cursor-pointer"
                  } ${
                    chosen
                      ? "bg-[#0F5132] border-[#0F5132] text-white shadow-sm"
                      : "bg-[#F8F7F4] border-slate-200 hover:border-emerald-300 text-slate-900"
                  }`}
                >
                  <span className="text-sm font-extrabold">{tf.en}</span>
                  <span className={`text-xs ${chosen ? "text-emerald-100" : "text-slate-400"}`}>{tf.bn}</span>
                </button>
              );
            })}
          </div>
        )}

        {cat === "matching" &&
          (() => {
            const leftItems = extractMatchingItems(q);
            const rightChoices = (q.options.length > 0 ? q.options : ["(a)", "(b)", "(c)", "(d)"]).map(
              (o, i) => {
                const parsed = extractOptionKey(o, i);
                const split = splitOptionEnBn(parsed.cleanText);
                return { ...parsed, mainEn: split.mainEn, subBn: split.subBn };
              }
            );
            const pairMap = parseMatchingAnswerMap(val);
            const rowCount = Math.max(leftItems.length, rightChoices.length);
            const pairColors = [
              "bg-[#0F5132] text-white border-[#0F5132]",
              "bg-blue-700 text-white border-blue-700",
              "bg-amber-600 text-white border-amber-600",
              "bg-purple-700 text-white border-purple-700",
            ];

            return (
              <div className="space-y-3 p-4 rounded-2xl bg-[#F8F7F4] border border-slate-200">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-600">
                    {isBn
                      ? "🔗 ৩-কলাম ক্রস-ম্যাচিং: বাম কলামের আইটেম সিলেক্ট করে ডান কলামের সঠিক উত্তরে ক্লিক করুন"
                      : "🔗 3-Column Cross-Matching: Select an item in Column A, then click its match in Column B"}
                  </p>
                  {Object.keys(pairMap).length > 0 && !locked && (
                    <button
                      type="button"
                      onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: "" }))}
                      className="text-[11px] font-bold text-red-600 hover:underline cursor-pointer"
                    >
                      {isBn ? "সব রিসেট ✕" : "Clear All ✕"}
                    </button>
                  )}
                </div>

                {/* 3-Column Table Header */}
                <div className="grid grid-cols-12 gap-2 px-1 text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                  <div className="col-span-5">Column A (Premise)</div>
                  <div className="col-span-2 text-center">Match</div>
                  <div className="col-span-5">Column B (Options)</div>
                </div>

                {/* 3-Column Aligned Rows */}
                <div className="space-y-2">
                  {Array.from({ length: rowCount }).map((_, rIdx) => {
                    const left = leftItems[rIdx];
                    const right = rightChoices[rIdx];
                    const isFocused = left ? activeMatchingLeft === left.num : false;
                    const pairedKey = left ? pairMap[left.num] : undefined;
                    const badgeTone = pairColors[rIdx % pairColors.length];
                    const usedByNums = right
                      ? Object.entries(pairMap)
                          .filter(([, v]) => v === right.key)
                          .map(([k]) => k)
                      : [];

                    return (
                      <div key={rIdx} className="grid grid-cols-12 gap-2 items-stretch">
                        {/* Column 1: Left Premise */}
                        <div className="col-span-5 flex">
                          {left ? (
                            <button
                              type="button"
                              disabled={locked}
                              onClick={() => setActiveMatchingLeft(left.num)}
                              className={`w-full flex items-start gap-2 p-2.5 rounded-xl border text-left transition ${
                                locked ? "cursor-default" : "cursor-pointer"
                              } ${
                                isFocused
                                  ? "border-2 border-[#0F5132] bg-emerald-50 shadow-2xs"
                                  : pairedKey
                                  ? "border-emerald-300 bg-white"
                                  : "border-slate-200 bg-white hover:border-slate-300"
                              }`}
                            >
                              <span
                                className={`w-6 h-6 rounded-lg text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5 ${
                                  pairedKey ? badgeTone : "bg-slate-200 text-slate-900"
                                }`}
                              >
                                {left.num}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block text-xs font-bold text-slate-900 leading-snug">
                                  {left.labelEn}
                                </span>
                                {left.labelBn && (
                                  <span className="block text-[11px] font-normal text-slate-400 leading-snug mt-0.5">
                                    {left.labelBn}
                                  </span>
                                )}
                              </span>
                            </button>
                          ) : (
                            <div className="w-full" />
                          )}
                        </div>

                        {/* Column 2: Center Match Connector Slot */}
                        <div className="col-span-2 flex items-center justify-center">
                          {left ? (
                            pairedKey ? (
                              <button
                                type="button"
                                disabled={locked}
                                title={locked ? "" : "Click to unpair"}
                                onClick={() => {
                                  if (locked) return;
                                  const nextMap = { ...pairMap };
                                  delete nextMap[left.num];
                                  setAnswers((prev) => ({
                                    ...prev,
                                    [q.id]: serializeMatchingAnswerMap(leftItems, nextMap),
                                  }));
                                  setActiveMatchingLeft(left.num);
                                }}
                                className={`px-2 py-1.5 rounded-full text-[11px] font-extrabold tracking-wide shadow-2xs flex items-center gap-1 ${badgeTone} ${
                                  locked ? "" : "cursor-pointer hover:opacity-90"
                                }`}
                              >
                                <span>
                                  {left.num}⇄{pairedKey.toUpperCase()}
                                </span>
                                {!locked && <span className="text-[10px] opacity-80">✕</span>}
                              </button>
                            ) : (
                              <div
                                className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                                  isFocused
                                    ? "border-[#0F5132] text-[#0F5132] bg-emerald-50"
                                    : "border-dashed border-slate-300 text-slate-400 bg-white"
                                }`}
                              >
                                {left.num}→?
                              </div>
                            )
                          ) : null}
                        </div>

                        {/* Column 3: Right Choice */}
                        <div className="col-span-5 flex">
                          {right ? (
                            <button
                              type="button"
                              disabled={locked}
                              onClick={() => {
                                const targetLeft = activeMatchingLeft || leftItems[0]?.num || "1";
                                const nextMap = { ...pairMap, [targetLeft]: right.key };
                                setAnswers((prev) => ({
                                  ...prev,
                                  [q.id]: serializeMatchingAnswerMap(leftItems, nextMap),
                                }));
                                const nextUnpaired = leftItems.find(
                                  (li) => li.num !== targetLeft && !nextMap[li.num]
                                );
                                if (nextUnpaired) setActiveMatchingLeft(nextUnpaired.num);
                              }}
                              className={`w-full flex items-start justify-between gap-2 p-2.5 rounded-xl border text-left transition ${
                                locked ? "cursor-default" : "cursor-pointer"
                              } ${
                                usedByNums.length > 0
                                  ? "border-emerald-400 bg-emerald-50/70"
                                  : "border-slate-200 bg-white hover:border-emerald-300"
                              }`}
                            >
                              <span className="flex items-start gap-2 min-w-0 flex-1">
                                <span className="w-6 h-6 rounded-lg bg-slate-800 text-white text-xs font-extrabold uppercase flex items-center justify-center shrink-0 mt-0.5">
                                  {right.key}
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span className="block text-xs font-bold text-slate-900 leading-snug">
                                    {right.mainEn}
                                  </span>
                                  {right.subBn && (
                                    <span className="block text-[11px] font-normal text-slate-400 leading-snug mt-0.5">
                                      {right.subBn}
                                    </span>
                                  )}
                                </span>
                              </span>
                              {usedByNums.length > 0 && (
                                <span className="px-1.5 py-0.5 rounded-md bg-[#0F5132] text-white text-[10px] font-extrabold shrink-0">
                                  #{usedByNums.join(",")}
                                </span>
                              )}
                            </button>
                          ) : (
                            <div className="w-full" />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}

        {cat === "mcq" && displayOptions.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {displayOptions.map((opt, oIdx) => {
              const letter = String.fromCharCode(65 + oIdx);
              const selected = val === opt;
              const { mainEn, subBn } = splitOptionEnBn(opt);
              return (
                <button
                  key={oIdx}
                  type="button"
                  disabled={locked}
                  onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                  className={`flex items-start gap-3 p-3.5 rounded-2xl border-2 text-left text-xs transition ${
                    locked ? "opacity-85 cursor-not-allowed" : "cursor-pointer"
                  } ${
                    selected
                      ? "bg-emerald-50 border-[#0F5132] text-[#0F5132] shadow-2xs"
                      : "bg-[#F8F7F4] border-slate-200 hover:border-emerald-300 text-slate-900"
                  }`}
                >
                  <span
                    className={`w-7 h-7 rounded-xl flex items-center justify-center text-xs font-extrabold shrink-0 mt-0.5 ${
                      selected ? "bg-[#0F5132] text-white" : "bg-white border border-slate-300 text-slate-700"
                    }`}
                  >
                    {letter}
                  </span>
                  <span className="leading-snug min-w-0 flex-1">
                    <span className="block font-bold text-slate-900">{mainEn}</span>
                    {subBn && <span className="block text-[11px] font-normal text-slate-400 mt-0.5">{subBn}</span>}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {!q.isAutoScored && (
          <div className="space-y-1.5">
            <textarea
              rows={4}
              disabled={locked}
              value={val}
              onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
              placeholder={meta.placeholder}
              className={`${inputCls} bg-[#F8F7F4] text-sm`}
            />
            <p className="text-[11px] text-slate-500 text-right">
              শব্দ সংখ্যা: {val.trim() ? val.trim().split(/\s+/).length : 0}
            </p>
          </div>
        )}

        {/* Per-Question Individual Submit Bar (Answer strictly hidden until final release) */}
        {!chapterLocked && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
            {isIndividuallySubmitted ? (
              <>
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-[#0F5132]">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {isBn ? "উত্তর সাবমিট ও সংরক্ষিত (সঠিক উত্তর চূড়ান্ত জমার পর দেখাবে)" : "Answer submitted & saved (correct answer hidden until final release)"}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setSubmittedQuestionIds((prev) => {
                      const next = { ...prev };
                      delete next[q.id];
                      return next;
                    })
                  }
                  className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  {isBn ? "✏️ উত্তর পরিবর্তন করুন" : "✏️ Edit Answer"}
                </button>
              </>
            ) : (
              <>
                <span className="text-[11px] text-slate-500">
                  {isBn ? "🔒 উত্তর গোপন রাখা হয়েছে — আপনার উত্তর লিখে সাবমিট চাপুন" : "🔒 Answer key is hidden — enter your response and submit"}
                </span>
                <Btn
                  busy={savingQuestionId === q.id}
                  disabled={!val.trim()}
                  onClick={() => void submitSingleQuestionNow(q, viewMode === "card")}
                >
                  {isBn ? "✓ উত্তর সাবমিট করুন" : "✓ Submit Answer"}
                </Btn>
              </>
            )}
          </div>
        )}

        {/* Unlocked Answer Key after Submit (Only when Final Submission is Done & Answer Key is Released!) */}
        {isSubmitted &&
          !reattemptMode &&
          isAnswerReleased &&
          (q.correctAnswer || q.explanationBn || q.explanationEn || q.modelPoints.length > 0) && (
            <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs space-y-1.5">
              <p className="font-extrabold text-emerald-950 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-[#0F5132]" /> আদর্শ উত্তর ও ব্যাখ্যা:
              </p>
              {q.correctAnswer && (
                <p className="text-emerald-900">
                  <strong>সঠিক উত্তর:</strong>{" "}
                  <span className="font-mono font-bold">{q.correctAnswer.replace(/\|/g, " অথবা ")}</span>
                </p>
              )}
              {q.explanationBn && <p className="text-slate-700">{q.explanationBn}</p>}
              {q.explanationEn && q.explanationEn !== q.explanationBn && (
                <p className="text-slate-600 italic">{q.explanationEn}</p>
              )}
              {q.modelPoints.length > 0 && (
                <ul className="list-disc pl-4 text-slate-700 space-y-0.5">
                  {q.modelPoints.map((mp, mIdx) => (
                    <li key={mIdx}>{mp}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
      </div>
    );
  };

  const sectionDonePct =
    activeChapter && activeChapter.sections.length > 0
      ? Math.round((checkedSections.length / activeChapter.sections.length) * 100)
      : isSubmitted || currentProgress?.status === "Reading Completed"
      ? 100
      : 75;

  const modeBadgeLabel =
    quizMode === "delayed_publish"
      ? isAnswerReleased
        ? "🔓 কুইজ মোড: উত্তরপত্র প্রকাশিত হয়েছে"
        : "🔒 কুইজ মোড: উত্তর পরে পাবলিশ হবে (Locked Exam)"
      : "🔒 কুইজ মোড: চূড়ান্ত সাবমিটের আগ পর্যন্ত উত্তর গোপন";

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      {/* Top Bar: SegmentedPills + Compact Chapter Picker + Mentor Manage Trigger */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedPills
          value={subTab}
          onChange={setSubTab}
          options={[
            {
              key: "practice",
              label: isBn ? "অনুশীলন" : "Practice",
              icon: ClipboardCheck,
            },
            {
              key: "live",
              label: isBn ? "লাইভ রুম" : "Live Room",
              icon: Video,
            },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2">
          {books.length > 1 && (
            <select
              value={activeBook?.id ?? ""}
              onChange={(e) => {
                const bid = e.target.value;
                setSelectedBookIdOverride(bid);
                const matchedCircle = circles.find((c) => c.bookId === bid);
                if (matchedCircle) onSelectCircleId(matchedCircle.id);
                onSelectChapterNo(1);
              }}
              className={`${inputCls} w-auto text-xs font-medium`}
            >
              {books.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.title}
                </option>
              ))}
            </select>
          )}
          {activeBook && (
            <select
              value={activeChapter?.chapterNo ?? 1}
              onChange={(e) => {
                const targetCh = Number(e.target.value);
                if (!cohortGate.isManagerBypass && targetCh > cohortGate.maxUnlockedChapterNo) {
                  notify(
                    isBn
                      ? `সার্কেলের ${cohortGate.percent}% শেষ হয়েছে। ৮০% পূর্ণ হলে অধ্যায় ${targetCh} খুলবে।`
                      : `Circle is at ${cohortGate.percent}%. Chapter ${targetCh} unlocks at 80%.`,
                    "err"
                  );
                  return;
                }
                onSelectChapterNo(targetCh);
              }}
              className={`${inputCls} w-auto text-xs font-medium`}
            >
              {activeBook.chapters.map((ch) => {
                const locked =
                  !cohortGate.isManagerBypass && ch.chapterNo > cohortGate.maxUnlockedChapterNo;
                return (
                  <option key={ch.id} value={ch.chapterNo}>
                    {locked ? "🔒 " : ""}
                    {isBn ? "অধ্যায়" : "Ch."} {ch.chapterNo}: {ch.title} ({ch.questions.length})
                  </option>
                );
              })}
            </select>
          )}
          {canManageLive && activeCircle && (
            <Btn variant="ghost" onClick={() => setManageOpen(true)}>
              <Settings className="w-4 h-4" /> {isBn ? "ম্যানেজ" : "Manage"}
            </Btn>
          )}
        </div>
      </div>

      {subTab === "practice" ? (
        !activeChapter ? (
          <SectionCard>
            <Empty>
              {isBn
                ? "এই বইয়ে এখনো কোনো অনুশীলনী যুক্ত করা হয়নি।"
                : "No exercises have been added to this book yet."}
            </Empty>
          </SectionCard>
        ) : stageScreen === "launchpad" ? (
          /* =================================================================
             SCREEN 1: CALM v5 LAUNCHPAD (HERO + GAME MODES + LIVE SIDEBAR)
             ================================================================= */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* LEFT 8 COLS: Primary Chapter Exercise Hero + Game Modes */}
            <div className="lg:col-span-8 space-y-5">
              <HeroCard
                eyebrow={`${isBn ? "অধ্যায়" : "Chapter"} ${activeChapter.chapterNo} · ${
                  activeBook?.title ?? ""
                }`}
                title={activeChapter.title}
                body={
                  <div className="space-y-2">
                    <p className="text-xs sm:text-sm text-white/85">
                      {questions.length} {isBn ? "টি প্রশ্ন" : "questions"} ·{" "}
                      {(activeChapter.quizTimeLimitMinutes ?? 0) > 0
                        ? `${activeChapter.quizTimeLimitMinutes} min`
                        : isBn
                        ? "সময়সীমাহীন"
                        : "Untimed"}{" "}
                      · {isBn ? "পূর্ণমান" : "Total"} {activeChapter.totalMarks}
                    </p>
                    <p className="text-xs text-white/75">{modeBadgeLabel}</p>
                    {/* Compact non-cluttered question-type breakdown */}
                    <div className="flex flex-wrap gap-3 text-[11px] text-white/80 pt-1">
                      {categoryStats.fill_blank.q > 0 && (
                        <span>
                          {isBn ? "শূন্যস্থান" : "Fill-blank"}: {categoryStats.fill_blank.q}
                        </span>
                      )}
                      {categoryStats.one_word.q > 0 && (
                        <span>
                          {isBn ? "এক কথায়" : "One-word"}: {categoryStats.one_word.q}
                        </span>
                      )}
                      {categoryStats.mcq.q > 0 && <span>MCQ: {categoryStats.mcq.q}</span>}
                      {categoryStats.true_false.q > 0 && (
                        <span>
                          {isBn ? "সত্য/মিথ্যা" : "T/F"}: {categoryStats.true_false.q}
                        </span>
                      )}
                      {categoryStats.matching.q > 0 && (
                        <span>
                          {isBn ? "মিলকরণ" : "Match"}: {categoryStats.matching.q}
                        </span>
                      )}
                      {categoryStats.open.q > 0 && (
                        <span>
                          {isBn ? "বিশ্লেষণী" : "Written"}: {categoryStats.open.q}
                        </span>
                      )}
                    </div>
                  </div>
                }
                action={
                  questions.length === 0 ? (
                    <span className="text-xs text-white/75">
                      {isBn
                        ? "এই অধ্যায়ে এখনো প্রশ্ন যোগ করা হয়নি।"
                        : "No quiz questions added to this chapter yet."}
                    </span>
                  ) : (
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => startExercisePlayer(false)}
                        className={heroBtnCls}
                      >
                        <Play className="w-4 h-4 fill-current" />
                        {isSubmitted
                          ? isBn
                            ? "উত্তরপত্র দেখুন"
                            : "Review Answers"
                          : answeredCount > 0
                          ? isBn
                            ? `চালিয়ে যান (${answeredCount}/${questions.length})`
                            : `Resume (${answeredCount}/${questions.length})`
                          : isBn
                          ? "অনুশীলনী শুরু করুন"
                          : "Start Exercise"}
                      </button>

                      <SegmentedPills
                        size="sm"
                        value={viewMode}
                        onChange={setViewMode}
                        className="bg-white/15 border-white/20"
                        options={[
                          {
                            key: "card",
                            label: isBn ? "কার্ড" : "Cards",
                            icon: LayoutGrid,
                          },
                          {
                            key: "sheet",
                            label: isBn ? "শিট" : "Sheet",
                            icon: ListChecks,
                          },
                        ]}
                      />

                      {isSubmitted && (
                        <button
                          type="button"
                          onClick={() => setStageScreen("result")}
                          className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Trophy className="w-4 h-4" /> {isBn ? "ফলাফল" : "Results"}
                        </button>
                      )}
                    </div>
                  )
                }
              />

              {/* Gamified Practice Modes */}
              <GamifiedPracticeArena
                myUid={myUid}
                myName={myName}
                myPoints={myPoints}
                myBadges={myBadges}
                chapter={activeChapter}
                activeCircle={activeCircle}
                profiles={profiles}
                currentProgress={currentProgress}
                gamifiedRuns={gamifiedRuns}
                quizDuels={quizDuels}
                isAnswerReleased={isAnswerReleased}
                notify={notify}
                onRefresh={onRefresh}
              />
            </div>

            {/* RIGHT 4 COLS: Next Live Session + Reading Checklist & Results */}
            <div className="lg:col-span-4 space-y-4">
              {/* Next Live Session Summary */}
              <SectionCard
                title={isBn ? "পরবর্তী লাইভ সেশন" : "Next Live Session"}
                right={
                  <Btn variant="ghost" onClick={() => setSubTab("live")}>
                    {isBn ? "রুম খুলুন" : "Open Room"}
                  </Btn>
                }
              >
                {activeChapterSession ? (
                  <div className="space-y-1.5 text-xs">
                    <p className="text-sm font-medium text-ink">{activeChapterSession.title}</p>
                    <p className="text-muted">
                      {shortDate(activeChapterSession.scheduledAt)} ·{" "}
                      {activeChapterSession.presenterName}
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-muted">
                    {activeCircle?.scheduleLabel ||
                      (isBn ? "সাপ্তাহিক লাইভ আলোচনা" : "Weekly circle discussion")}
                  </p>
                )}
              </SectionCard>

              {/* Compact Cohort Gate & Reading Completion Card */}
              <SectionCard
                title={isBn ? "পাঠ প্রস্তুতি" : "Reading Readiness"}
                right={
                  <Pill tone={sectionDonePct >= 100 ? "emerald" : "amber"}>
                    {sectionDonePct}%
                  </Pill>
                }
              >
                <div className="space-y-3">
                  {activeChapter.sections.length > 0 && (
                    <div className="space-y-1.5">
                      {activeChapter.sections.slice(0, 4).map((sec) => {
                        const checked = checkedSections.includes(sec.id);
                        return (
                          <label
                            key={sec.id}
                            className="flex items-center gap-2 text-xs text-ink cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                setCheckedSections((prev) =>
                                  e.target.checked
                                    ? [...prev, sec.id]
                                    : prev.filter((x) => x !== sec.id)
                                );
                              }}
                              className="w-3.5 h-3.5 accent-emerald-700"
                            />
                            <span className={checked ? "line-through text-muted" : ""}>
                              {sec.title}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}

                  {activeCircle && (
                    <div className="pt-2 border-t border-line flex items-center justify-between text-xs">
                      <span className="text-muted">
                        {isBn ? "সার্কেল ৮০% গেট" : "Circle 80% Gate"}
                      </span>
                      <span className="font-semibold text-ink">
                        {cohortGate.completedMembers}/{cohortGate.totalMembers} ({cohortGate.percent}
                        %)
                      </span>
                    </div>
                  )}

                  <Btn
                    variant="soft"
                    busy={busyStage}
                    onClick={() => declareStage("Reading Completed")}
                    className="w-full justify-center"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {isBn ? "পড়া সম্পন্ন ঘোষণা করুন" : "Mark Reading Complete"}
                  </Btn>
                </div>
              </SectionCard>
            </div>
          </div>
        ) : stageScreen === "player" ? (
          /* =================================================================
             SCREEN 2: STEP-BY-STEP INTERACTIVE CARD PLAYER & SHEET VIEW (MOCKUP 2)
             ================================================================= */
          <div className="space-y-4">
            {/* Top Palette + View Switch + Timer Bar */}
            <Card className="p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setStageScreen(isSubmitted ? "result" : "launchpad")}
                  className="px-2.5 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-xs font-bold text-slate-700 inline-flex items-center gap-1 cursor-pointer mr-1"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> লঞ্চপ্যাড
                </button>
                {questions.map((q, idx) => {
                  const isCur = viewMode === "card" && idx === currentIdx;
                  const isFlagged = Boolean(flaggedIds[q.id]);
                  const isQSubmitted = Boolean(submittedQuestionIds[q.id]);
                  const hasAns = Boolean((answers[q.id] ?? "").trim());
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => {
                        setViewMode("card");
                        setCurrentIdx(idx);
                      }}
                      className={`h-8 min-w-9 px-2.5 rounded-xl text-xs font-extrabold transition cursor-pointer inline-flex items-center justify-center gap-1 ${
                        isCur
                          ? "bg-[#0F5132] text-white shadow-xs ring-2 ring-emerald-300"
                          : isFlagged
                          ? "bg-amber-500 text-white"
                          : isQSubmitted
                          ? "bg-emerald-600 text-white"
                          : hasAns
                          ? "bg-emerald-100 text-[#0F5132] border border-emerald-300"
                          : "bg-slate-200/80 text-slate-700 hover:bg-slate-300"
                      }`}
                    >
                      {isQSubmitted && !isCur && !isFlagged ? "✓ " : ""}
                      {idx + 1}
                      {isFlagged ? " 🚩" : ""}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setViewMode("card")}
                    className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                      viewMode === "card" ? "bg-[#0F5132] text-white" : "text-slate-600"
                    }`}
                  >
                    🎯 কার্ড ভিউ
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode("sheet")}
                    className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                      viewMode === "sheet" ? "bg-[#0F5132] text-white" : "text-slate-600"
                    }`}
                  >
                    📄 শিট ভিউ
                  </button>
                </div>

                {remainingTimerSec !== null && (
                  <span
                    className={`px-3 py-1.5 rounded-xl border text-xs font-mono font-extrabold inline-flex items-center gap-1.5 ${
                      remainingTimerSec <= 60
                        ? "bg-red-100 border-red-300 text-red-900 animate-pulse"
                        : "bg-amber-100/80 border-amber-300 text-amber-950"
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5" /> {formatSeconds(remainingTimerSec)}
                  </span>
                )}
              </div>
            </Card>

            {viewMode === "card" && questions[currentIdx] ? (
              (() => {
                const activeQ = questions[currentIdx];
                const isLast = currentIdx === questions.length - 1;
                const flagged = Boolean(flaggedIds[activeQ.id]);
                return (
                  <div className="space-y-3">
                    {renderInteractiveQuestionCard(activeQ, true)}

                    {/* Bottom Action Bar */}
                    <Card className="p-3.5 flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={currentIdx === 0}
                        onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                        className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 text-xs font-extrabold text-slate-800 cursor-pointer"
                      >
                        ← পূর্ববর্তী
                      </button>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setFlaggedIds((prev) => ({ ...prev, [activeQ.id]: !prev[activeQ.id] }))
                          }
                          className={`px-3.5 py-2 rounded-xl border text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer ${
                            flagged
                              ? "bg-amber-100 border-amber-400 text-amber-950"
                              : "bg-white border-slate-300 text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          <Flag className="w-3.5 h-3.5" /> {flagged ? "ফ্ল্যাগ সরান" : "পরে দেখব"}
                        </button>

                        {!isLast ? (
                          <Btn
                            variant="ghost"
                            onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                          >
                            পরবর্তী →
                          </Btn>
                        ) : !isSubmitted ? (
                          <Btn busy={submittingQuiz} onClick={() => submitExercises(false)}>
                            ✅ চূড়ান্ত অনুশীলনী জমা দিন ({answeredCount}/{questions.length})
                          </Btn>
                        ) : reattemptMode ? (
                          <Btn
                            variant="amber"
                            busy={submittingQuiz}
                            onClick={() => submitExercises(true)}
                          >
                            🔄 পুনঃচেষ্টা জমা দিন (১/১ সুযোগ)
                          </Btn>
                        ) : (
                          <Btn onClick={() => setStageScreen("result")}>🏆 ফলাফল স্ক্রিনে যান →</Btn>
                        )}
                      </div>
                    </Card>
                  </div>
                );
              })()
            ) : (
              /* All-in-One Exam Sheet View */
              <div className="space-y-4">
                {questions.map((q) => renderInteractiveQuestionCard(q, true))}
                <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs font-bold text-slate-600">
                    মোট উত্তর সম্পন্ন: {answeredCount} / {questions.length}টি প্রশ্ন
                  </span>
                  {!isSubmitted ? (
                    <Btn busy={submittingQuiz} onClick={() => submitExercises(false)} className="px-6 py-2.5">
                      ✅ সম্পূর্ণ অনুশীলনী জমা দিন
                    </Btn>
                  ) : reattemptMode ? (
                    <Btn variant="amber" busy={submittingQuiz} onClick={() => submitExercises(true)}>
                      🔄 পুনঃচেষ্টা জমা দিন
                    </Btn>
                  ) : (
                    <Btn onClick={() => setStageScreen("result")}>🏆 ফলাফল কার্ড দেখুন →</Btn>
                  )}
                </Card>
              </div>
            )}
          </div>
        ) : (
          /* =================================================================
             SCREEN 3: DELAYED LOCK RECEIPT vs PUBLISHED ANALYTICS SCORECARD (MOCKUP 3)
             ================================================================= */
          <div className="space-y-5">
            {quizMode === "delayed_publish" && !isAnswerReleased ? (
              /* LEFT STATE OF MOCKUP 3: DELAYED PUBLISH LOCKED RECEIPT */
              <Card className="max-w-2xl mx-auto p-8 text-center space-y-4 border-emerald-200">
                <div className="mx-auto w-16 h-16 rounded-2xl bg-emerald-100 border border-emerald-300 flex items-center justify-center">
                  <ShieldCheck className="w-9 h-9 text-[#0F5132]" />
                </div>
                <h2 className="text-xl font-extrabold text-slate-900">
                  ✅ আপনার উত্তরপত্র নিরাপদে জমা হয়েছে!
                </h2>
                <p className="text-xs font-semibold text-slate-600">
                  {answeredCount}/{questions.length}টি প্রশ্নের উত্তর সংরক্ষিত • অধ্যায় {activeChapter.chapterNo}:{" "}
                  {activeChapter.title}
                </p>

                <div className="p-5 rounded-2xl bg-[#F8F7F4] border border-slate-200 space-y-1.5">
                  <p className="text-xs font-bold text-slate-700">
                    ⏳ উত্তরপত্র ও নম্বর প্রকাশিত হবে:
                  </p>
                  <p className="text-lg font-extrabold text-[#0F5132]">
                    {formatCountdownUntil(activeChapter.answerPublishAt, nowTickMs)}
                  </p>
                  {activeChapter.answerPublishAt && (
                    <p className="text-xs text-slate-500">
                      নির্ধারিত সময়: {shortDate(activeChapter.answerPublishAt)}
                    </p>
                  )}
                </div>

                <div className="inline-block px-4 py-2 rounded-xl bg-slate-100 text-xs font-semibold text-slate-700">
                  মেন্টর উত্তর পাবলিশ করা মাত্রই এই স্ক্রিনে স্বয়ংক্রিয়ভাবে ফলাফল ও উত্তরপত্র খুলে যাবে
                </div>

                <div className="pt-2 flex flex-wrap justify-center gap-2">
                  <Btn variant="ghost" onClick={() => setStageScreen("launchpad")}>
                    ← লঞ্চপ্যাডে ফিরুন
                  </Btn>
                  <Btn variant="ghost" onClick={() => startExercisePlayer(false)}>
                    জমাকৃত প্রশ্নগুলো দেখুন
                  </Btn>
                </div>
              </Card>
            ) : (
              /* RIGHT STATE OF MOCKUP 3: PUBLISHED VISUAL ANALYTICS SCORECARD */
              <div className="space-y-5">
                <Card className="p-6 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div>
                      <h2 className="text-lg font-extrabold text-slate-900">
                        🏆 ফলাফল ও অ্যানালিটিক্স স্কোরকার্ড — অধ্যায় {activeChapter.chapterNo}
                      </h2>
                      <p className="text-xs text-slate-500">
                        অটো-স্কোর ও মেন্টর মূল্যায়নের বিস্তারিত বিশ্লেষণ এবং আনলককৃত উত্তরপত্র
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {!currentProgress?.reattemptUsed && autoMaxMarks > 0 && (
                        <Btn variant="amber" onClick={() => startExercisePlayer(true)}>
                          <RefreshCw className="w-3.5 h-3.5 mr-1" /> অটো-কুইজ পুনঃচেষ্টা (১ বার সুযোগ)
                        </Btn>
                      )}
                      <Btn variant="ghost" onClick={() => setStageScreen("launchpad")}>
                        লঞ্চপ্যাডে ফিরুন
                      </Btn>
                    </div>
                  </div>

                  {(() => {
                    const autoEarned = currentProgress?.autoScore ?? 0;
                    const mentorEarned = currentProgress?.supervisorScore ?? 0;
                    const denominator =
                      currentProgress?.supervisorScore != null
                        ? activeChapter.totalMarks
                        : Math.max(autoMaxMarks, 1);
                    const numerator =
                      currentProgress?.supervisorScore != null ? autoEarned + mentorEarned : autoEarned;
                    const scorePct = Math.min(100, Math.round((numerator / Math.max(denominator, 1)) * 100));
                    const passed =
                      currentProgress?.supervisorScore != null
                        ? numerator >= activeChapter.passMarks
                        : scorePct >= 60;

                    return (
                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                        {/* Score Ring */}
                        <div className="lg:col-span-4 flex flex-col items-center justify-center space-y-2">
                          <div className="relative w-36 h-36 flex items-center justify-center">
                            <svg className="w-36 h-36 -rotate-90" viewBox="0 0 120 120">
                              <circle cx="60" cy="60" r="48" stroke="#E2E8F0" strokeWidth="10" fill="none" />
                              <circle
                                cx="60"
                                cy="60"
                                r="48"
                                stroke="#0F5132"
                                strokeWidth="10"
                                strokeLinecap="round"
                                strokeDasharray={`${(scorePct / 100) * 301.6} 301.6`}
                                fill="none"
                              />
                            </svg>
                            <div className="absolute text-center">
                              <p className="text-2xl font-extrabold text-slate-900">
                                {numerator} / {denominator}
                              </p>
                              <p className="text-[11px] font-bold text-[#0F5132]">
                                ({scorePct}% — {passed ? "উত্তীর্ণ" : "অনুশীলন প্রয়োজন"})
                              </p>
                            </div>
                          </div>
                          {currentProgress?.supervisorScore == null && openMaxMarks > 0 && (
                            <p className="text-[11px] text-slate-500 text-center">
                              * মেন্টর মূল্যায়ন ({openMaxMarks} নম্বর) যোগ হলে পূর্ণাঙ্গ স্কোর আপডেট হবে
                            </p>
                          )}
                        </div>

                        {/* Horizontal Category Progress Bars */}
                        <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                          {[
                            {
                              label: "শূন্যস্থান ও এক কথায় (A–B)",
                              earned: categoryStats.fill_blank.earned + categoryStats.one_word.earned,
                              max: categoryStats.fill_blank.marks + categoryStats.one_word.marks,
                            },
                            {
                              label: "MCQ ও সত্য/মিথ্যা (C–D)",
                              earned: categoryStats.mcq.earned + categoryStats.true_false.earned,
                              max: categoryStats.mcq.marks + categoryStats.true_false.marks,
                            },
                            {
                              label: "ভিজ্যুয়াল মিলকরণ (E)",
                              earned: categoryStats.matching.earned,
                              max: categoryStats.matching.marks,
                            },
                            {
                              label: "মেন্টর মূল্যায়ন (F–J)",
                              earned: currentProgress?.supervisorScore ?? 0,
                              max: openMaxMarks,
                              pending: currentProgress?.supervisorScore == null && openMaxMarks > 0,
                            },
                          ].map((bar, bIdx) => {
                            const bPct =
                              bar.max > 0 ? Math.min(100, Math.round((bar.earned / bar.max) * 100)) : 0;
                            return (
                              <div
                                key={bIdx}
                                className="p-3.5 rounded-2xl bg-[#F8F7F4] border border-slate-200 space-y-2"
                              >
                                <div className="flex items-center justify-between font-bold text-slate-800">
                                  <span>{bar.label}</span>
                                  <span>
                                    {bar.pending ? `অপেক্ষমাণ (${bar.max})` : `${bar.earned}/${bar.max}`}
                                  </span>
                                </div>
                                <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                                  <div
                                    className="h-full bg-[#0F5132] transition-all"
                                    style={{ width: `${bar.pending ? 0 : bPct}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Filter Tabs Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 text-xs">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setResultFilter("all")}
                        className={`px-3.5 py-1.5 rounded-xl border font-bold cursor-pointer ${
                          resultFilter === "all"
                            ? "bg-[#0F5132] text-white border-[#0F5132]"
                            : "bg-white border-slate-200 text-slate-700"
                        }`}
                      >
                        সব প্রশ্ন ({questions.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setResultFilter("wrong")}
                        className={`px-3.5 py-1.5 rounded-xl border font-bold cursor-pointer ${
                          resultFilter === "wrong"
                            ? "bg-red-700 text-white border-red-700"
                            : "bg-white border-slate-200 text-red-700"
                        }`}
                      >
                        ✗ শুধু ভুল বা আংশিক উত্তর (
                        {
                          questions.filter(
                            (q) =>
                              q.isAutoScored &&
                              (currentProgress?.awardedMarksByQId?.[q.id] ?? 0) < q.maxMarks
                          ).length
                        }
                        )
                      </button>
                      <button
                        type="button"
                        onClick={() => setResultFilter("lo")}
                        className={`px-3.5 py-1.5 rounded-xl border font-bold cursor-pointer ${
                          resultFilter === "lo"
                            ? "bg-amber-500 text-slate-950 border-amber-500"
                            : "bg-white border-slate-200 text-slate-700"
                        }`}
                      >
                        ⭐ শিখনফল রেটিং ★★★★★
                      </button>
                    </div>
                  </div>
                </Card>

                {resultFilter === "lo" ? (
                  <Card className="space-y-3">
                    <h3 className="text-sm font-extrabold text-slate-900">
                      ⭐ শিখনফল আত্মমূল্যায়ন (Confidence Calibration)
                    </h3>
                    {(activeChapter.learningOutcomes.length > 0
                      ? activeChapter.learningOutcomes
                      : ["মূল তাত্ত্বিক ধারণা", "প্রমাণ ও উদাহরণ বিশ্লেষণ", "নিজের ভাষায় সমালোচনা"]
                    ).map((outcome, idx) => {
                      const val = ratings[idx] ?? 4;
                      return (
                        <div
                          key={idx}
                          className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-[#F8F7F4] border border-slate-200 text-xs"
                        >
                          <span className="font-semibold text-slate-800 flex-1">{outcome}</span>
                          <div className="flex gap-1">
                            {[1, 2, 3, 4, 5].map((star) => (
                              <button
                                key={star}
                                type="button"
                                onClick={() => {
                                  const next = [...ratings];
                                  next[idx] = star;
                                  setRatings(next);
                                }}
                                className={`p-1 rounded cursor-pointer ${
                                  star <= val ? "text-amber-500" : "text-slate-300"
                                }`}
                              >
                                <Star className="w-4 h-4 fill-current" />
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                    <div className="flex justify-end">
                      <Btn busy={savingRatings} onClick={saveSelfRatings}>
                        ⭐ রেটিং সংরক্ষণ করুন
                      </Btn>
                    </div>
                  </Card>
                ) : (
                  <div className="space-y-3.5">
                    {questions
                      .filter(
                        (q) =>
                          resultFilter === "all" ||
                          (q.isAutoScored &&
                            (currentProgress?.awardedMarksByQId?.[q.id] ?? 0) < q.maxMarks)
                      )
                      .map((q) => renderInteractiveQuestionCard(q, true))}
                  </div>
                )}
              </div>
            )}

            <GamifiedPracticeArena
              myUid={myUid}
              myName={myName}
              myPoints={myPoints}
              myBadges={myBadges}
              chapter={activeChapter}
              activeCircle={activeCircle}
              profiles={profiles}
              currentProgress={currentProgress}
              gamifiedRuns={gamifiedRuns}
              quizDuels={quizDuels}
              isAnswerReleased={isAnswerReleased}
              notify={notify}
              onRefresh={onRefresh}
            />
          </div>
        )
      ) : (
        /* ===================================================================
           SUB-TAB 2: IN-BROWSER LIVE VIDEO DISCUSSION ROOM
           =================================================================== */
        <div className="space-y-4">
          <Card className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-900">
                  🎥 সাপ্তাহিক লাইভ পাঠচক্র রুম
                </span>
                <h2 className="text-lg font-bold text-slate-900">
                  {activeCircle ? `${activeCircle.name} — লাইভ ভিডিও আলোচনা` : "SPARC লাইভ স্টাডি রুম"}
                </h2>
                <p className="text-xs text-slate-600">
                  নির্ধারিত সময়: <strong>{activeCircle?.scheduleLabel ?? "শুক্রবার রাত ৮:৩০"}</strong> • আলাদা কোনো অ্যাপ ছাড়াই সরাসরি ব্রাউজারে জয়েন করুন অথবা নতুন ট্যাবে খুলুন।
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {isJitsiRoom && (
                  <Btn onClick={() => setEmbedLiveOpen((v) => !v)}>
                    <Video className="w-4 h-4 mr-1.5" />
                    {embedLiveOpen ? "ইন-ব্রাউজার ভিডিও বন্ধ করুন" : "ব্রাউজারের ভেতরেই জয়েন করুন"}
                  </Btn>
                )}
                <a
                  href={liveMeetingUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold shadow-xs"
                >
                  নতুন ট্যাবে মিটিং খুলুন <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>

            {embedLiveOpen && isJitsiRoom && (() => {
              const targetChNo = activeChapter?.chapterNo ?? activeCircle?.currentGroupChapter ?? 1;
              const chPdfs = activeCircle
                ? liveSessionFiles.filter((f) => f.circleId === activeCircle.id && f.chapterNo === targetChNo)
                : [];
              const livePdfUrl =
                activeSessionPdfUrl || chPdfs[0]?.fileUrl || activeChapterSession?.slideUploadUrl || "";

              return (
                <div className="space-y-2.5">
                  {/* Live In-Call PDF Upload & Split-Screen Presenter Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-slate-900 text-white text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-emerald-300">
                        {isBn ? "📄 লাইভ সেশন PDF টুলবার:" : "📄 Live Room PDF Toolbar:"}
                      </span>
                      {activeCircle && (
                        <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer">
                          <span>{uploadingSlidePdf ? "Uploading…" : isBn ? "📤 PDF আপলোড করুন" : "📤 Upload PDF in Live Room"}</span>
                          <input
                            type="file"
                            accept=".pdf,application/pdf"
                            disabled={uploadingSlidePdf}
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) uploadLiveSlidePdf(f);
                              e.currentTarget.value = "";
                            }}
                          />
                        </label>
                      )}
                      {chPdfs.length > 0 && (
                        <select
                          value={livePdfUrl}
                          onChange={(e) => {
                            setActiveSessionPdfUrl(e.target.value);
                            setLiveSplitPdfOpen(true);
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-white text-xs"
                        >
                          {chPdfs.map((f) => (
                            <option key={f.id} value={f.fileUrl}>
                              📄 {f.title || f.fileName} ({f.uploaderName})
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                    {livePdfUrl && (
                      <button
                        type="button"
                        onClick={() => setLiveSplitPdfOpen((v) => !v)}
                        className="px-3 py-1.5 rounded-lg bg-amber-400 text-slate-950 font-extrabold cursor-pointer"
                      >
                        {liveSplitPdfOpen
                          ? isBn ? "পূর্ণ ভিডিও মোড" : "Full Video Mode"
                          : isBn ? "📺 পাশাপাশি PDF স্লাইড দেখুন" : "📺 Split-Screen PDF Slides"}
                      </button>
                    )}
                  </div>

                  <div className={`grid grid-cols-1 ${liveSplitPdfOpen && livePdfUrl ? "lg:grid-cols-12" : ""} gap-3`}>
                    <div className={`${liveSplitPdfOpen && livePdfUrl ? "lg:col-span-7" : ""} rounded-2xl overflow-hidden border-2 border-[#0F5132] bg-slate-950 shadow-lg`}>
                      <iframe
                        src={`${liveMeetingUrl}#userInfo.displayName="${encodeURIComponent(myName)}"`}
                        allow="camera; microphone; fullscreen; display-capture; autoplay"
                        className="w-full h-[68vh] border-0"
                        title="SPARC Live Batch Room"
                      />
                    </div>
                    {liveSplitPdfOpen && livePdfUrl && (
                      <div className="lg:col-span-5 rounded-2xl overflow-hidden border-2 border-indigo-300 bg-white shadow-lg flex flex-col">
                        <div className="px-3 py-2 bg-indigo-950 text-white text-xs font-bold flex items-center justify-between">
                          <span className="truncate">📄 Live Session PDF Viewer</span>
                          <a href={livePdfUrl} target="_blank" rel="noreferrer" className="underline text-amber-300 shrink-0">
                            Open ↗
                          </a>
                        </div>
                        <iframe
                          src={buildSlideEmbedUrl(livePdfUrl)}
                          className="w-full h-[63vh] border-0 bg-white"
                          title="Live Session Split PDF"
                          allowFullScreen
                        />
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}
          </Card>

          {activeChapter?.slidePlan && activeChapter.slidePlan.length > 0 && (
            <Card className="space-y-2.5 bg-emerald-50/40 border-emerald-200">
              <h3 className="text-sm font-bold text-emerald-950 flex items-center gap-1.5">
                <Presentation className="w-4 h-4 text-[#0F5132]" /> উপস্থাপকের ৪০-মিনিট স্লাইড আউটলাইন (অধ্যায় {activeChapter.chapterNo})
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                {activeChapter.slidePlan.map((sl, i) => (
                  <div key={i} className="p-3 rounded-xl bg-white border border-emerald-200 space-y-1">
                    <div className="flex items-center justify-between font-bold text-slate-900">
                      <span>{sl.title}</span>
                      <Pill tone="emerald">{sl.duration_min} মি.</Pill>
                    </div>
                    <p className="text-slate-700">{sl.focus_bn || sl.focus_en}</p>
                    {sl.activity && (
                      <p className="text-[11px] font-semibold text-[#0F5132]">🎯 অ্যাক্টিভিটি: {sl.activity}</p>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* ALWAYS-AVAILABLE LIVE SESSION PDF & PRESENTATION HUB */}
          {activeCircle && (() => {
            const targetChNo = activeChapter?.chapterNo ?? activeCircle.currentGroupChapter ?? 1;
            const chFiles = liveSessionFiles.filter(
              (f) => f.circleId === activeCircle.id && f.chapterNo === targetChNo
            );
            const currentPreviewUrl =
              activeSessionPdfUrl || chFiles[0]?.fileUrl || activeChapterSession?.slideUploadUrl || "";
            const canUploadPdf =
              canManageLive ||
              activeCircle.memberIds.includes(myUid) ||
              !activeChapterSession?.presenterUserId ||
              activeChapterSession.presenterUserId === myUid;

            return (
              <Card className="space-y-4 border-indigo-200 bg-gradient-to-br from-indigo-50/40 via-white to-emerald-50/30">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-100 text-indigo-900">
                      {isBn ? "📄 লাইভ সেশন PDF ও প্রেজেন্টেশন স্লাইড হাব" : "📄 Live Session PDF & Slide Hub"}
                    </span>
                    <h3 className="text-base font-extrabold text-slate-900 mt-1">
                      {isBn
                        ? `অধ্যায় ${targetChNo} — সেশন PDF ও প্রেজেন্টেশন ফাইল (${chFiles.length})`
                        : `Chapter ${targetChNo} — Live Session PDFs & Slides (${chFiles.length})`}
                    </h3>
                    <p className="text-xs text-slate-600">
                      {isBn ? "উপস্থাপক:" : "Presenter:"}{" "}
                      <strong>
                        {activeChapterSession?.presenterName ||
                          profiles.find((p) => p.id === activeChapterSession?.presenterUserId)?.name ||
                          profiles.find((p) => p.id === activeCircle.circleLeadId)?.name ||
                          (isBn ? "ব্যাচ উপস্থাপক" : "Batch Presenter")}
                      </strong>{" "}
                      • {isBn
                        ? "সরাসরি সেশনের PDF স্লাইড বা হ্যান্ডআউট আপলোড করুন এবং রুমের ভেতরেই দেখুন।"
                        : "Upload session PDF slides/handouts directly and view them right inside the live room."}
                    </p>
                  </div>

                  {currentPreviewUrl && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Btn variant="ghost" onClick={() => setShowSlideEmbed((v) => !v)}>
                        {showSlideEmbed
                          ? isBn ? "প্রিভিউ লুকান" : "Hide Preview"
                          : isBn ? "📺 স্লাইড / PDF দেখুন" : "📺 View PDF / Slides"}
                      </Btn>
                      <a
                        href={currentPreviewUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F5132] text-white text-xs font-bold"
                      >
                        <ExternalLink className="w-3.5 h-3.5" /> {isBn ? "ফুল স্ক্রিনে খুলুন" : "Open Full PDF"}
                      </a>
                    </div>
                  )}
                </div>

                {/* Uploaded Session PDFs List */}
                {chFiles.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {chFiles.map((f) => {
                      const isActive = currentPreviewUrl === f.fileUrl;
                      const canDel = canManageLive || f.uploaderId === myUid;
                      return (
                        <div
                          key={f.id}
                          className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border text-xs ${
                            isActive ? "border-[#0F5132] bg-emerald-50/70" : "border-slate-200 bg-white"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setActiveSessionPdfUrl(f.fileUrl);
                              setShowSlideEmbed(true);
                            }}
                            className="text-left min-w-0 flex-1 cursor-pointer"
                          >
                            <p className="font-bold text-slate-900 truncate">📄 {f.title || f.fileName}</p>
                            <p className="text-[11px] text-slate-500 truncate">
                              {isBn ? "আপলোডার:" : "By:"} {f.uploaderName}
                            </p>
                          </button>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <a
                              href={f.fileUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold"
                            >
                              PDF ↗
                            </a>
                            {canDel && (
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await deleteLiveSessionPdf(f.id);
                                    if (activeSessionPdfUrl === f.fileUrl) setActiveSessionPdfUrl("");
                                    notify(isBn ? "পিডিএফ ফাইল মুছে ফেলা হয়েছে।" : "PDF removed.", "ok");
                                    onRefresh();
                                  } catch (er) {
                                    notify(friendlyError(er), "err");
                                  }
                                }}
                                className="px-2 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 font-bold cursor-pointer"
                              >
                                ✕
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Embedded PDF / Slide Viewer */}
                {currentPreviewUrl && showSlideEmbed && (
                  <div className="rounded-2xl overflow-hidden border-2 border-indigo-200 bg-slate-900 shadow-sm">
                    <iframe
                      src={buildSlideEmbedUrl(currentPreviewUrl)}
                      className="w-full h-[460px] border-0 bg-white"
                      title={`Live Slide Chapter ${targetChNo}`}
                      allowFullScreen
                    />
                  </div>
                )}

                {/* Always-Visible PDF Upload & Slide Link Bar for Batch Members */}
                {canUploadPdf && (
                  <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-3">
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
                      <div className="md:col-span-4">
                        <label className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#0F5132] hover:opacity-95 text-white text-xs font-bold cursor-pointer shadow-xs">
                          <span>
                            {uploadingSlidePdf
                              ? isBn ? "পিডিএফ আপলোড হচ্ছে…" : "Uploading PDF…"
                              : isBn ? "📤 ডিভাইস থেকে সেশন PDF আপলোড করুন" : "📤 Upload Live Session PDF"}
                          </span>
                          <input
                            type="file"
                            accept=".pdf,application/pdf"
                            disabled={uploadingSlidePdf}
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) uploadLiveSlidePdf(f);
                              e.currentTarget.value = "";
                            }}
                          />
                        </label>
                      </div>

                      <div className="md:col-span-5 flex gap-2">
                        <input
                          value={slideUrlInput}
                          onChange={(e) => setSlideUrlInput(e.target.value)}
                          placeholder={isBn ? "অথবা Google Slides / PDF লিংক দিন…" : "Or paste Slides / PDF URL…"}
                          className={inputCls}
                        />
                        <Btn busy={savingSlide} onClick={() => upsertLiveSlide()}>
                          {isBn ? "লিংক সেভ" : "Save Link"}
                        </Btn>
                      </div>

                      {canManageLive && activeCircle.memberIds.length > 0 && (
                        <div className="md:col-span-3">
                          <select
                            value={selectedPresenterId || activeChapterSession?.presenterUserId || ""}
                            onChange={(e) => {
                              const nextId = e.target.value;
                              setSelectedPresenterId(nextId);
                              if (nextId) upsertLiveSlide(undefined, nextId);
                            }}
                            className={`${inputCls} text-xs font-semibold`}
                          >
                            <option value="">{isBn ? "🎤 উপস্থাপক নির্বাচন করুন…" : "🎤 Assign Presenter…"}</option>
                            {activeCircle.memberIds.map((uid) => {
                              const name = profiles.find((p) => p.id === uid)?.name ?? "Member";
                              return (
                                <option key={uid} value={uid}>
                                  🎤 {name}
                                </option>
                              );
                            })}
                          </select>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </Card>
            );
          })()}

          {/* LIVE GROUP DISCUSSION INSIDE SESSION ROOM */}
          {activeCircle && (
            <CircleDiscussionPanel
              circle={activeCircle}
              chapterNo={activeChapter?.chapterNo ?? activeCircle.currentGroupChapter}
              myUid={myUid}
              canManage={canManageLive}
              presenterUserId={activeChapterSession?.presenterUserId ?? null}
              discussions={circleDiscussions}
              notify={notify}
              onRefresh={onRefresh}
              compact
            />
          )}

          {circleSessions.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {circleSessions.map((ses) => (
                <Card key={ses.id} className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <Pill tone="emerald">
                        অধ্যায় {ses.chapterNo} • পর্ব {ses.partNo}
                      </Pill>
                      <h3 className="text-sm font-bold text-slate-900 mt-1">{ses.title}</h3>
                      <p className="text-xs text-slate-500">
                        🕒 {shortDate(ses.scheduledAt)} ({ses.durationMinutes} মিনিট) • উপস্থাপক:{" "}
                        <strong>{ses.presenterName}</strong>
                      </p>
                    </div>
                    {ses.meetingUrl && (
                      <a
                        href={ses.meetingUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="px-3 py-1.5 rounded-lg bg-[#0F5132] text-white text-xs font-semibold"
                      >
                        জয়েন
                      </a>
                    )}
                  </div>

                  {ses.slideUploadUrl && (
                    <a
                      href={ses.slideUploadUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F5132] underline"
                    >
                      <Presentation className="w-3.5 h-3.5" /> উপস্থাপকের স্লাইড দেখুন
                    </a>
                  )}

                  {(ses.presenterUserId === myUid || canManageLive) && (
                    <div className="flex gap-2 pt-2 border-t border-slate-100">
                      <input
                        value={slideUrlInput}
                        onChange={(e) => setSlideUrlInput(e.target.value)}
                        placeholder="Google Slides / PDF লিংক দিন…"
                        className={inputCls}
                      />
                      <Btn busy={savingSlide} onClick={() => attachSessionSlide(ses.id)}>
                        স্লাইড যুক্ত করুন
                      </Btn>
                    </div>
                  )}
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Mentor / Manager Tools Drawer */}
      {canManageLive && activeCircle && (
        <Drawer
          open={manageOpen}
          onClose={() => setManageOpen(false)}
          title={isBn ? "মেন্টর ম্যানেজ — অনুশীলন ও লাইভ" : "Mentor Manage — Practice & Live"}
          subtitle={`${activeCircle.name} · ${isBn ? "অধ্যায়" : "Ch."} ${cohortGate.currentGroupChapter}`}
        >
          <div className="space-y-5">
            <SectionCard
              title={isBn ? "৮০% ব্যাচ গেট" : "80% Batch Gate"}
              subtitle={`${cohortGate.completedMembers}/${cohortGate.totalMembers} (${cohortGate.percent}%)`}
              right={
                !cohortGate.gateMet && (
                  <Btn variant="soft" busy={unlockingGate} onClick={unlockCohortChapter}>
                    <Unlock className="w-3.5 h-3.5" />
                    {isBn ? "আনলক করুন" : "Unlock Next"}
                  </Btn>
                )
              }
            >
              <p className="text-xs text-muted">
                {cohortGate.gateMet
                  ? isBn
                    ? "৮০% লক্ষ্য পূর্ণ হওয়ায় পরবর্তী অধ্যায় আনলক আছে।"
                    : "80% goal met — next chapter is unlocked."
                  : isBn
                  ? "প্রয়োজনে মেন্টর বা স্টার্টার হিসেবে পরবর্তী অধ্যায় আগে থেকেই খুলে দিতে পারেন।"
                  : "As mentor/starter, you can manually unlock the next chapter early."}
              </p>
            </SectionCard>

            <SectionCard
              title={isBn ? "লাইভ স্লাইড ও উপস্থাপক" : "Live Slide & Presenter"}
              subtitle={activeChapter ? `${isBn ? "অধ্যায়" : "Ch."} ${activeChapter.chapterNo}` : undefined}
            >
              <div className="space-y-3">
                {activeCircle.memberIds.length > 0 && (
                  <select
                    value={selectedPresenterId || activeChapterSession?.presenterUserId || ""}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedPresenterId(nextId);
                      if (nextId) upsertLiveSlide(undefined, nextId);
                    }}
                    className={`${inputCls} text-xs`}
                  >
                    <option value="">{isBn ? "উপস্থাপক নির্বাচন করুন…" : "Assign presenter…"}</option>
                    {activeCircle.memberIds.map((uid) => {
                      const pName = profiles.find((p) => p.id === uid)?.name ?? "Member";
                      return (
                        <option key={uid} value={uid}>
                          {pName}
                        </option>
                      );
                    })}
                  </select>
                )}

                <div className="flex gap-2">
                  <input
                    value={slideUrlInput}
                    onChange={(e) => setSlideUrlInput(e.target.value)}
                    placeholder={isBn ? "স্লাইড বা PDF লিংক…" : "Google Slides / PDF link…"}
                    className={inputCls}
                  />
                  <Btn busy={savingSlide} onClick={() => upsertLiveSlide()}>
                    {isBn ? "সেভ" : "Save"}
                  </Btn>
                </div>

                <label className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-brand-soft text-brand text-xs font-semibold cursor-pointer">
                  <span>{uploadingSlidePdf ? (isBn ? "আপলোড হচ্ছে…" : "Uploading…") : isBn ? "PDF স্লাইড আপলোড" : "Upload Slide PDF"}</span>
                  <input
                    type="file"
                    accept=".pdf,application/pdf"
                    disabled={uploadingSlidePdf}
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) uploadLiveSlidePdf(f);
                      e.currentTarget.value = "";
                    }}
                  />
                </label>
              </div>
            </SectionCard>
          </div>
        </Drawer>
      )}
    </div>
  );
}
