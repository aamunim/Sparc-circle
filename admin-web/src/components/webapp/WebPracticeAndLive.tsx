"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  KeyRound,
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
  const [checkedSections, setCheckedSections] = useState<string[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [ratings, setRatings] = useState<number[]>([4, 4, 4]);
  const [busyStage, setBusyStage] = useState(false);
  const [submittingQuiz, setSubmittingQuiz] = useState(false);
  const [savingRatings, setSavingRatings] = useState(false);
  const [embedLiveOpen, setEmbedLiveOpen] = useState(false);
  const [slideUrlInput, setSlideUrlInput] = useState("");
  const [savingSlide, setSavingSlide] = useState(false);

  const activeCircle = useMemo(
    () =>
      circles.find((c) => c.id === activeCircleId) ??
      circles.find((c) => c.memberIds.includes(myUid)) ??
      circles[0] ??
      null,
    [circles, activeCircleId, myUid]
  );

  const activeBook = useMemo(() => {
    if (activeCircle) {
      return books.find((b) => b.id === activeCircle.bookId) ?? books[0] ?? null;
    }
    return books[0] ?? null;
  }, [books, activeCircle]);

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
    if (currentProgress?.selfRatings && currentProgress.selfRatings.length > 0) {
      setRatings(currentProgress.selfRatings);
    } else if (activeChapter && activeChapter.learningOutcomes.length > 0) {
      setRatings(activeChapter.learningOutcomes.map(() => 4));
    } else {
      setRatings([4, 4, 4]);
    }
  }, [currentProgress, activeChapter]);

  const declareStage = async (stageLabel: "Reading in Progress" | "Reading Completed") => {
    if (!activeCircle || !activeChapter) {
      notify("প্রথমে একটি স্টাডি সার্কেলে যুক্ত হোন।", "err");
      return;
    }
    setBusyStage(true);
    try {
      const payload: Record<string, unknown> = {
        circle_id: activeCircle.id,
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
          ? "🎉 অভিনন্দন! পড়া সম্পন্ন ঘোষিত হয়েছে — এখন কুইজ ও অনুশীলনী জমা দিতে পারবেন।"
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
    if (!activeCircle || !activeChapter) return;
    setSubmittingQuiz(true);
    try {
      const sb = server();
      let progressId = currentProgress?.id ?? "";
      if (!progressId) {
        const { data: upserted, error: ue } = await sb
          .from("chapter_progress")
          .upsert(
            {
              circle_id: activeCircle.id,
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
      notify(`✅ অনুশীলনী সফলভাবে জমা হয়েছে! তাৎক্ষণিক অটো-স্কোর: ${score}`, "ok");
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
      notify("⭐ আপনার আত্মমূল্যায়ন (Confidence Calibration) সংরক্ষিত হয়েছে!", "ok");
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

  // Build embedded Jitsi URL if meeting is Jitsi-compatible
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

  return (
    <div className="space-y-5">
      {/* Top Bar: Sub-tab Switch + Circle & Chapter Picker */}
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
          {circles.length > 0 && (
            <select
              value={activeCircle?.id ?? ""}
              onChange={(e) => onSelectCircleId(e.target.value)}
              className={`${inputCls} w-auto text-xs font-semibold`}
            >
              {circles.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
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
                  অধ্যায় {ch.chapterNo}: {ch.title}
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
            {/* LEFT: Section Checklist + Self-Ratings + Score Summary */}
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
              {currentProgress && (
                <Card className="space-y-2 bg-emerald-50/50 border-emerald-200">
                  <h3 className="text-sm font-bold text-emerald-950">📊 মূল্যায়ন ফলাফল</h3>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="p-2.5 rounded-lg bg-white border border-emerald-200">
                      <p className="text-slate-500">অটো-স্কোর (A–E)</p>
                      <p className="text-lg font-bold text-[#0F5132]">{currentProgress.autoScore}</p>
                    </div>
                    <div className="p-2.5 rounded-lg bg-white border border-emerald-200">
                      <p className="text-slate-500">মেন্টর স্কোর (F–J)</p>
                      <p className="text-lg font-bold text-[#0F5132]">
                        {currentProgress.supervisorScore != null ? currentProgress.supervisorScore : "অপেক্ষমাণ"}
                      </p>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-600">
                    পূর্ণমান: {activeChapter.totalMarks} • পাস নম্বর: {activeChapter.passMarks}
                  </p>
                </Card>
              )}

              {/* Confidence Calibration */}
              <Card className="space-y-3">
                <h3 className="text-sm font-bold text-slate-900">⭐ আত্মবিশ্বাস যাচাই (Self-Calibration)</h3>
                <p className="text-xs text-slate-600">
                  এই অধ্যায়ের শিখনফলগুলো আপনি কতটুকু আয়ত্ত করতে পেরেছেন (১–৫ তারকা)?
                </p>
                {(activeChapter.learningOutcomes.length > 0
                  ? activeChapter.learningOutcomes
                  : ["মূল তাত্ত্বিক ধারণা", "প্রমাণ ও উদাহরণ বিশ্লেষণ", "নিজের ভাষায় সমালোচনা"]
                ).map((outcome, idx) => {
                  const val = ratings[idx] ?? 4;
                  return (
                    <div key={idx} className="space-y-1 text-xs">
                      <p className="text-slate-700 font-medium">{outcome}</p>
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

            {/* RIGHT: Chapter Exercise Questions + Locked Answer Key */}
            <div className="lg:col-span-8 space-y-4">
              <Card className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      📝 অধ্যায় {activeChapter.chapterNo} অনুশীলনী ({activeChapter.questions.length}টি প্রশ্ন)
                    </h2>
                    <p className="text-xs text-slate-500">
                      অংশ A–E স্বয়ংক্রিয়ভাবে মূল্যায়িত হয় এবং অংশ F–J মেন্টর পর্যালোচনা করেন।
                    </p>
                  </div>
                  {isSubmitted && !currentProgress?.reattemptUsed && (
                    <Btn
                      variant="amber"
                      busy={submittingQuiz}
                      onClick={() => submitExercises(true)}
                    >
                      <RefreshCw className="w-3.5 h-3.5 mr-1" /> ১ বার পুনঃচেষ্টা (Reattempt)
                    </Btn>
                  )}
                </div>

                {activeChapter.questions.length === 0 ? (
                  <Empty>
                    এই অধ্যায়ে এখনো কোনো কুইজ প্রশ্ন যোগ করা হয়নি। আপনি সরাসরি পরের ট্যাব থেকে গবেষণা খসড়া জমা দিতে পারেন।
                  </Empty>
                ) : (
                  <div className="space-y-4">
                    {activeChapter.questions.map((q, idx) => {
                      const val = answers[q.id] ?? "";
                      return (
                        <div key={q.id} className="p-4 rounded-xl bg-slate-50 border border-slate-200/90 space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <Pill tone={q.isAutoScored ? "emerald" : "blue"}>
                              অংশ {q.sectionCode} • {q.isAutoScored ? "অটো-কুইজ" : "বিশ্লেষণী প্রশ্ন"}
                            </Pill>
                            <span className="text-[11px] font-semibold text-slate-500">মান: {q.maxMarks}</span>
                          </div>

                          <p className="text-sm font-semibold text-slate-900 leading-relaxed">
                            {idx + 1}. {q.promptBn}
                          </p>

                          {q.options.length > 0 ? (
                            <div className="space-y-1.5">
                              {q.options.map((opt, oIdx) => {
                                const selected = val === opt;
                                return (
                                  <label
                                    key={oIdx}
                                    className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border text-xs cursor-pointer transition ${
                                      selected
                                        ? "bg-emerald-50 border-[#0F5132] font-bold text-[#0F5132]"
                                        : "bg-white border-slate-200 hover:bg-slate-100 text-slate-800"
                                    }`}
                                  >
                                    <input
                                      type="radio"
                                      name={`q-${q.id}`}
                                      checked={selected}
                                      onChange={() => setAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                                    />
                                    <span>{opt}</span>
                                  </label>
                                );
                              })}
                            </div>
                          ) : (
                            <textarea
                              rows={q.isAutoScored ? 2 : 4}
                              value={val}
                              onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                              placeholder={
                                q.isAutoScored
                                  ? "সংক্ষিপ্ত সঠিক উত্তর লিখুন…"
                                  : "পাঠ্যবইয়ের আলোকে আপনার নিজস্ব বিশ্লেষণ লিখুন…"
                              }
                              className={inputCls}
                            />
                          )}

                          {/* Answer Key Unlock Box */}
                          {isSubmitted && (q.correctAnswer || q.explanationBn || q.modelPoints.length > 0) && (
                            <div className="mt-2 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs space-y-1">
                              <p className="font-bold text-emerald-950 flex items-center gap-1">
                                <KeyRound className="w-3.5 h-3.5" /> আনলককৃত আদর্শ উত্তর ও ব্যাখ্যা:
                              </p>
                              {q.correctAnswer && (
                                <p className="text-emerald-900">
                                  <strong>সঠিক উত্তর:</strong> {q.correctAnswer}
                                </p>
                              )}
                              {q.explanationBn && <p className="text-slate-700">{q.explanationBn}</p>}
                              {q.modelPoints.length > 0 && (
                                <ul className="list-disc pl-4 text-slate-700">
                                  {q.modelPoints.map((mp, mIdx) => (
                                    <li key={mIdx}>{mp}</li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}

                    <div className="flex justify-end pt-2">
                      <Btn
                        busy={submittingQuiz}
                        onClick={() => submitExercises(false)}
                        className="px-6 py-2.5 text-sm"
                      >
                        ✅ অনুশীলনী জমা দিন ও উত্তরপত্র আনলক করুন
                      </Btn>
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
