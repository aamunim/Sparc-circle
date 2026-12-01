"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  KeyRound,
  Lock,
  Presentation,
  RefreshCw,
  Star,
  Video,
} from "lucide-react";
import { friendlyError, server, shortDate } from "@/lib/server";
import type {
  WebBook,
  WebChapter,
  WebCircle,
  WebCustomization,
  WebProgress,
  WebQuestion,
  WebSession,
} from "@/lib/webappData";
import { Btn, Card, Empty, Pill, inputCls } from "@/components/ui";

interface Props {
  myUid: string;
  myName: string;
  customization: WebCustomization;
  books: WebBook[];
  circles: WebCircle[];
  activeCircleId: string;
  onSelectCircleId: (id: string) => void;
  selectedChapterNo: number;
  onSelectChapterNo: (no: number) => void;
  myProgress: WebProgress[];
  sessions: WebSession[];
  notify: (msg: string, tone?: "ok" | "err") => void;
  onRefresh: () => void;
}

const QUESTION_TYPE_META: Record<
  string,
  { bn: string; en: string; emoji: string; placeholder: string }
> = {
  fill_blank: {
    bn: "শূন্যস্থান পূরণ",
    en: "Fill in the Blank",
    emoji: "✏️",
    placeholder: "শূন্যস্থানের সঠিক শব্দ বা সংখ্যা লিখুন…",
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
    bn: "মিলকরণ (Matching)",
    en: "Matching",
    emoji: "🔗",
    placeholder: "উদাহরণ: 1-c, 2-d, 3-a, 4-b",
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
  // Strip trailing "[p. 1]" if bookPageRef is already shown as a badge
  if (q.bookPageRef) {
    const escaped = q.bookPageRef.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    text = text.replace(new RegExp(`\\s*\\[${escaped}\\]\\s*$`), "").trim();
  }
  // Strip duplicated "\n(English prompt)" when promptEn is already rendered separately
  if (q.promptEn && q.promptEn.trim()) {
    const enTrim = q.promptEn.trim();
    const suffix = `\n(${enTrim})`;
    if (text.endsWith(suffix)) {
      text = text.slice(0, -suffix.length).trim();
    }
  }
  return text || q.promptEn || "";
}

function extractMatchingItems(q: WebQuestion): { num: string; label: string }[] {
  const combined = `${q.promptEn ?? ""}\n${q.promptBn ?? ""}`;
  const regex = /\((\d+)\)\s*([^(]+?)(?=\s*\(\d+\)|$)/g;
  const found: { num: string; label: string }[] = [];
  const seen = new Set<string>();
  let m: RegExpExecArray | null;
  while ((m = regex.exec(combined)) !== null) {
    const num = m[1];
    const lbl = m[2].replace(/[\s.;,]+$/, "").trim();
    if (num && lbl && !seen.has(num)) {
      seen.add(num);
      found.push({ num, label: lbl });
    }
  }
  if (found.length >= 2) return found;
  const count = Math.max(q.options.length, q.maxMarks, 4);
  return Array.from({ length: count }, (_, idx) => ({
    num: String(idx + 1),
    label: `বাম কলামের বিষয় (${idx + 1})`,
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
  const fallbackKey = String.fromCharCode(97 + index); // a, b, c, d
  return { key: fallbackKey, cleanText: opt.trim() };
}

function renderPromptWithInlineBlank(text: string, currentVal: string) {
  if (!/_{2,}/.test(text)) return <>{text}</>;
  const parts = text.split(/(_{2,})/g);
  const trimmed = currentVal.trim();
  return (
    <>
      {parts.map((part, i) =>
        /^_{2,}$/.test(part) ? (
          <span
            key={i}
            className={`inline-flex items-center px-2.5 py-0.5 mx-1 rounded-md border text-xs font-bold align-baseline ${
              trimmed
                ? "bg-emerald-100 border-[#0F5132] text-[#0F5132]"
                : "bg-amber-50 border-dashed border-amber-400 text-amber-800"
            }`}
          >
            {trimmed || "শূন্যস্থান"}
          </span>
        ) : (
          <React.Fragment key={i}>{part}</React.Fragment>
        )
      )}
    </>
  );
}

export default function WebPracticeAndLive({
  myUid,
  myName,
  customization,
  books,
  circles,
  activeCircleId,
  onSelectCircleId,
  selectedChapterNo,
  onSelectChapterNo,
  myProgress,
  sessions,
  notify,
  onRefresh,
}: Props) {
  const [subTab, setSubTab] = useState<"practice" | "live">("practice");
  const [selectedBookIdOverride, setSelectedBookIdOverride] = useState<string>("");
  const [checkedSections, setCheckedSections] = useState<string[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [ratings, setRatings] = useState<number[]>([4, 4, 4]);
  const [reattemptMode, setReattemptMode] = useState(false);
  const [busyStage, setBusyStage] = useState(false);
  const [submittingQuiz, setSubmittingQuiz] = useState(false);
  const [savingRatings, setSavingRatings] = useState(false);
  const [embedLiveOpen, setEmbedLiveOpen] = useState(false);
  const [slideUrlInput, setSlideUrlInput] = useState("");
  const [savingSlide, setSavingSlide] = useState(false);

  // Prefer a circle whose book has exercises if no explicit override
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

  const activeChapter: WebChapter | null = useMemo(() => {
    if (!activeBook) return null;
    return (
      activeBook.chapters.find((c) => c.chapterNo === selectedChapterNo) ??
      activeBook.chapters[0] ??
      null
    );
  }, [activeBook, selectedChapterNo]);

  const currentProgress = useMemo(() => {
    if (!activeCircle || !activeChapter) return null;
    return (
      myProgress.find(
        (p) => p.circleId === activeCircle.id && p.chapterNo === activeChapter.chapterNo
      ) ?? null
    );
  }, [myProgress, activeCircle, activeChapter]);

  useEffect(() => {
    setCheckedSections(currentProgress?.completedSections ?? []);
    setAnswers(currentProgress?.submittedAnswers ?? {});
    setReattemptMode(false);
    if (currentProgress?.selfRatings && currentProgress.selfRatings.length > 0) {
      setRatings(currentProgress.selfRatings);
    } else if (activeChapter && activeChapter.learningOutcomes.length > 0) {
      setRatings(activeChapter.learningOutcomes.map(() => 4));
    } else {
      setRatings([4, 4, 4]);
    }
  }, [currentProgress, activeChapter]);

  const ensureCircleForBook = async (): Promise<string> => {
    if (activeCircle && (!activeBook || activeCircle.bookId === activeBook.id)) {
      if (!activeCircle.memberIds.includes(myUid)) {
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
          ? "🎉 অভিনন্দন! পড়া সম্পন্ন ঘোষিত হয়েছে — এখন অনুশীলনী জমা দিতে পারবেন।"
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

  const submitExercises = async (isReattempt = false) => {
    if (!activeChapter) return;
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
      notify(
        isReattempt
          ? `🔄 পুনঃচেষ্টা সফলভাবে সংরক্ষিত হয়েছে! নতুন অটো-স্কোর: ${score}`
          : `✅ অনুশীলনী সফলভাবে জমা হয়েছে! তাৎক্ষণিক অটো-স্কোর: ${score} — উত্তরপত্র আনলক হয়েছে।`,
        "ok"
      );
      onRefresh();
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setSubmittingQuiz(false);
    }
  };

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
      notify("⭐ আপনার শিখনফল আত্মমূল্যায়ন (Confidence Calibration) সংরক্ষিত হয়েছে!", "ok");
      onRefresh();
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setSavingRatings(false);
    }
  };

  const circleSessions = useMemo(
    () => (activeCircle ? sessions.filter((s) => s.circleId === activeCircle.id) : sessions),
    [sessions, activeCircle]
  );

  const liveMeetingUrl = useMemo(() => {
    const raw =
      circleSessions[0]?.meetingUrl ||
      activeCircle?.defaultMeetingUrl ||
      `${customization.customJitsiUrl}/SPARC_${(activeCircle?.id ?? "Cohort").slice(0, 8)}`;
    return raw;
  }, [circleSessions, activeCircle, customization.customJitsiUrl]);

  const isJitsiRoom = useMemo(
    () =>
      /jit\.si|jitsi/i.test(liveMeetingUrl) ||
      (customization.customJitsiUrl && liveMeetingUrl.startsWith(customization.customJitsiUrl)),
    [liveMeetingUrl, customization.customJitsiUrl]
  );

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

  const isSubmitted =
    currentProgress?.status === "Exercises Submitted" ||
    currentProgress?.status === "Learning Verified";

  const autoQuestions = useMemo(
    () => (activeChapter?.questions ?? []).filter((q) => q.isAutoScored),
    [activeChapter]
  );
  const openQuestions = useMemo(
    () => (activeChapter?.questions ?? []).filter((q) => !q.isAutoScored),
    [activeChapter]
  );
  const autoMaxMarks = useMemo(
    () => autoQuestions.reduce((acc, q) => acc + q.maxMarks, 0),
    [autoQuestions]
  );
  const openMaxMarks = useMemo(
    () => openQuestions.reduce((acc, q) => acc + q.maxMarks, 0),
    [openQuestions]
  );
  const answeredCount = useMemo(
    () =>
      (activeChapter?.questions ?? []).filter((q) => (answers[q.id] ?? "").trim().length > 0)
        .length,
    [activeChapter, answers]
  );

  const renderQuestionCard = (q: WebQuestion) => {
    const cat = resolveQuestionCategory(q);
    const meta = QUESTION_TYPE_META[cat] ?? QUESTION_TYPE_META.short_answer;
    const val = answers[q.id] ?? "";
    const locked = isSubmitted && !(reattemptMode && q.isAutoScored);
    const primaryBn = cleanPrimaryPromptBn(q);
    const showEn = Boolean(q.promptEn && q.promptEn.trim() && q.promptEn.trim() !== primaryBn);
    const awarded = currentProgress?.awardedMarksByQId?.[q.id];
    const openAwarded = currentProgress?.openQuestionScores?.[q.id];
    const diff = (q.difficulty ?? "Moderate").toLowerCase();
    const diffLabel = diff.includes("easy")
      ? "🟢 সহজ"
      : diff.includes("challeng") || diff.includes("hard")
      ? "🔴 কঠিন"
      : "🟡 মাঝারি";
    const domainLabel =
      (q.domain ?? "").toLowerCase().includes("prac") ? "🛠️ প্রায়োগিক" : "📘 তাত্ত্বিক";

    return (
      <div
        key={q.id}
        className="p-4 rounded-2xl bg-slate-50/90 border border-slate-200/90 space-y-3 transition hover:border-slate-300"
      >
        {/* Top Metadata Row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-slate-900 text-white">
              প্রশ্ন {q.questionNo}
            </span>
            <Pill tone={q.isAutoScored ? "emerald" : "blue"}>
              {meta.emoji} অংশ {q.sectionCode} • {meta.bn}
            </Pill>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white border border-slate-200 text-slate-700">
              {diffLabel}
            </span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white border border-slate-200 text-slate-700">
              {domainLabel}
            </span>
            {q.bookPageRef && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 border border-amber-200 text-amber-900">
                📖 {q.bookPageRef}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {isSubmitted && q.isAutoScored && awarded != null && (
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                  awarded >= q.maxMarks
                    ? "bg-emerald-100 text-emerald-900"
                    : awarded > 0
                    ? "bg-amber-100 text-amber-900"
                    : "bg-red-100 text-red-800"
                }`}
              >
                {awarded >= q.maxMarks
                  ? `✓ সঠিক (+${awarded}/${q.maxMarks})`
                  : awarded > 0
                  ? `⚡ আংশিক (+${awarded}/${q.maxMarks})`
                  : `✗ ভুল (0/${q.maxMarks})`}
              </span>
            )}
            {isSubmitted && !q.isAutoScored && (
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-100 text-sky-900">
                {openAwarded != null
                  ? `🎓 মেন্টর নম্বর: ${openAwarded}/${q.maxMarks}`
                  : "⏳ মেন্টর মূল্যায়নাধীন"}
              </span>
            )}
            <span className="text-[11px] font-bold text-slate-600 bg-white px-2.5 py-0.5 rounded-full border border-slate-200">
              মান: {q.maxMarks}
            </span>
          </div>
        </div>

        {/* Bilingual Prompt */}
        <div className="space-y-1">
          <p className="text-sm font-bold text-slate-900 leading-relaxed">
            {cat === "fill_blank" ? renderPromptWithInlineBlank(primaryBn, val) : primaryBn}
          </p>
          {showEn && (
            <p className="text-xs text-slate-600 leading-relaxed">
              {cat === "fill_blank" ? renderPromptWithInlineBlank(q.promptEn!, val) : q.promptEn}
            </p>
          )}
        </div>

        {/* Dedicated Question Type Inputs */}
        {cat === "fill_blank" ? (
          <div className="p-3 rounded-xl bg-white border border-emerald-200/90 space-y-1.5">
            <label className="text-[11px] font-bold text-[#0F5132] block">
              ✏️ শূন্যস্থানের সঠিক শব্দ বা সংখ্যাটি লিখুন:
            </label>
            <input
              type="text"
              disabled={locked}
              value={val}
              onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
              placeholder={meta.placeholder}
              className={`${inputCls} font-semibold`}
            />
          </div>
        ) : cat === "one_word" ? (
          <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-1.5">
            <label className="text-[11px] font-bold text-slate-700 block">
              🔤 এক শব্দে / সংক্ষিপ্ত পরিভাষায় উত্তর লিখুন:
            </label>
            <input
              type="text"
              disabled={locked}
              value={val}
              onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
              placeholder={meta.placeholder}
              className={`${inputCls} font-semibold`}
            />
          </div>
        ) : cat === "true_false" ? (
          <div className="grid grid-cols-2 gap-2.5">
            {[
              { value: "True", label: "✓ সত্য (True)" },
              { value: "False", label: "✗ মিথ্যা (False)" },
            ].map((tf) => {
              const normVal = val.trim().toLowerCase();
              const isChosen =
                tf.value === "True"
                  ? normVal === "true" || normVal === "সত্য"
                  : normVal === "false" || normVal === "মিথ্যা";
              return (
                <button
                  key={tf.value}
                  type="button"
                  disabled={locked}
                  onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: tf.value }))}
                  className={`px-4 py-2.5 rounded-xl border text-xs font-bold transition ${
                    locked ? "opacity-80 cursor-not-allowed" : "cursor-pointer"
                  } ${
                    isChosen
                      ? "bg-[#0F5132] border-[#0F5132] text-white shadow-xs"
                      : "bg-white border-slate-200 hover:bg-slate-100 text-slate-800"
                  }`}
                >
                  {tf.label}
                </button>
              );
            })}
          </div>
        ) : cat === "matching" ? (
          (() => {
            const leftItems = extractMatchingItems(q);
            const rightChoices = (q.options.length > 0 ? q.options : ["(a)", "(b)", "(c)", "(d)"]).map(
              (o, i) => extractOptionKey(o, i)
            );
            const pairMap = parseMatchingAnswerMap(val);
            return (
              <div className="space-y-3 p-3.5 rounded-xl bg-white border border-slate-200">
                {/* Right Column Choices Reference */}
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80 space-y-1">
                  <p className="text-[11px] font-bold text-slate-700">
                    ডান কলামের বিকল্পসমূহ (প্রতিটি নম্বরের পাশে সঠিক অক্ষরটি বেছে নিন):
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 text-xs">
                    {rightChoices.map((rc) => (
                      <div key={rc.key} className="flex items-start gap-1.5 text-slate-800">
                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-[#0F5132] font-extrabold text-[11px] uppercase">
                          {rc.key}
                        </span>
                        <span>{rc.cleanText}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Interactive Row-by-Row Pair Matcher */}
                <div className="space-y-2">
                  {leftItems.map((item) => {
                    const pickedKey = pairMap[item.num] ?? "";
                    return (
                      <div
                        key={item.num}
                        className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-200/90 bg-slate-50/60"
                      >
                        <div className="text-xs font-semibold text-slate-900 flex-1 min-w-[180px]">
                          <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-slate-800 text-white text-[11px] font-bold mr-2">
                            {item.num}
                          </span>
                          {item.label}
                        </div>
                        <div className="flex items-center gap-1.5">
                          {rightChoices.map((rc) => {
                            const active = pickedKey === rc.key;
                            return (
                              <button
                                key={rc.key}
                                type="button"
                                disabled={locked}
                                onClick={() => {
                                  const nextMap = { ...pairMap, [item.num]: rc.key };
                                  const encoded = serializeMatchingAnswerMap(leftItems, nextMap);
                                  setAnswers((prev) => ({ ...prev, [q.id]: encoded }));
                                }}
                                className={`w-8 h-8 rounded-lg border text-xs font-extrabold uppercase transition ${
                                  locked ? "opacity-80 cursor-not-allowed" : "cursor-pointer"
                                } ${
                                  active
                                    ? "bg-[#0F5132] border-[#0F5132] text-white shadow-xs"
                                    : "bg-white border-slate-300 hover:bg-emerald-50 text-slate-700"
                                }`}
                              >
                                {rc.key}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <p className="text-[11px] text-slate-500 font-medium">
                  আপনার মিলকরণ উত্তর:{" "}
                  <strong className="text-[#0F5132]">{val || "এখনো নির্বাচন করা হয়নি"}</strong>
                </p>
              </div>
            );
          })()
        ) : q.options.length > 0 ? (
          /* MCQ (Section C) */
          <div className="space-y-1.5">
            {q.options.map((opt, oIdx) => {
              const letter = String.fromCharCode(65 + oIdx);
              const selected = val === opt;
              return (
                <label
                  key={oIdx}
                  className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border text-xs transition ${
                    locked ? "opacity-85 cursor-not-allowed" : "cursor-pointer"
                  } ${
                    selected
                      ? "bg-emerald-50 border-[#0F5132] font-bold text-[#0F5132]"
                      : "bg-white border-slate-200 hover:bg-slate-100 text-slate-800"
                  }`}
                >
                  <input
                    type="radio"
                    name={`q-${q.id}`}
                    disabled={locked}
                    checked={selected}
                    onChange={() => setAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                  />
                  <span
                    className={`inline-flex items-center justify-center w-5 h-5 rounded-md text-[11px] font-extrabold ${
                      selected ? "bg-[#0F5132] text-white" : "bg-slate-100 text-slate-700"
                    }`}
                  >
                    {letter}
                  </span>
                  <span className="flex-1">{opt}</span>
                </label>
              );
            })}
          </div>
        ) : (
          /* Open / Analytical Questions (Sections F–J) */
          <textarea
            rows={4}
            disabled={locked}
            value={val}
            onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
            placeholder={meta.placeholder}
            className={`${inputCls} bg-white`}
          />
        )}

        {/* Answer Key & Model Points Unlock Box */}
        {isSubmitted &&
          (q.correctAnswer || q.explanationBn || q.explanationEn || q.modelPoints.length > 0) && (
            <div className="mt-2 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs space-y-1.5">
              <p className="font-bold text-emerald-950 flex items-center gap-1">
                <KeyRound className="w-3.5 h-3.5 text-[#0F5132]" /> আনলককৃত আদর্শ উত্তর ও ব্যাখ্যা:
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
                <div className="space-y-0.5">
                  <p className="font-semibold text-emerald-950">মেন্টর মূল্যায়ন নির্দেশিকা (Model Points):</p>
                  <ul className="list-disc pl-4 text-slate-700 space-y-0.5">
                    {q.modelPoints.map((mp, mIdx) => (
                      <li key={mIdx}>{mp}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Top Bar: Sub-tab Switch + Book, Circle & Chapter Picker */}
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setSubTab("practice")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg cursor-pointer ${
              subTab === "practice" ? "bg-white text-[#0F5132] shadow-sm font-bold" : "text-slate-600"
            }`}
          >
            <ClipboardCheck className="w-4 h-4" /> অনুশীলন, কুইজ ও উত্তরপত্র
          </button>
          <button
            type="button"
            onClick={() => setSubTab("live")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg cursor-pointer ${
              subTab === "live" ? "bg-white text-[#0F5132] shadow-sm font-bold" : "text-slate-600"
            }`}
          >
            <Video className="w-4 h-4" /> ইন-ব্রাউজার লাইভ সেশন রুম
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {books.length > 1 && (
            <div className="inline-flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5 text-[#0F5132]" />
              <select
                value={activeBook?.id ?? ""}
                onChange={(e) => {
                  const bid = e.target.value;
                  setSelectedBookIdOverride(bid);
                  const matchedCircle = circles.find((c) => c.bookId === bid);
                  if (matchedCircle) onSelectCircleId(matchedCircle.id);
                  onSelectChapterNo(1);
                }}
                className={`${inputCls} w-auto text-xs font-semibold`}
              >
                {books.map((b) => (
                  <option key={b.id} value={b.id}>
                    📚 {b.title}
                  </option>
                ))}
              </select>
            </div>
          )}
          {circles.length > 0 && (
            <select
              value={activeCircle?.id ?? ""}
              onChange={(e) => {
                setSelectedBookIdOverride("");
                onSelectCircleId(e.target.value);
              }}
              className={`${inputCls} w-auto text-xs font-semibold`}
            >
              {circles.map((c) => (
                <option key={c.id} value={c.id}>
                  👥 {c.name}
                </option>
              ))}
            </select>
          )}
          {activeBook && (
            <select
              value={activeChapter?.chapterNo ?? 1}
              onChange={(e) => onSelectChapterNo(Number(e.target.value))}
              className={`${inputCls} w-auto text-xs font-semibold`}
            >
              {activeBook.chapters.map((ch) => (
                <option key={ch.id} value={ch.chapterNo}>
                  অধ্যায় {ch.chapterNo}: {ch.title} ({ch.questions.length} প্রশ্ন)
                </option>
              ))}
            </select>
          )}
        </div>
      </Card>

      {subTab === "practice" ? (
        !activeChapter ? (
          <Empty>এই বইয়ে এখনো কোনো অনুশীলনী যুক্ত করা হয়নি।</Empty>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* LEFT: Section Checklist + Score Summary + Self-Ratings */}
            <div className="lg:col-span-4 space-y-4">
              <Card className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900">📋 পাঠের ধাপ ও স্ব-ঘোষণা</h3>
                  <Pill tone={isSubmitted ? "emerald" : "amber"}>
                    {currentProgress?.status ?? "Not Started"}
                  </Pill>
                </div>

                {activeChapter.sections.length > 0 ? (
                  <div className="space-y-2">
                    {activeChapter.sections.map((sec) => {
                      const checked = checkedSections.includes(sec.id);
                      return (
                        <label
                          key={sec.id}
                          className="flex items-start gap-2.5 p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              setCheckedSections((prev) =>
                                e.target.checked ? [...prev, sec.id] : prev.filter((x) => x !== sec.id)
                              );
                            }}
                            className="mt-0.5"
                          />
                          <span className={checked ? "line-through text-slate-500" : "text-slate-800 font-medium"}>
                            {sec.title}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-slate-600">
                    পুরো অধ্যায়টি মনোযোগ দিয়ে পড়া শেষ হলে নিচের বাটনে ক্লিক করে পড়া সম্পন্ন ঘোষণা করুন।
                  </p>
                )}

                <div className="flex flex-col gap-2 pt-1">
                  <Btn
                    variant="ghost"
                    busy={busyStage}
                    onClick={() => declareStage("Reading in Progress")}
                    className="w-full justify-center"
                  >
                    পাঠ চলমান সংরক্ষণ করুন
                  </Btn>
                  <Btn
                    busy={busyStage}
                    onClick={() => declareStage("Reading Completed")}
                    className="w-full justify-center"
                  >
                    <CheckCircle2 className="w-4 h-4 mr-1.5" /> পড়া সম্পন্ন ঘোষণা করুন
                  </Btn>
                </div>
              </Card>

              {/* Score Summary Box */}
              <Card className="space-y-2.5 bg-emerald-50/50 border-emerald-200">
                <h3 className="text-sm font-bold text-emerald-950">📊 মূল্যায়ন ও নম্বর কাঠামো</h3>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="p-2.5 rounded-lg bg-white border border-emerald-200">
                    <p className="text-slate-500">অটো-স্কোর (অংশ A–E)</p>
                    <p className="text-lg font-bold text-[#0F5132]">
                      {currentProgress ? `${currentProgress.autoScore} / ${autoMaxMarks}` : `— / ${autoMaxMarks}`}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-lg bg-white border border-emerald-200">
                    <p className="text-slate-500">মেন্টর স্কোর (অংশ F–J)</p>
                    <p className="text-lg font-bold text-[#0F5132]">
                      {currentProgress?.supervisorScore != null
                        ? `${currentProgress.supervisorScore} / ${openMaxMarks}`
                        : openMaxMarks > 0
                        ? `অপেক্ষমাণ (${openMaxMarks})`
                        : "—"}
                    </p>
                  </div>
                </div>
                <p className="text-[11px] text-slate-600 font-medium">
                  মোট পূর্ণমান: <strong>{activeChapter.totalMarks}</strong> • পাস নম্বর:{" "}
                  <strong>{activeChapter.passMarks}</strong> • উত্তর দেওয়া হয়েছে:{" "}
                  <strong>
                    {answeredCount}/{activeChapter.questions.length}
                  </strong>
                </p>
              </Card>

              {/* Confidence Calibration */}
              <Card className="space-y-3">
                <h3 className="text-sm font-bold text-slate-900">⭐ শিখনফল আত্মমূল্যায়ন (LO Calibration)</h3>
                <p className="text-xs text-slate-600">
                  এই অধ্যায়ের শিখনফলগুলো আপনি কতটুকু আয়ত্ত করতে পেরেছেন (১–৫ তারকা)?
                </p>
                {(activeChapter.learningOutcomes.length > 0
                  ? activeChapter.learningOutcomes
                  : ["মূল তাত্ত্বিক ধারণা", "প্রমাণ ও উদাহরণ বিশ্লেষণ", "নিজের ভাষায় সমালোচনা"]
                ).map((outcome, idx) => {
                  const val = ratings[idx] ?? 4;
                  return (
                    <div key={idx} className="space-y-1 text-xs p-2 rounded-lg bg-slate-50 border border-slate-200/70">
                      <p className="text-slate-800 font-medium leading-snug">{outcome}</p>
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
                <Btn variant="ghost" busy={savingRatings} onClick={saveSelfRatings} className="w-full justify-center">
                  রেটিং সংরক্ষণ করুন
                </Btn>
              </Card>
            </div>

            {/* RIGHT: Full 10-Type SPARC Template Exercise Sheet */}
            <div className="lg:col-span-8 space-y-4">
              <Card className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      📝 অধ্যায় {activeChapter.chapterNo}: {activeChapter.title} ({activeChapter.questions.length}টি প্রশ্ন)
                    </h2>
                    <p className="text-xs text-slate-500">
                      অংশ A–E (শূন্যস্থান, এক কথায়, MCQ, সত্য/মিথ্যা ও মিলকরণ) তাৎক্ষণিক অটো-মূল্যায়িত এবং অংশ F–J মেন্টর কর্তৃক মূল্যায়িত।
                    </p>
                  </div>

                  {isSubmitted && !currentProgress?.reattemptUsed && autoQuestions.length > 0 && (
                    <Btn
                      variant={reattemptMode ? "ghost" : "amber"}
                      onClick={() => setReattemptMode((v) => !v)}
                    >
                      <RefreshCw className="w-3.5 h-3.5 mr-1" />
                      {reattemptMode ? "পুনঃচেষ্টা বাতিল করুন" : "অটো-কুইজ পুনঃচেষ্টা (১ বার সুযোগ)"}
                    </Btn>
                  )}
                </div>

                {activeChapter.questions.length === 0 ? (
                  <Empty>
                    এই অধ্যায়ে এখনো কোনো অনুশীলনী যোগ করা হয়নি। আপনি পরের ট্যাব থেকে গবেষণা বা ব্যবহারিক কাজ জমা দিতে পারেন, অথবা অন্য অধ্যায় নির্বাচন করুন।
                  </Empty>
                ) : (
                  <div className="space-y-6">
                    {/* Part I: Auto-Scored Questions (A-E) */}
                    {autoQuestions.length > 0 && (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2">
                          <span className="text-xs font-extrabold text-[#0F5132]">
                            ⚡ প্রথম ভাগ (অংশ A–E): স্বয়ংক্রিয়ভাবে মূল্যায়িত প্রশ্ন ({autoQuestions.length}টি)
                          </span>
                          <span className="text-xs font-bold text-emerald-900">পূর্ণমান: {autoMaxMarks}</span>
                        </div>
                        <div className="space-y-3.5">{autoQuestions.map(renderQuestionCard)}</div>
                      </div>
                    )}

                    {/* Part II: Mentor-Graded Analytical Questions (F-J) */}
                    {openQuestions.length > 0 && (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between bg-sky-50 border border-sky-200 rounded-xl px-3.5 py-2">
                          <span className="text-xs font-extrabold text-sky-950">
                            🎓 দ্বিতীয় ভাগ (অংশ F–J): সৃজনশীল ও বিশ্লেষণী প্রশ্ন ({openQuestions.length}টি)
                          </span>
                          <span className="text-xs font-bold text-sky-900">পূর্ণমান: {openMaxMarks}</span>
                        </div>
                        <div className="space-y-3.5">{openQuestions.map(renderQuestionCard)}</div>
                      </div>
                    )}

                    {/* Submit / Locked / Reattempt Footer */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
                      <span className="text-xs text-slate-600">
                        {isSubmitted && !reattemptMode ? (
                          <span className="inline-flex items-center gap-1.5 font-semibold text-[#0F5132]">
                            <Lock className="w-3.5 h-3.5" /> অনুশীলনী জমাদান সম্পন্ন ও উত্তরপত্র আনলককৃত
                          </span>
                        ) : reattemptMode ? (
                          <span className="font-semibold text-amber-800">
                            🔄 পুনঃচেষ্টা মোড সক্রিয় — অংশ A–E সংশোধন করে নিচে জমা দিন
                          </span>
                        ) : (
                          <span>
                            জমা দেওয়ার সাথে সাথে অটো-স্কোর ও লকড উত্তরপত্র আনলক হবে ({answeredCount}/
                            {activeChapter.questions.length} উত্তর সম্পন্ন)
                          </span>
                        )}
                      </span>

                      {!isSubmitted ? (
                        <Btn
                          busy={submittingQuiz}
                          onClick={() => submitExercises(false)}
                          className="px-6 py-2.5 text-sm"
                        >
                          ✅ অনুশীলনী জমা দিন ও উত্তরপত্র আনলক করুন
                        </Btn>
                      ) : reattemptMode ? (
                        <Btn
                          variant="amber"
                          busy={submittingQuiz}
                          onClick={() => submitExercises(true)}
                          className="px-6 py-2.5 text-sm"
                        >
                          🔄 পুনঃচেষ্টা জমা দিন (১/১ সুযোগ)
                        </Btn>
                      ) : null}
                    </div>
                  </div>
                )}
              </Card>
            </div>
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

            {embedLiveOpen && isJitsiRoom && (
              <div className="rounded-2xl overflow-hidden border-2 border-[#0F5132] bg-slate-950 shadow-lg">
                <iframe
                  src={`${liveMeetingUrl}#userInfo.displayName="${encodeURIComponent(myName)}"`}
                  allow="camera; microphone; fullscreen; display-capture; autoplay"
                  className="w-full h-[68vh] border-0"
                  title="SPARC Live Circle Room"
                />
              </div>
            )}
          </Card>

          {/* 40-Min Presentation Slide Outline (from Excel Sheet 3) */}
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

          {/* Scheduled Online Sessions List */}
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

                  {ses.presenterUserId === myUid && (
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
    </div>
  );
}
