"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Clock, Lock, Shuffle, Sparkles, Unlock } from "lucide-react";
import { friendlyError, server, shortDate } from "@/lib/server";
import { Btn, Card, Pill, inputCls } from "@/components/ui";

interface BookLite {
  id: string;
  title: string;
}

interface ChapterQuizRow {
  id: string;
  book_id: string;
  chapter_no: number;
  title: string;
  quiz_mode: string;
  answer_key_published: boolean;
  answer_publish_at: string | null;
  quiz_time_limit_minutes: number;
  shuffle_options: boolean;
  arcade_enabled: boolean;
}

export default function QuizPublishConsoleCard({
  notify,
  onChanged,
}: {
  notify: (msg: string, tone?: "ok" | "err") => void;
  onChanged?: () => void;
}) {
  const [books, setBooks] = useState<BookLite[]>([]);
  const [chapters, setChapters] = useState<ChapterQuizRow[]>([]);
  const [selectedBookId, setSelectedBookId] = useState<string>("");
  const [selectedChapterId, setSelectedChapterId] = useState<string>("");

  const [mode, setMode] = useState<"instant_per_question" | "instant_on_submit" | "delayed_publish">(
    "instant_per_question"
  );
  const [publishAtLocal, setPublishAtLocal] = useState<string>("");
  const [timerEnabled, setTimerEnabled] = useState<boolean>(false);
  const [timerMinutes, setTimerMinutes] = useState<number>(20);
  const [shuffle, setShuffle] = useState<boolean>(false);
  const [arcadeEnabled, setArcadeEnabled] = useState<boolean>(true);
  const [submittedCount, setSubmittedCount] = useState<number>(0);
  const [memberCount, setMemberCount] = useState<number>(0);
  const [busy, setBusy] = useState<boolean>(false);

  const loadMeta = useCallback(async () => {
    try {
      const sb = server();
      const [{ data: bks }, { data: chs }] = await Promise.all([
        sb.from("books").select("id,title").order("created_at", { ascending: true }),
        sb
          .from("chapters")
          .select(
            "id,book_id,chapter_no,title,quiz_mode,answer_key_published,answer_publish_at,quiz_time_limit_minutes,shuffle_options,arcade_enabled"
          )
          .order("chapter_no", { ascending: true }),
      ]);
      const bookList = (bks ?? []) as BookLite[];
      const chList = ((chs ?? []) as Partial<ChapterQuizRow>[]).map((c) => ({
        id: String(c.id ?? ""),
        book_id: String(c.book_id ?? ""),
        chapter_no: Number(c.chapter_no ?? 1),
        title: String(c.title ?? "অধ্যায়"),
        quiz_mode: String(c.quiz_mode ?? "instant_per_question"),
        answer_key_published: Boolean(c.answer_key_published),
        answer_publish_at: c.answer_publish_at ? String(c.answer_publish_at) : null,
        quiz_time_limit_minutes: Number(c.quiz_time_limit_minutes ?? 0),
        shuffle_options: Boolean(c.shuffle_options),
        arcade_enabled: c.arcade_enabled !== false,
      }));
      setBooks(bookList);
      setChapters(chList);
      setSelectedBookId((prev) => prev || bookList[0]?.id || "");
    } catch {
      // Quietly ignore if Migration 024 columns are still deploying
    }
  }, []);

  useEffect(() => {
    loadMeta();
  }, [loadMeta]);

  const bookChapters = chapters.filter((c) => c.book_id === selectedBookId);

  useEffect(() => {
    if (bookChapters.length > 0 && !bookChapters.some((c) => c.id === selectedChapterId)) {
      setSelectedChapterId(bookChapters[0].id);
    }
  }, [bookChapters, selectedChapterId]);

  const activeCh = chapters.find((c) => c.id === selectedChapterId) ?? null;

  useEffect(() => {
    if (!activeCh) return;
    const m =
      activeCh.quiz_mode === "delayed_publish"
        ? "delayed_publish"
        : activeCh.quiz_mode === "instant_on_submit"
        ? "instant_on_submit"
        : "instant_per_question";
    setMode(m);
    setTimerEnabled(activeCh.quiz_time_limit_minutes > 0);
    setTimerMinutes(activeCh.quiz_time_limit_minutes > 0 ? activeCh.quiz_time_limit_minutes : 20);
    setShuffle(activeCh.shuffle_options);
    setArcadeEnabled(activeCh.arcade_enabled !== false);
    if (activeCh.answer_publish_at) {
      const dt = new Date(activeCh.answer_publish_at);
      if (!Number.isNaN(dt.getTime())) {
        const tzOffset = dt.getTimezoneOffset() * 60000;
        setPublishAtLocal(new Date(dt.getTime() - tzOffset).toISOString().slice(0, 16));
      } else {
        setPublishAtLocal("");
      }
    } else {
      setPublishAtLocal("");
    }

    // Load live cohort submission stats for this chapter
    const sb = server();
    Promise.all([
      sb
        .from("chapter_progress")
        .select("id", { count: "exact", head: true })
        .eq("chapter_id", activeCh.id)
        .in("status", ["Exercises Submitted", "Learning Verified"]),
      sb
        .from("study_circles")
        .select("id")
        .eq("book_id", activeCh.book_id),
    ]).then(async ([subRes, cirRes]) => {
      setSubmittedCount(subRes.count ?? 0);
      const cIds = (cirRes.data ?? []).map((x) => x.id);
      if (cIds.length > 0) {
        const memRes = await sb
          .from("study_circle_members")
          .select("user_id", { count: "exact", head: true })
          .in("circle_id", cIds)
          .eq("invite_status", "joined");
        setMemberCount(memRes.count ?? 0);
      } else {
        setMemberCount(0);
      }
    });
  }, [activeCh]);

  const saveSettings = async (publishNowOverride?: boolean) => {
    if (!activeCh) return;
    setBusy(true);
    try {
      const publishFlag =
        typeof publishNowOverride === "boolean"
          ? publishNowOverride
          : mode === "delayed_publish"
          ? activeCh.answer_key_published
          : false;
      const isoPublish =
        mode === "delayed_publish" && publishAtLocal
          ? new Date(publishAtLocal).toISOString()
          : null;

      const { error } = await server().rpc("set_chapter_quiz_settings_rpc", {
        p_chapter_id: activeCh.id,
        p_quiz_mode: mode,
        p_answer_key_published: publishFlag,
        p_answer_publish_at: isoPublish,
        p_time_limit_minutes: timerEnabled ? Math.max(1, timerMinutes) : 0,
        p_shuffle_options: shuffle,
        p_arcade_enabled: arcadeEnabled,
      });
      if (error) throw error;

      notify(
        publishNowOverride === true
          ? "🔓 অভিনন্দন! সবার জন্য উত্তরপত্র ও ফলাফল লাইভ পাবলিশ করা হয়েছে!"
          : publishNowOverride === false && mode === "delayed_publish"
          ? "🔒 উত্তরপত্র লক মোডে সংরক্ষিত হয়েছে!"
          : "✓ কুইজ মোড ও সেটিংস সার্ভারে সংরক্ষিত হয়েছে!",
        "ok"
      );
      await loadMeta();
      onChanged?.();
    } catch (e) {
      notify(friendlyError(e), "err");
    } finally {
      setBusy(false);
    }
  };

  if (books.length === 0) return null;

  const isCurrentlyReleased =
    activeCh &&
    (activeCh.quiz_mode !== "delayed_publish" ||
      activeCh.answer_key_published ||
      (Boolean(activeCh.answer_publish_at) &&
        new Date(activeCh.answer_publish_at!).getTime() <= Date.now()));

  const pct =
    memberCount > 0 ? Math.min(100, Math.round((submittedCount / memberCount) * 100)) : 0;

  return (
    <Card className="space-y-4 border-emerald-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div>
          <h3 className="text-sm font-extrabold text-[#0F5132] flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-amber-500" /> কুইজ মোড ও উত্তরপত্র পাবলিশ কনসোল (Exercise Studio 2.0)
          </h3>
          <p className="text-xs text-slate-500">
            সাথে সাথে উত্তর দেখা যাবে নাকি নির্ধারিত সময়ে পাবলিশ হবে — এখান থেকে ১ ক্লিকে নিয়ন্ত্রণ করুন।
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedBookId}
            onChange={(e) => setSelectedBookId(e.target.value)}
            className={`${inputCls} w-auto text-xs font-semibold`}
          >
            {books.map((b) => (
              <option key={b.id} value={b.id}>
                📚 {b.title}
              </option>
            ))}
          </select>
          <select
            value={selectedChapterId}
            onChange={(e) => setSelectedChapterId(e.target.value)}
            className={`${inputCls} w-auto text-xs font-semibold`}
          >
            {bookChapters.map((c) => (
              <option key={c.id} value={c.id}>
                অধ্যায় {c.chapter_no}: {c.title}
              </option>
            ))}
          </select>
        </div>
      </div>

      {activeCh && (
        <>
          {/* 3 Radio Cards for Quiz Mode */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            {[
              {
                key: "instant_per_question" as const,
                emoji: "⚡",
                title: "সাথে সাথে প্রতি প্রশ্নের উত্তর",
                sub: "Instant Practice Mode",
                desc: "প্রতিটি প্রশ্নের উত্তর দিয়ে ‘যাচাই’ চাপলেই সাথে সাথে সঠিক উত্তর ও ব্যাখ্যা দেখাবে।",
              },
              {
                key: "instant_on_submit" as const,
                emoji: "📊",
                title: "সাবমিটের সাথে সাথে ফলাফল",
                sub: "Instant Exam Mode",
                desc: "সব প্রশ্নের উত্তর জমা দেওয়ার সাথে সাথে পূর্ণাঙ্গ স্কোরকার্ড ও উত্তরপত্র খুলবে।",
              },
              {
                key: "delayed_publish" as const,
                emoji: "🔒",
                title: "উত্তর পরে পাবলিশ হবে",
                sub: "Scheduled / Manual Publish",
                desc: "জমা দিলে শুধু রসিদ দেখাবে; নির্ধারিত সময়ে বা নিচের বাটনে চাপলে সবার জন্য উন্মুক্ত হবে।",
              },
            ].map((card) => {
              const selected = mode === card.key;
              return (
                <button
                  key={card.key}
                  type="button"
                  onClick={() => setMode(card.key)}
                  className={`p-3.5 rounded-2xl border text-left space-y-1 transition cursor-pointer ${
                    selected
                      ? "border-2 border-[#0F5132] bg-emerald-50/70 shadow-xs"
                      : "border-slate-200 bg-slate-50/60 hover:bg-slate-100/70"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-lg">{card.emoji}</span>
                    <span
                      className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                        selected ? "border-[#0F5132] bg-[#0F5132]" : "border-slate-400 bg-white"
                      }`}
                    >
                      {selected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                    </span>
                  </div>
                  <p className="font-extrabold text-slate-900">{card.title}</p>
                  <p className="text-[11px] font-semibold text-[#0F5132]">{card.sub}</p>
                  <p className="text-[11px] text-slate-600 leading-relaxed">{card.desc}</p>
                </button>
              );
            })}
          </div>

          {/* Delayed Schedule + Timer + Shuffle + Arcade Controls */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs items-center">
            <div className="space-y-1">
              <label className="font-bold text-slate-700 block">
                ⏳ প্রকাশের নির্ধারিত সময় (ঐচ্ছিক):
              </label>
              <input
                type="datetime-local"
                disabled={mode !== "delayed_publish"}
                value={publishAtLocal}
                onChange={(e) => setPublishAtLocal(e.target.value)}
                className={`${inputCls} bg-white text-xs`}
              />
            </div>

            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-2 font-bold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={timerEnabled}
                  onChange={(e) => setTimerEnabled(e.target.checked)}
                />
                <Clock className="w-3.5 h-3.5 text-[#0F5132]" /> টাইমার চালু
              </label>
              {timerEnabled && (
                <input
                  type="number"
                  min={1}
                  max={180}
                  value={timerMinutes}
                  onChange={(e) => setTimerMinutes(Math.max(1, Number(e.target.value) || 20))}
                  className={`${inputCls} w-20 bg-white py-1 text-center font-bold`}
                />
              )}
              {timerEnabled && <span className="text-slate-500">মিনিট</span>}
            </div>

            <label className="inline-flex items-center gap-2 font-bold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={shuffle}
                onChange={(e) => setShuffle(e.target.checked)}
              />
              <Shuffle className="w-3.5 h-3.5 text-[#0F5132]" /> MCQ অপশন শাফলিং
            </label>

            <label className="inline-flex items-center gap-2 font-bold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={arcadeEnabled}
                onChange={(e) => setArcadeEnabled(e.target.checked)}
              />
              🎮 গেমিফাইড আর্কেড সক্রিয়
            </label>
          </div>

          {/* Cohort Progress + Live Publish Actions */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-slate-700">
                কোহর্ট জমাদান: {submittedCount} / {Math.max(memberCount, submittedCount)} জন গবেষক জমা দিয়েছেন ({pct}%)
              </span>
              <Pill tone={isCurrentlyReleased ? "emerald" : "amber"}>
                {isCurrentlyReleased
                  ? "🟢 উত্তরপত্র বর্তমানে উন্মুক্ত"
                  : activeCh.answer_publish_at
                  ? `🔒 লকড (${shortDate(activeCh.answer_publish_at)} পর্যন্ত)`
                  : "🔒 উত্তরপত্র বর্তমানে লকড"}
              </Pill>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
              <div
                className="h-full bg-[#0F5132] transition-all"
                style={{ width: `${Math.max(pct, submittedCount > 0 ? 8 : 0)}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              {mode === "delayed_publish" && activeCh.answer_key_published && (
                <Btn variant="ghost" busy={busy} onClick={() => saveSettings(false)}>
                  <Lock className="w-3.5 h-3.5 mr-1" /> পুনরায় উত্তরপত্র লক করুন
                </Btn>
              )}
              <Btn variant="ghost" busy={busy} onClick={() => saveSettings()}>
                💾 কুইজ মোড সংরক্ষণ করুন
              </Btn>
              {mode === "delayed_publish" && !activeCh.answer_key_published && (
                <Btn busy={busy} onClick={() => saveSettings(true)} className="px-5 py-2.5 text-xs">
                  <Unlock className="w-3.5 h-3.5 mr-1.5" /> এখনই সবার জন্য উত্তরপত্র ও ফলাফল পাবলিশ করুন (Publish Live)
                </Btn>
              )}
            </div>
          </div>
        </>
      )}
    </Card>
  );
}
