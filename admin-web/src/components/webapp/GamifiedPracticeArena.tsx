"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  Clock,
  Flame,
  Heart,
  Lightbulb,
  Lock,
  Puzzle,
  RotateCcw,
  Scissors,
  Shield,
  Snowflake,
  Sparkles,
  Swords,
  Trophy,
  Users,
  Zap,
} from "lucide-react";
import { friendlyError, server } from "@/lib/server";
import type {
  WebChapter,
  WebCircle,
  WebGamifiedRun,
  WebProfile,
  WebProgress,
  WebQuizDuel,
} from "@/lib/webappData";
import { Btn, Card, Pill } from "@/components/ui";

export type ArcadeModeKey =
  | "blitz"
  | "survival"
  | "duel"
  | "boss_review"
  | "flashcard"
  | "puzzle";

interface ArcadeQuestion {
  id: string;
  question_no: number;
  section_code: string;
  category: string;
  max_marks: number;
  prompt_bn: string;
  prompt_en: string;
  book_page_ref: string;
  options: string[];
  correct_answer: string;
  explanation_bn: string;
}

interface FlashcardItem {
  id: string;
  tag: string;
  front: string;
  back: string;
}

interface Props {
  myUid: string;
  myName: string;
  myPoints: number;
  myBadges: string[];
  chapter: WebChapter;
  activeCircle: WebCircle | null;
  profiles: WebProfile[];
  currentProgress: WebProgress | null;
  gamifiedRuns: WebGamifiedRun[];
  quizDuels: WebQuizDuel[];
  isAnswerReleased: boolean;
  notify: (msg: string, tone?: "ok" | "err") => void;
  onRefresh: () => void;
}

function normAns(raw: string): string {
  const asciiDigits = raw.replace(/[০-৯]/g, (d) =>
    String("০১২৩৪৫৬৭৮৯".indexOf(d))
  );
  return asciiDigits
    .trim()
    .replace(/^[.,;:!?"'()[\]{}]+|[.,;:!?"'()[\]{}]+$/g, "")
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function normBool(raw: string): string {
  const n = normAns(raw);
  if (["true", "t", "yes", "1", "সত্য", "হ্যাঁ", "ঠিক"].includes(n)) return "true";
  if (["false", "f", "no", "0", "মিথ্যা", "না", "ভুল"].includes(n)) return "false";
  return n;
}

function isArcadeAnswerCorrect(q: ArcadeQuestion, givenRaw: string): boolean {
  const given = normAns(givenRaw);
  if (!given || !q.correct_answer.trim()) return false;

  if (q.category === "matching") {
    const parsePairs = (s: string) => {
      const ascii = s.replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d)));
      const map: Record<string, string> = {};
      const re = /([0-9]+)\s*[-:=–>.)]+\s*([a-zA-Z])/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(ascii)) !== null) {
        map[m[1]] = m[2].toLowerCase();
      }
      return map;
    };
    const exp = parsePairs(q.correct_answer);
    const keys = Object.keys(exp);
    if (keys.length > 0) {
      const got = parsePairs(givenRaw);
      return keys.every((k) => got[k] === exp[k]);
    }
  }

  const tokens = q.correct_answer.split("|").map((t) => t.trim()).filter(Boolean);
  for (const tok of tokens) {
    const nt = normAns(tok);
    if (!nt) continue;
    if (given === nt) return true;
    if (q.category === "true_false" && normBool(givenRaw) === normBool(tok)) {
      return true;
    }
    if (["a", "b", "c", "d"].includes(nt) && q.options.length > 0) {
      const idx = nt.charCodeAt(0) - 97;
      if (idx >= 0 && idx < q.options.length && given === normAns(q.options[idx])) {
        return true;
      }
    }
  }
  return false;
}

function resolveScholarLeague(points: number): {
  emoji: string;
  titleBn: string;
  nextAt: number;
  toneCls: string;
} {
  if (points >= 800) {
    return {
      emoji: "💎",
      titleBn: "ডায়মন্ড স্কলার লিগ",
      nextAt: 1500,
      toneCls: "bg-indigo-100 text-indigo-950 border-indigo-300",
    };
  }
  if (points >= 400) {
    return {
      emoji: "🥇",
      titleBn: "গোল্ড গবেষক লিগ",
      nextAt: 800,
      toneCls: "bg-amber-100 text-amber-950 border-amber-300",
    };
  }
  if (points >= 150) {
    return {
      emoji: "🥈",
      titleBn: "সিলভার বিশ্লেষক লিগ",
      nextAt: 400,
      toneCls: "bg-slate-200 text-slate-900 border-slate-300",
    };
  }
  return {
    emoji: "🥉",
    titleBn: "ব্রোঞ্জ পাঠক লিগ",
    nextAt: 150,
    toneCls: "bg-orange-100 text-orange-950 border-orange-300",
  };
}

function buildplayableChoices(q: ArcadeQuestion, pool: ArcadeQuestion[]): string[] {
  if (q.category === "true_false") {
    return ["সত্য (True)", "মিথ্যা (False)"];
  }
  if (q.options && q.options.length >= 2 && q.category !== "matching") {
    return q.options;
  }
  if (q.category === "matching") {
    const cleanCorr = q.correct_answer.trim();
    if (!cleanCorr) return ["1-a, 2-b, 3-c, 4-d", "1-b, 2-a, 3-d, 4-c"];
    return [
      cleanCorr,
      "1-a, 2-b, 3-c, 4-d",
      "1-d, 2-c, 3-b, 4-a",
      "1-b, 2-d, 3-a, 4-c",
    ].filter((v, idx, arr) => arr.indexOf(v) === idx);
  }
  // For fill_blank / one_word: build smart clickable Word Tiles!
  const primaryCorrect = q.correct_answer.split("|")[0]?.trim() || "সঠিক উত্তর";
  const distractors = pool
    .filter((other) => other.id !== q.id && other.correct_answer.trim())
    .map((other) => other.correct_answer.split("|")[0]?.trim())
    .filter((x): x is string => Boolean(x) && normAns(x) !== normAns(primaryCorrect));

  const fallbackPool = ["তাত্ত্বিক কাঠামো", "গুণগত পদ্ধতি", "৩", "৫", "প্রাথমিক উপাত্ত", "সমালোচনামূলক"];
  const combined = [...distractors, ...fallbackPool].filter(
    (x, i, a) => normAns(x) !== normAns(primaryCorrect) && a.findIndex((y) => normAns(y) === normAns(x)) === i
  );
  const picks = [primaryCorrect, ...combined.slice(0, 3)];
  // Deterministic shuffle by question id
  return [...picks].sort((a, b) =>
    ((a.length * 17 + q.question_no * 31) % 11) - ((b.length * 17 + q.question_no * 31) % 11)
  );
}

export default function GamifiedPracticeArena({
  myUid,
  myPoints,
  myBadges,
  chapter,
  activeCircle,
  profiles,
  currentProgress,
  gamifiedRuns,
  quizDuels,
  isAnswerReleased,
  notify,
  onRefresh,
}: Props) {
  const [activeMode, setActiveMode] = useState<ArcadeModeKey | null>(null);
  const [loadingDeck, setLoadingDeck] = useState(false);
  const [deckQuestions, setDeckQuestions] = useState<ArcadeQuestion[]>([]);
  const [lockedForExam, setLockedForExam] = useState(!isAnswerReleased);

  // Gameplay state
  const [playQueue, setPlayQueue] = useState<ArcadeQuestion[]>([]);
  const [qIndex, setQIndex] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [combo, setCombo] = useState(1);
  const [maxCombo, setMaxCombo] = useState(1);
  const [hearts, setHearts] = useState(3);
  const [timerSec, setTimerSec] = useState(60);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [finished, setFinished] = useState(false);
  const [savingResult, setSavingResult] = useState(false);
  const [earnedSummary, setEarnedSummary] = useState<{
    xp: number;
    badge: string | null;
    dailyUsed: number;
    duelOutcomeText?: string;
  } | null>(null);

  // Lifelines (1 per run)
  const [usedHint, setUsedHint] = useState(false);
  const [usedFifty, setUsedFifty] = useState(false);
  const [usedFreeze, setUsedFreeze] = useState(false);
  const [hintBanner, setHintBanner] = useState<string>("");
  const [hiddenChoices, setHiddenChoices] = useState<string[]>([]);
  const [lastFeedback, setLastFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  // Duel specific state
  const [selectedOpponentId, setSelectedOpponentId] = useState<string>("");
  const [respondingDuel, setRespondingDuel] = useState<WebQuizDuel | null>(null);
  const [duelStage, setDuelStage] = useState<"pick" | "playing">("pick");

  // Flashcard specific state
  const [flashIdx, setFlashIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [masteredFlashIds, setMasteredFlashIds] = useState<string[]>([]);

  const league = useMemo(() => resolveScholarLeague(myPoints), [myPoints]);

  // Circle Co-op Weekly Quest Aggregation (Goal: 500 XP per circle)
  const coopStats = useMemo(() => {
    const memberSet = new Set(activeCircle?.memberIds ?? [myUid]);
    const sevenDaysAgo = Date.now() - 7 * 86400 * 1000;
    const weeklyRuns = gamifiedRuns.filter((r) => {
      const ts = r.createdAt ? new Date(r.createdAt).getTime() : Date.now();
      return (
        (activeCircle ? r.circleId === activeCircle.id || memberSet.has(r.userId) : r.userId === myUid) &&
        ts >= sevenDaysAgo
      );
    });
    const totalXp = weeklyRuns.reduce((acc, r) => acc + r.xpAwarded, 0);
    const goalXp = Math.max((activeCircle?.memberIds.length ?? 3) * 60, 300);
    const byUser: Record<string, { name: string; xp: number }> = {};
    weeklyRuns.forEach((r) => {
      const prev = byUser[r.userId] ?? { name: r.userName, xp: 0 };
      prev.xp += r.xpAwarded;
      byUser[r.userId] = prev;
    });
    const topContributors = Object.values(byUser)
      .sort((a, b) => b.xp - a.xp)
      .slice(0, 3);
    return {
      totalXp,
      goalXp,
      pct: Math.min(100, Math.round((totalXp / goalXp) * 100)),
      topContributors,
    };
  }, [activeCircle, gamifiedRuns, myUid]);

  // Chapter Top-3 Arcade Speed Leaderboard
  const chapterTopThree = useMemo(() => {
    const bestByUser: Record<string, WebGamifiedRun> = {};
    gamifiedRuns
      .filter((r) => r.chapterId === chapter.id)
      .forEach((r) => {
        const cur = bestByUser[r.userId];
        if (!cur || r.xpAwarded > cur.xpAwarded || (r.xpAwarded === cur.xpAwarded && r.maxCombo > cur.maxCombo)) {
          bestByUser[r.userId] = r;
        }
      });
    return Object.values(bestByUser)
      .sort((a, b) => b.xpAwarded - a.xpAwarded)
      .slice(0, 3);
  }, [gamifiedRuns, chapter.id]);

  // Pending Incoming 1v1 Duels for current user
  const pendingIncomingDuels = useMemo(
    () =>
      quizDuels.filter(
        (d) => d.status === "pending" && d.opponentId === myUid && d.chapterId === chapter.id
      ),
    [quizDuels, myUid, chapter.id]
  );

  const recentChapterDuels = useMemo(
    () =>
      quizDuels
        .filter(
          (d) =>
            d.chapterId === chapter.id &&
            (d.challengerId === myUid || d.opponentId === myUid)
        )
        .slice(0, 4),
    [quizDuels, chapter.id, myUid]
  );

  const circlePeers = useMemo(() => {
    const ids = new Set(activeCircle?.memberIds ?? []);
    const list = profiles.filter((p) => p.id !== myUid && (ids.size === 0 || ids.has(p.id)));
    return list.length > 0 ? list : profiles.filter((p) => p.id !== myUid).slice(0, 12);
  }, [activeCircle, profiles, myUid]);

  // Build Flashcard Deck (safe even when exam answers are locked!)
  const flashcards: FlashcardItem[] = useMemo(() => {
    const cards: FlashcardItem[] = [];
    (chapter.flashNotes ?? []).forEach((note, idx) => {
      cards.push({
        id: `fn-${idx}`,
        tag: `📌 মূল ধারণা নোট #${idx + 1}`,
        front: `অধ্যায় ${chapter.chapterNo}-এর গুরুত্বপূর্ণ তাত্ত্বিক সূত্র #${idx + 1} কী?`,
        back: note,
      });
    });
    (chapter.keyTerms ?? []).forEach((kt, idx) => {
      cards.push({
        id: `kt-${idx}`,
        tag: `📖 মূল পরিভাষা ${kt.book_page ? `[${kt.book_page}]` : ""}`,
        front: kt.term,
        back: `${kt.meaning_bn}${kt.meaning_en ? ` (${kt.meaning_en})` : ""}`,
      });
    });
    if (isAnswerReleased) {
      deckQuestions.slice(0, 10).forEach((q) => {
        if (q.correct_answer) {
          cards.push({
            id: `fq-${q.id}`,
            tag: `⚡ কুইজ রিভিশন • প্রশ্ন ${q.question_no}`,
            front: q.prompt_bn,
            back: `✔ সঠিক উত্তর: ${q.correct_answer.replace(/\|/g, " / ")}${
              q.explanation_bn ? `\n💡 ${q.explanation_bn}` : ""
            }`,
          });
        }
      });
    }
    if (cards.length === 0) {
      (chapter.learningOutcomes ?? []).forEach((lo, idx) => {
        cards.push({
          id: `lo-${idx}`,
          tag: `🎯 শিখনফল #${idx + 1}`,
          front: `এই অধ্যায়ের শিখনফল #${idx + 1} আপনি নিজের ভাষায় ব্যাখ্যা করতে পারবেন কি?`,
          back: lo,
        });
      });
    }
    return cards;
  }, [chapter, deckQuestions, isAnswerReleased]);

  const resetRunCounters = (initialTimer = 60) => {
    setQIndex(0);
    setCorrectCount(0);
    setCombo(1);
    setMaxCombo(1);
    setHearts(3);
    setTimerSec(initialTimer);
    setElapsedSec(0);
    setFinished(false);
    setEarnedSummary(null);
    setUsedHint(false);
    setUsedFifty(false);
    setUsedFreeze(false);
    setHintBanner("");
    setHiddenChoices([]);
    setLastFeedback(null);
  };

  const loadDeckAndStart = useCallback(
    async (mode: ArcadeModeKey, incomingDuel?: WebQuizDuel) => {
      if (mode === "flashcard") {
        setActiveMode("flashcard");
        setFlashIdx(0);
        setFlipped(false);
        setMasteredFlashIds([]);
        resetRunCounters(0);
        return;
      }

      if (!isAnswerReleased) {
        notify(
          "🔒 এই অধ্যায়টি বর্তমানে ‘উত্তর পরে পাবলিশ হবে (পরীক্ষা মোড)’-এ লক আছে। উত্তরপত্র পাবলিশ হওয়ার আগ পর্যন্ত ফ্ল্যাশকার্ড নোটস অনুশীলন করুন!",
          "err"
        );
        return;
      }

      setLoadingDeck(true);
      try {
        const { data, error } = await server().rpc("get_arcade_practice_deck_rpc", {
          p_chapter_id: chapter.id,
        });
        if (error) throw error;

        const payload = (data ?? {}) as {
          locked_for_exam?: boolean;
          questions?: ArcadeQuestion[];
        };
        if (payload.locked_for_exam) {
          setLockedForExam(true);
          notify("🔒 উত্তরপত্র পাবলিশ হওয়ার পর আর্কেড কুইজ মোডগুলো আনলক হবে।", "err");
          return;
        }
        setLockedForExam(false);
        const allQ = (payload.questions ?? []).filter((q) => Boolean(q.correct_answer?.trim()));
        setDeckQuestions(allQ);

        if (allQ.length === 0) {
          notify("এই অধ্যায়ে এখনো কোনো অটো-স্কোরড কুইজ প্রশ্ন নেই।", "err");
          return;
        }

        let selectedQueue = [...allQ];
        if (mode === "boss_review") {
          const wrongIds = new Set(
            Object.entries(currentProgress?.awardedMarksByQId ?? {})
              .filter(([qid, marks]) => {
                const matchQ = chapter.questions.find((x) => x.id === qid);
                return matchQ?.isAutoScored && (marks ?? 0) < matchQ.maxMarks;
              })
              .map(([qid]) => qid)
          );
          const filteredWrong = allQ.filter((q) => wrongIds.has(q.id));
          selectedQueue = filteredWrong.length > 0 ? filteredWrong : allQ.slice(0, 8);
        } else if (mode === "puzzle") {
          const puzzlePreferred = allQ.filter((q) =>
            ["fill_blank", "one_word", "matching"].includes(q.category)
          );
          selectedQueue = puzzlePreferred.length >= 2 ? puzzlePreferred : allQ;
        } else if (mode === "duel") {
          if (incomingDuel) {
            const byId: Record<string, ArcadeQuestion> = {};
            allQ.forEach((q) => {
              byId[q.id] = q;
            });
            const exact = incomingDuel.questionIds.map((id) => byId[id]).filter(Boolean);
            selectedQueue = exact.length > 0 ? exact : allQ.slice(0, 5);
            setRespondingDuel(incomingDuel);
            setDuelStage("playing");
          } else {
            selectedQueue = [...allQ]
              .sort(() => Math.random() - 0.5)
              .slice(0, Math.min(5, allQ.length));
            setRespondingDuel(null);
            setDuelStage("pick");
            if (!selectedOpponentId && circlePeers[0]?.id) {
              setSelectedOpponentId(circlePeers[0].id);
            }
          }
        } else {
          selectedQueue = [...allQ].sort(() => Math.random() - 0.5);
        }

        setPlayQueue(selectedQueue);
        setActiveMode(mode);
        resetRunCounters(mode === "blitz" ? 60 : 0);
      } catch (e) {
        notify(friendlyError(e), "err");
      } finally {
        setLoadingDeck(false);
      }
    },
    [chapter, circlePeers, currentProgress, isAnswerReleased, notify, selectedOpponentId]
  );

  // Finish & Persist Run
  const finalizeRun = useCallback(
    async (
      finalCorrect: number,
      finalTotal: number,
      finalMaxCombo: number,
      finalHearts: number,
      finalElapsedSec: number
    ) => {
      if (finished || savingResult || !activeMode) return;
      setFinished(true);
      setSavingResult(true);
      try {
        if (activeMode === "duel") {
          if (respondingDuel) {
            const { data, error } = await server().rpc("submit_quiz_duel_response_rpc", {
              p_duel_id: respondingDuel.id,
              p_score: finalCorrect,
              p_time_sec: Math.max(1, finalElapsedSec),
            });
            if (error) throw error;
            const res = (data ?? {}) as { winner_id?: string | null; xp_awarded?: number };
            const won = res.winner_id === myUid;
            const tied = !res.winner_id;
            setEarnedSummary({
              xp: Number(res.xp_awarded ?? (won ? 35 : 15)),
              badge: won ? "Duel Champion" : null,
              dailyUsed: 0,
              duelOutcomeText: won
                ? `👑 অভিনন্দন! আপনি ${respondingDuel.challengerName}-কে (${finalCorrect} বনাম ${respondingDuel.challengerScore}) হারিয়ে বিজয়ী হয়েছেন!`
                : tied
                ? `🤝 চমৎকার লড়াই! ডুয়েলটি সমতায় শেষ হয়েছে (${finalCorrect}/${finalTotal})!`
                : `⚔️ ভালো চেষ্টা! ${respondingDuel.challengerName} বিজয়ী হয়েছেন (${respondingDuel.challengerScore} বনাম ${finalCorrect})।`,
            });
            notify(won ? "👑 ডুয়েল চ্যাম্পিয়ন! +৩৫ XP অর্জিত!" : "✓ ডুয়েল সম্পন্ন হয়েছে!", "ok");
          } else if (selectedOpponentId) {
            const peerName =
              circlePeers.find((p) => p.id === selectedOpponentId)?.name ?? "সহপাঠী";
            const { error } = await server().rpc("create_quiz_duel_rpc", {
              p_chapter_id: chapter.id,
              p_opponent_id: selectedOpponentId,
              p_circle_id: activeCircle?.id || null,
              p_question_ids: playQueue.map((q) => q.id),
              p_challenger_score: finalCorrect,
              p_challenger_time_sec: Math.max(1, finalElapsedSec),
              p_total_questions: finalTotal,
            });
            if (error) throw error;
            setEarnedSummary({
              xp: 10,
              badge: null,
              dailyUsed: 0,
              duelOutcomeText: `⚔️ ${peerName}-এর কাছে আপনার চ্যালেঞ্জ (${finalCorrect}/${finalTotal} • ${finalElapsedSec} সে.) রিয়েল-টাইমে পাঠানো হয়েছে!`,
            });
            notify(`⚔️ ${peerName}-কে ১v১ ডুয়েল চ্যালেঞ্জ পাঠানো হয়েছে (+১০ XP)!`, "ok");
          }
        } else {
          const { data, error } = await server().rpc("complete_gamified_practice_rpc", {
            p_chapter_id: chapter.id,
            p_circle_id: activeCircle?.id || null,
            p_mode: activeMode,
            p_correct_count: finalCorrect,
            p_total_questions: finalTotal,
            p_max_combo: finalMaxCombo,
            p_hearts_left: finalHearts,
            p_duration_seconds: Math.max(1, finalElapsedSec),
          });
          if (error) throw error;
          const res = (data ?? {}) as {
            xp_awarded?: number;
            unlocked_badge?: string | null;
            daily_xp_used?: number;
          };
          const xp = Number(res.xp_awarded ?? 0);
          setEarnedSummary({
            xp,
            badge: res.unlocked_badge ?? null,
            dailyUsed: Number(res.daily_xp_used ?? xp),
          });
          notify(
            res.unlocked_badge
              ? `🏅 নতুন ব্যাজ আনলক: ${res.unlocked_badge} (+${xp} XP)!`
              : `🎉 অনুশীলন সম্পন্ন! +${xp} XP অর্জিত হয়েছে!`,
            "ok"
          );
        }
        onRefresh();
      } catch (e) {
        notify(friendlyError(e), "err");
      } finally {
        setSavingResult(false);
      }
    },
    [
      activeCircle?.id,
      activeMode,
      chapter.id,
      circlePeers,
      finished,
      myUid,
      notify,
      onRefresh,
      playQueue,
      respondingDuel,
      savingResult,
      selectedOpponentId,
    ]
  );

  // 1-second Timer Effect for Blitz & Elapsed Stopwatch
  useEffect(() => {
    if (!activeMode || activeMode === "flashcard" || finished) return;
    if (activeMode === "duel" && duelStage !== "playing") return;

    const id = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
      if (activeMode === "blitz") {
        setTimerSec((prev) => {
          if (prev <= 1) {
            window.clearInterval(id);
            finalizeRun(correctCount, Math.max(qIndex, 1), maxCombo, hearts, elapsedSec + 1);
            return 0;
          }
          return prev - 1;
        });
      }
    }, 1000);

    return () => window.clearInterval(id);
  }, [
    activeMode,
    correctCount,
    duelStage,
    elapsedSec,
    finalizeRun,
    finished,
    hearts,
    maxCombo,
    qIndex,
  ]);

  if (chapter.arcadeEnabled === false) {
    return null;
  }

  const currentQ = playQueue[qIndex] ?? null;

  const handleAnswerTap = (choice: string) => {
    if (!currentQ || finished) return;
    const cleanChoice =
      currentQ.category === "true_false"
        ? choice.startsWith("সত্য")
          ? "True"
          : "False"
        : choice;
    const ok = isArcadeAnswerCorrect(currentQ, cleanChoice);
    const nextCorrect = ok ? correctCount + 1 : correctCount;
    const nextCombo = ok ? combo + 1 : 1;
    const nextMaxCombo = Math.max(maxCombo, nextCombo);
    const nextHearts = !ok && activeMode === "survival" ? Math.max(0, hearts - 1) : hearts;

    setCorrectCount(nextCorrect);
    setCombo(nextCombo);
    setMaxCombo(nextMaxCombo);
    setHearts(nextHearts);
    setHintBanner("");
    setHiddenChoices([]);

    if (ok && activeMode === "blitz" && nextCombo % 3 === 0) {
      setTimerSec((t) => t + 3);
      setLastFeedback({
        ok: true,
        msg: `🔥 দারুণ! ${nextCombo}x কম্বো স্ট্রিক (+৩ সেকেন্ড বোনাস সময়)!`,
      });
    } else {
      setLastFeedback({
        ok,
        msg: ok
          ? `✓ সঠিক উত্তর! (${nextCombo}x কম্বো)`
          : `✗ সঠিক উত্তর ছিল: ${currentQ.correct_answer.split("|")[0]}`,
      });
    }

    // Survival Game Over if 0 hearts left
    if (activeMode === "survival" && nextHearts <= 0) {
      window.setTimeout(() => {
        finalizeRun(nextCorrect, playQueue.length, nextMaxCombo, 0, elapsedSec + 1);
      }, 650);
      return;
    }

    // Advance or finish
    if (qIndex + 1 >= playQueue.length) {
      if (activeMode === "blitz") {
        // Loop shuffled questions in Blitz until 60s timer runs out!
        setPlayQueue((prev) => [...prev].sort(() => Math.random() - 0.5));
        setQIndex(0);
      } else {
        window.setTimeout(() => {
          finalizeRun(nextCorrect, playQueue.length, nextMaxCombo, nextHearts, elapsedSec + 1);
        }, 550);
      }
    } else {
      window.setTimeout(() => {
        setQIndex((i) => i + 1);
        setLastFeedback(null);
      }, 450);
    }
  };

  // =========================================================================
  // ACTIVE ARENA FULL PLAYER VIEW
  // =========================================================================
  if (activeMode) {
    return (
      <Card className="space-y-5 border-2 border-[#0F5132]/25 bg-gradient-to-br from-white via-[#F8F7F4] to-emerald-50/40">
        {/* Arena Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 pb-3">
          <button
            type="button"
            onClick={() => {
              setActiveMode(null);
              setRespondingDuel(null);
            }}
            className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-700 hover:text-[#0F5132] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" /> আর্কেড হাবে ফিরুন
          </button>

          <div className="flex flex-wrap items-center gap-2 text-xs font-extrabold">
            {activeMode === "blitz" && (
              <span
                className={`px-3 py-1 rounded-full ${
                  timerSec <= 12 ? "bg-red-600 text-white animate-pulse" : "bg-amber-100 text-amber-950"
                }`}
              >
                ⏱ {timerSec} সেকেন্ড
              </span>
            )}
            {activeMode === "survival" && (
              <span className="px-3 py-1 rounded-full bg-rose-100 text-rose-900 inline-flex items-center gap-1">
                {Array.from({ length: 3 }).map((_, idx) => (
                  <Heart
                    key={idx}
                    className={`w-4 h-4 ${
                      idx < hearts ? "fill-rose-600 text-rose-600" : "text-slate-300"
                    }`}
                  />
                ))}
              </span>
            )}
            {activeMode !== "flashcard" && (
              <>
                <span className="px-3 py-1 rounded-full bg-emerald-100 text-[#0F5132]">
                  🔥 {combo}x কম্বো
                </span>
                <span className="px-3 py-1 rounded-full bg-slate-200 text-slate-900">
                  ✓ স্কোর: {correctCount}
                </span>
              </>
            )}
          </div>
        </div>

        {/* FLASHCARD DECK MODE */}
        {activeMode === "flashcard" ? (
          flashcards.length === 0 ? (
            <p className="text-xs text-slate-600">এই অধ্যায়ে এখনো কোনো ফ্ল্যাশকার্ড নোটস নেই।</p>
          ) : finished ? (
            <div className="text-center py-6 space-y-3">
              <div className="text-4xl">🃏✨</div>
              <h3 className="text-lg font-extrabold text-slate-900">
                ফ্ল্যাশকার্ড রিভিশন সম্পন্ন! ({masteredFlashIds.length}/{flashcards.length} আয়ত্ত)
              </h3>
              {earnedSummary && (
                <p className="text-sm font-bold text-[#0F5132]">
                  অর্জিত পুরস্কার: +{earnedSummary.xp} XP
                </p>
              )}
              <div className="flex justify-center gap-2 pt-2">
                <Btn onClick={() => loadDeckAndStart("flashcard")}>
                  <RotateCcw className="w-4 h-4 mr-1.5" /> আবার অনুশীলন করুন
                </Btn>
                <Btn variant="ghost" onClick={() => setActiveMode(null)}>
                  আর্কেড হাবে ফিরুন
                </Btn>
              </div>
            </div>
          ) : (
            <div className="space-y-4 max-w-2xl mx-auto w-full">
              <div className="flex items-center justify-between text-xs font-bold text-slate-600">
                <span>
                  কার্ড {flashIdx + 1} / {flashcards.length}
                </span>
                <span>আয়ত্ত হয়েছে: {masteredFlashIds.length}টি</span>
              </div>

              <button
                type="button"
                onClick={() => setFlipped((f) => !f)}
                className="w-full min-h-52 p-6 rounded-3xl border-2 border-emerald-300 bg-white shadow-sm flex flex-col items-center justify-center text-center space-y-3 cursor-pointer transition hover:border-[#0F5132]"
              >
                <Pill tone={flipped ? "emerald" : "amber"}>
                  {flipped ? "💡 উত্তর ও ব্যাখ্যা" : flashcards[flashIdx].tag}
                </Pill>
                <p className="text-base font-extrabold text-slate-900 whitespace-pre-line leading-relaxed">
                  {flipped ? flashcards[flashIdx].back : flashcards[flashIdx].front}
                </p>
                <span className="text-[11px] font-semibold text-slate-500">
                  {flipped ? "প্রশ্ন দেখতে আবার ট্যাপ করুন ↻" : "উত্তর দেখতে কার্ডে ট্যাপ করুন ↻"}
                </span>
              </button>

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setFlipped(false);
                    if (flashIdx + 1 < flashcards.length) setFlashIdx((i) => i + 1);
                    else finalizeRun(masteredFlashIds.length, flashcards.length, 1, 3, elapsedSec + 5);
                  }}
                  className="py-3 rounded-2xl border border-amber-300 bg-amber-50 text-amber-950 font-extrabold text-xs cursor-pointer"
                >
                  🔄 পরে আবার দেখব
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const cid = flashcards[flashIdx].id;
                    const nextMastered = masteredFlashIds.includes(cid)
                      ? masteredFlashIds
                      : [...masteredFlashIds, cid];
                    setMasteredFlashIds(nextMastered);
                    setFlipped(false);
                    if (flashIdx + 1 < flashcards.length) {
                      setFlashIdx((i) => i + 1);
                    } else {
                      finalizeRun(nextMastered.length, flashcards.length, 2, 3, elapsedSec + 5);
                    }
                  }}
                  className="py-3 rounded-2xl bg-[#0F5132] text-white font-extrabold text-xs cursor-pointer"
                >
                  ✓ সম্পূর্ণ আয়ত্ত হয়েছে
                </button>
              </div>
            </div>
          )
        ) : activeMode === "duel" && duelStage === "pick" ? (
          /* 1v1 DUEL PEER PICKER */
          <div className="space-y-4 max-w-xl mx-auto w-full py-2">
            <div className="text-center space-y-1">
              <div className="text-3xl">⚔️</div>
              <h3 className="text-lg font-extrabold text-slate-900">
                ১-বনাম-১ সহপাঠী কুইজ ডুয়েল ({playQueue.length}টি প্রশ্ন)
              </h3>
              <p className="text-xs text-slate-600">
                একজন সহপাঠীকে বেছে নিয়ে দ্রুত উত্তর দিন — আপনার স্কোর ও সময় রিয়েল-টাইমে তার কাছে চ্যালেঞ্জ হিসেবে যাবে!
              </p>
            </div>

            {circlePeers.length === 0 ? (
              <p className="text-center text-xs text-slate-500">
                আপনার স্টাডি সার্কেলে এখনো অন্য কোনো সহপাঠী যুক্ত হননি।
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {circlePeers.slice(0, 8).map((peer) => {
                  const picked = selectedOpponentId === peer.id;
                  return (
                    <button
                      key={peer.id}
                      type="button"
                      onClick={() => setSelectedOpponentId(peer.id)}
                      className={`flex items-center justify-between p-3 rounded-2xl border-2 text-left text-xs transition cursor-pointer ${
                        picked
                          ? "border-[#0F5132] bg-emerald-50 font-bold text-[#0F5132]"
                          : "border-slate-200 bg-white text-slate-800 hover:border-emerald-300"
                      }`}
                    >
                      <div>
                        <p className="font-extrabold">{peer.name}</p>
                        <p className="text-[11px] text-slate-500">{peer.department}</p>
                      </div>
                      <span className="font-mono font-bold text-[11px] px-2 py-0.5 rounded-full bg-slate-100">
                        {peer.points} XP
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            <Btn
              disabled={!selectedOpponentId}
              onClick={() => setDuelStage("playing")}
              className="w-full justify-center py-3"
            >
              <Swords className="w-4 h-4 mr-1.5" /> ডুয়েল স্প্রিন্ট শুরু করুন
            </Btn>
          </div>
        ) : finished ? (
          /* VICTORY / SUMMARY SCREEN */
          <div className="text-center py-6 space-y-4 max-w-lg mx-auto">
            <div className="text-4xl">
              {activeMode === "survival" && hearts === 0 ? "💔" : "🏆✨"}
            </div>
            <h3 className="text-xl font-extrabold text-slate-900">
              {activeMode === "survival" && hearts === 0
                ? "হার্ট শেষ হয়েছে — দারুণ প্রচেষ্টা!"
                : activeMode === "boss_review"
                ? "👾 রিভিশন বস পরাজিত হয়েছে!"
                : "অভিনন্দন! গেমিফাইড রাউন্ড সম্পন্ন!"}
            </h3>

            <div className="grid grid-cols-3 gap-2.5 text-xs">
              <div className="p-3 rounded-2xl bg-white border border-slate-200">
                <p className="text-slate-500">সঠিক উত্তর</p>
                <p className="text-base font-extrabold text-slate-900">{correctCount}</p>
              </div>
              <div className="p-3 rounded-2xl bg-white border border-slate-200">
                <p className="text-slate-500">সর্বোচ্চ কম্বো</p>
                <p className="text-base font-extrabold text-amber-700">🔥 {maxCombo}x</p>
              </div>
              <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200">
                <p className="text-emerald-800">অর্জিত পয়েন্ট</p>
                <p className="text-base font-extrabold text-[#0F5132]">
                  +{earnedSummary?.xp ?? 0} XP
                </p>
              </div>
            </div>

            {earnedSummary?.badge && (
              <div className="p-3 rounded-2xl bg-amber-50 border border-amber-300 text-xs font-extrabold text-amber-950">
                🏅 নতুন ব্যাজ আনলক হয়েছে: {earnedSummary.badge}!
              </div>
            )}

            {earnedSummary?.duelOutcomeText && (
              <div className="p-3.5 rounded-2xl bg-indigo-50 border border-indigo-200 text-xs font-bold text-indigo-950">
                {earnedSummary.duelOutcomeText}
              </div>
            )}

            <div className="flex flex-wrap justify-center gap-2.5 pt-2">
              <Btn onClick={() => loadDeckAndStart(activeMode)}>
                <RotateCcw className="w-4 h-4 mr-1.5" /> আবার খেলুন
              </Btn>
              <Btn variant="ghost" onClick={() => setActiveMode(null)}>
                আর্কেড হাবে ফিরুন
              </Btn>
            </div>
          </div>
        ) : currentQ ? (
          /* ACTIVE QUESTION PLAYGROUND */
          <div className="space-y-4 max-w-2xl mx-auto w-full">
            {/* Boss HP Bar or Progress Bar */}
            {activeMode === "boss_review" && (
              <div className="space-y-1">
                <div className="flex justify-between text-xs font-extrabold text-rose-900">
                  <span>👾 মিসটেক রিভিশন বস HP</span>
                  <span>
                    {Math.max(
                      0,
                      Math.round(((playQueue.length - correctCount) / playQueue.length) * 100)
                    )}
                    % অবশিষ্ট
                  </span>
                </div>
                <div className="w-full h-3 rounded-full bg-rose-100 overflow-hidden">
                  <div
                    className="h-full bg-rose-600 transition-all duration-300"
                    style={{
                      width: `${Math.max(
                        0,
                        Math.round(((playQueue.length - correctCount) / playQueue.length) * 100)
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {respondingDuel && (
              <div className="p-2.5 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-between text-xs font-bold text-indigo-950">
                <span>⚔️ প্রতিপক্ষ: {respondingDuel.challengerName}</span>
                <span>
                  টার্গেট স্কোর: {respondingDuel.challengerScore}/{respondingDuel.totalQuestions} (
                  {respondingDuel.challengerTimeSec}s)
                </span>
              </div>
            )}

            <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between text-xs">
                <Pill tone="emerald">
                  {activeMode === "puzzle" ? "🧩 শব্দ-টাইল পাজল" : `প্রশ্ন ${qIndex + 1}/${playQueue.length}`}
                </Pill>
                {currentQ.book_page_ref && (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-amber-50 border border-amber-300 text-amber-950">
                    📖 {currentQ.book_page_ref}
                  </span>
                )}
              </div>

              <p className="text-base font-extrabold text-slate-900 leading-relaxed">
                {currentQ.prompt_en || currentQ.prompt_bn}
              </p>
              {currentQ.prompt_en && currentQ.prompt_bn && currentQ.prompt_en !== currentQ.prompt_bn && (
                <p className="text-xs font-normal text-slate-400 leading-relaxed">{currentQ.prompt_bn}</p>
              )}

              {hintBanner && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-950">
                  {hintBanner}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {buildplayableChoices(currentQ, deckQuestions).map((choice, idx) => {
                  const hidden = hiddenChoices.includes(choice);
                  if (hidden) {
                    return (
                      <button
                        key={idx}
                        type="button"
                        disabled
                        className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50 text-slate-300 line-through text-xs font-semibold"
                      >
                        {choice}
                      </button>
                    );
                  }
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleAnswerTap(choice)}
                      className="p-3.5 rounded-2xl border-2 border-slate-200 bg-[#F8F7F4] hover:border-[#0F5132] hover:bg-emerald-50/70 text-left text-xs font-extrabold text-slate-900 transition cursor-pointer"
                    >
                      {choice}
                    </button>
                  );
                })}
              </div>

              {lastFeedback && (
                <div
                  className={`p-2.5 rounded-xl text-xs font-extrabold ${
                    lastFeedback.ok
                      ? "bg-emerald-100 text-[#0F5132]"
                      : "bg-rose-100 text-rose-900"
                  }`}
                >
                  {lastFeedback.msg}
                </div>
              )}
            </div>

            {/* 3 Academic Power-up Lifelines */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
              <span className="font-bold text-slate-500">একাডেমিক পাওয়ার-আপস:</span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={usedHint}
                  onClick={() => {
                    setUsedHint(true);
                    const firstChar = currentQ.correct_answer.trim().charAt(0);
                    setHintBanner(
                      `💡 সূত্র: ${
                        currentQ.book_page_ref ? `বইয়ের পৃষ্ঠা [${currentQ.book_page_ref}] দেখুন • ` : ""
                      }উত্তরের প্রথম অক্ষর "${firstChar}"`
                    );
                  }}
                  className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border font-bold transition ${
                    usedHint
                      ? "opacity-40 cursor-not-allowed border-slate-200"
                      : "border-amber-300 bg-amber-50 text-amber-950 cursor-pointer hover:bg-amber-100"
                  }`}
                >
                  <Lightbulb className="w-3.5 h-3.5" /> পৃষ্ঠা হিন্ট
                </button>

                <button
                  type="button"
                  disabled={usedFifty}
                  onClick={() => {
                    setUsedFifty(true);
                    const choices = buildplayableChoices(currentQ, deckQuestions);
                    const wrongs = choices.filter((c) => !isArcadeAnswerCorrect(currentQ, c));
                    setHiddenChoices(wrongs.slice(0, 2));
                  }}
                  className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border font-bold transition ${
                    usedFifty
                      ? "opacity-40 cursor-not-allowed border-slate-200"
                      : "border-violet-300 bg-violet-50 text-violet-950 cursor-pointer hover:bg-violet-100"
                  }`}
                >
                  <Scissors className="w-3.5 h-3.5" /> ৫০:৫০
                </button>

                {activeMode === "blitz" && (
                  <button
                    type="button"
                    disabled={usedFreeze}
                    onClick={() => {
                      setUsedFreeze(true);
                      setTimerSec((t) => t + 15);
                      setHintBanner("❄️ টাইম ফ্রিজ সক্রিয়: ঘড়িতে +১৫ সেকেন্ড যোগ হয়েছে!");
                    }}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border font-bold transition ${
                      usedFreeze
                        ? "opacity-40 cursor-not-allowed border-slate-200"
                        : "border-sky-300 bg-sky-50 text-sky-950 cursor-pointer hover:bg-sky-100"
                    }`}
                  >
                    <Snowflake className="w-3.5 h-3.5" /> +১৫ সেকেন্ড
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : null}
      </Card>
    );
  }

  // =========================================================================
  // LAUNCHPAD GAMIFICATION ARCADE HUB
  // =========================================================================
  const MODE_CARDS: {
    key: ArcadeModeKey;
    emoji: string;
    title: string;
    sub: string;
    reward: string;
    bgCls: string;
    safeDuringExam?: boolean;
  }[] = [
    {
      key: "blitz",
      emoji: "⚡",
      title: "র‍্যাপিড ব্লিটজ রাশ",
      sub: "৬০ সেকেন্ড টাইম অ্যাটাক • 🔥 কম্বো XP বোনাস",
      reward: "+৪০ XP • Blitz Star",
      bgCls: "bg-amber-50/90 border-amber-200 hover:border-amber-400",
    },
    {
      key: "survival",
      emoji: "❤️",
      title: "৩-হার্টস সারভাইভাল",
      sub: "❤️❤️❤️ ৩টি লাইফ • নির্ভুল পাঠ চ্যালেঞ্জ",
      reward: "+৬০ XP • Flawless Scholar",
      bgCls: "bg-rose-50/90 border-rose-200 hover:border-rose-400",
    },
    {
      key: "duel",
      emoji: "⚔️",
      title: "১v১ সহপাঠী ডুয়েল",
      sub: "সার্কেল সহপাঠীকে ৫-প্রশ্নের স্পিড চ্যালেঞ্জ",
      reward: "+৩৫ XP • Duel Champion",
      bgCls: "bg-indigo-50/90 border-indigo-200 hover:border-indigo-400",
    },
    {
      key: "boss_review",
      emoji: "👾",
      title: "ভুল-সংশোধন বস রেইড",
      sub: "আগের ভুল প্রশ্নগুলোর রিভিশন বস HP ব্যাটেল",
      reward: "+৪৫ XP • Boss Slayer",
      bgCls: "bg-purple-50/90 border-purple-200 hover:border-purple-400",
    },
    {
      key: "puzzle",
      emoji: "🧩",
      title: "শব্দ-টাইল ও পেয়ার পাজল",
      sub: "ট্যাপ-টু-ফিল শূন্যস্থান টাইলস ও মিলকরণ বোর্ড",
      reward: "+৩০ XP • Puzzle Master",
      bgCls: "bg-teal-50/90 border-teal-200 hover:border-teal-400",
    },
    {
      key: "flashcard",
      emoji: "🃏",
      title: "৩ডি ফ্লিপ ফ্ল্যাশকার্ড",
      sub: "অধ্যায়ের ফ্ল্যাশ নোটস ও পরিভাষা মেমোরি ডেক",
      reward: "+২০ XP • যেকোনো সময় খোলা",
      bgCls: "bg-emerald-50/90 border-emerald-200 hover:border-emerald-400",
      safeDuringExam: true,
    },
  ];

  return (
    <Card className="space-y-4 border-emerald-200/90 bg-white">
      {/* Header + Scholar League Badge */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div>
          <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-500" /> গেমিফাইড পাঠ অনুশীলন আর্কেড (Gamification Modes)
          </h3>
          <p className="text-xs text-slate-500">
            বই পড়ার পর খেলার ছলে দ্রুত রিভিশন, সহপাঠী ডুয়েল ও সার্কেল কোয়েস্ট সম্পন্ন করে XP ও ব্যাজ অর্জন করুন।
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className={`px-3 py-1 rounded-full border text-xs font-extrabold ${league.toneCls}`}>
            {league.emoji} {league.titleBn} • {myPoints} XP
          </span>
          {myBadges.length > 0 && (
            <span className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-[#0F5132]">
              🏅 {myBadges.length} ব্যাজ
            </span>
          )}
        </div>
      </div>

      {/* Pending Incoming 1v1 Duel Banner */}
      {pendingIncomingDuels.length > 0 && isAnswerReleased && (
        <div className="p-3.5 rounded-2xl bg-indigo-50 border border-indigo-200 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs">
            <p className="font-extrabold text-indigo-950">
              ⚔️ {pendingIncomingDuels[0].challengerName} আপনাকে ১v১ কুইজ ডুয়েল চ্যালেঞ্জ পাঠিয়েছেন!
            </p>
            <p className="text-indigo-800">
              তার স্কোর: {pendingIncomingDuels[0].challengerScore}/
              {pendingIncomingDuels[0].totalQuestions} ({pendingIncomingDuels[0].challengerTimeSec}{" "}
              সেকেন্ড)
            </p>
          </div>
          <Btn
            busy={loadingDeck}
            onClick={() => loadDeckAndStart("duel", pendingIncomingDuels[0])}
          >
            <Swords className="w-4 h-4 mr-1.5" /> চ্যালেঞ্জ গ্রহণ করুন
          </Btn>
        </div>
      )}

      {/* Exam Integrity Notice when Delayed Publish is Locked */}
      {!isAnswerReleased && (
        <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 flex items-center gap-2.5 text-xs text-amber-950 font-semibold">
          <Shield className="w-4 h-4 text-amber-700 shrink-0" />
          <span>
            অধ্যায়টি বর্তমানে <b>‘উত্তর পরে পাবলিশ হবে (পরীক্ষা মোড)’</b>-এ থাকায় উত্তরপত্র প্রকাশের আগ পর্যন্ত শুধু{" "}
            <b>🃏 ৩ডি ফ্লিপ ফ্ল্যাশকার্ড</b> খোলা আছে; ফলাফল পাবলিশ হলেই বাকি ৫টি কুইজ গেম আনলক হবে!
          </span>
        </div>
      )}

      {/* 6 Gamification Mode Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {MODE_CARDS.map((m) => {
          const locked = (!isAnswerReleased || lockedForExam) && !m.safeDuringExam;
          return (
            <button
              key={m.key}
              type="button"
              disabled={loadingDeck || locked}
              onClick={() => loadDeckAndStart(m.key)}
              className={`p-4 rounded-2xl border text-left transition flex flex-col justify-between gap-2.5 ${
                locked ? "opacity-60 cursor-not-allowed bg-slate-50 border-slate-200" : `${m.bgCls} cursor-pointer`
              }`}
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-xl">{m.emoji}</span>
                  {locked ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-bold">
                      <Lock className="w-3 h-3" /> পরীক্ষা লকড
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full bg-white/90 border border-slate-200/80 text-[10px] font-extrabold text-slate-800">
                      {m.reward}
                    </span>
                  )}
                </div>
                <p className="text-sm font-extrabold text-slate-900">{m.title}</p>
                <p className="text-[11px] text-slate-600 leading-snug">{m.sub}</p>
              </div>
              <div className="text-xs font-extrabold text-[#0F5132] flex items-center gap-1">
                {locked ? "উত্তর পাবলিশের পর খুলবে" : "▶ এখনই খেলুন"}
              </div>
            </button>
          );
        })}
      </div>

      {/* Mode 6: Study Circle Co-op Quest + Chapter Top-3 Arcade Leaderboard */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-1">
        <div className="lg:col-span-7 p-4 rounded-2xl bg-[#F8F7F4] border border-slate-200 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-extrabold text-slate-900 flex items-center gap-1.5">
              <Users className="w-4 h-4 text-[#0F5132]" /> 🤝 স্টাডি সার্কেল সাপ্তাহিক কো-অপ কোয়েস্ট
            </span>
            <span className="font-mono font-extrabold text-[#0F5132]">
              {coopStats.totalXp} / {coopStats.goalXp} XP ({coopStats.pct}%)
            </span>
          </div>
          <div className="w-full h-2.5 rounded-full bg-slate-200 overflow-hidden">
            <div
              className="h-full rounded-full bg-[#0F5132] transition-all duration-300"
              style={{ width: `${coopStats.pct}%` }}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
            <span>
              {coopStats.pct >= 100
                ? "🏅 অভিনন্দন! এই সপ্তাহের স্টাডি ব্যাচ শিল্ড অর্জিত হয়েছে!"
                : "পুরো ব্যাচের সদস্যরা মিলে আর্কেড অনুশীলন করলে যৌথ ব্যাচ শিল্ড আনলক হবে।"}
            </span>
            {coopStats.topContributors.length > 0 && (
              <span className="font-semibold text-slate-800">
                শীর্ষ অবদান: {coopStats.topContributors.map((c) => `${c.name} (${c.xp})`).join(", ")}
              </span>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 p-4 rounded-2xl bg-[#F8F7F4] border border-slate-200 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-extrabold text-slate-900 flex items-center gap-1.5">
              <Trophy className="w-4 h-4 text-amber-500" /> অধ্যায় {chapter.chapterNo} টপ আর্কেড স্কলার
            </span>
            {recentChapterDuels.length > 0 && (
              <span className="text-[11px] font-bold text-indigo-800">
                ⚔️ ডুয়েল: {recentChapterDuels.length}টি
              </span>
            )}
          </div>
          {chapterTopThree.length === 0 ? (
            <p className="text-[11px] text-slate-500">
              প্রথম খেলোয়াড় হিসেবে এই অধ্যায়ের আর্কেড লিডারবোর্ডে নাম লেখান!
            </p>
          ) : (
            <div className="space-y-1.5">
              {chapterTopThree.map((r, i) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between text-xs bg-white px-2.5 py-1.5 rounded-xl border border-slate-200/80"
                >
                  <span className="font-bold text-slate-800">
                    {i === 0 ? "🥇" : i === 1 ? "🥈" : "🥉"} {r.userName}{" "}
                    <span className="text-[10px] text-slate-500">({r.maxCombo}x কম্বো)</span>
                  </span>
                  <span className="font-mono font-extrabold text-[#0F5132]">+{r.xpAwarded} XP</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
