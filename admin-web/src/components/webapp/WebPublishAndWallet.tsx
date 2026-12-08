"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Award,
  Bot,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  FileCheck2,
  Send,
  Sparkles,
  Ticket,
  Trophy,
} from "lucide-react";
import { friendlyError, server, shortDate } from "@/lib/server";
import type {
  AiCoachResponse,
  WebBook,
  WebBookOrder,
  WebChapter,
  WebCircle,
  WebCustomization,
  WebProfile,
  WebProgress,
  WebWalletTx,
} from "@/lib/webappData";
import { Btn, Card, Empty, Pill, inputCls } from "@/components/ui";

interface Props {
  myProfile: WebProfile;
  profiles: WebProfile[];
  customization: WebCustomization;
  books: WebBook[];
  circles: WebCircle[];
  activeCircleId: string;
  onSelectCircleId: (id: string) => void;
  selectedChapterNo: number;
  onSelectChapterNo: (no: number) => void;
  myProgress: WebProgress[];
  walletTxs: WebWalletTx[];
  bookOrders: WebBookOrder[];
  notify: (msg: string, tone?: "ok" | "err") => void;
  onRefresh: () => void;
  /** v5.0: Me hub opens a specific section directly. */
  initialSubTab?: "writing" | "wallet" | "leaderboard";
  /** v5.0: hide the internal section switcher (Me hub provides navigation). */
  hideSubNav?: boolean;
}

export default function WebPublishAndWallet({
  myProfile,
  profiles,
  customization,
  books,
  circles,
  activeCircleId,
  onSelectCircleId,
  selectedChapterNo,
  onSelectChapterNo,
  myProgress,
  walletTxs,
  bookOrders,
  notify,
  onRefresh,
  initialSubTab = "writing",
  hideSubNav = false,
}: Props) {
  const [subTab, setSubTab] = useState<"writing" | "wallet" | "leaderboard">(initialSubTab);
  useEffect(() => setSubTab(initialSubTab), [initialSubTab]);

  // Writing studio state
  const [draft, setDraft] = useState("");
  const [submissionUrl, setSubmissionUrl] = useState("");
  const [writeLang, setWriteLang] = useState<"bn" | "en">("bn");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiFeedback, setAiFeedback] = useState<AiCoachResponse | null>(null);
  const [submittingWriting, setSubmittingWriting] = useState(false);
  const [autoSaveTime, setAutoSaveTime] = useState("");

  // Wallet & Coupon state
  const [channel, setChannel] = useState<"bKash" | "Nagad" | "Rocket">("bKash");
  const [amountBdt, setAmountBdt] = useState<number>(Math.max(customization.minTopupBdt, 200));
  const [senderPhone, setSenderPhone] = useState("");
  const [trxId, setTrxId] = useState("");
  const [toppingUp, setToppingUp] = useState(false);

  const [couponCode, setCouponCode] = useState("");
  const [redeeming, setRedeeming] = useState(false);

  // Certificate state
  const [certCode, setCertCode] = useState<string>("");
  const [issuingCert, setIssuingCert] = useState(false);

  const activeCircle = useMemo(
    () =>
      circles.find((c) => c.id === activeCircleId) ??
      circles.find((c) => c.memberIds.includes(myProfile.id)) ??
      circles[0] ??
      null,
    [circles, activeCircleId, myProfile.id]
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

  const draftStorageKey = `sparc.web.draft.${activeBook?.id ?? "default"}.ch${activeChapter?.chapterNo ?? 1}`;

  useEffect(() => {
    if (typeof window === "undefined") return;
    const localSaved = window.localStorage.getItem(draftStorageKey);
    if (localSaved && localSaved.trim().length > 0) {
      setDraft(localSaved);
    } else if (currentProgress?.writingContent) {
      setDraft(currentProgress.writingContent);
    } else {
      setDraft("");
    }
    setSubmissionUrl(currentProgress?.submissionUrl ?? "");
    setAiFeedback(null);
  }, [draftStorageKey, currentProgress?.writingContent, currentProgress?.submissionUrl]);

  const updateDraft = (next: string) => {
    setDraft(next);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(draftStorageKey, next);
      setAutoSaveTime(new Date().toLocaleTimeString("bn-BD", { hour: "2-digit", minute: "2-digit" }));
    }
  };

  const wordCount = useMemo(() => draft.trim().split(/\s+/).filter(Boolean).length, [draft]);
  const minW = activeChapter?.minWords ?? 500;
  const maxW = activeChapter?.maxWords ?? 700;

  const askAiCoach = async () => {
    if (wordCount < 20) {
      notify("AI রাইটিং কোচের পরামর্শ পেতে অন্তত ২০টি শব্দ লিখুন।", "err");
      return;
    }
    setAiBusy(true);
    try {
      const { data, error } = await server().functions.invoke("ai-writing-assistant", {
        body: {
          chapter_no: activeChapter?.chapterNo ?? 1,
          prompt: activeChapter?.writingTaskPrompt ?? "",
          content: draft,
          language: writeLang,
          min_words: minW,
          max_words: maxW,
        },
      });
      if (error) throw error;
      const obj = (data ?? {}) as Record<string, unknown>;
      if (obj.error) throw new Error(String(obj.error));
      setAiFeedback({
        wordCount: Number(obj.word_count ?? wordCount),
        academicToneScore: Number(obj.academic_tone_score ?? 82),
        toneFeedback: String(obj.tone_feedback ?? ""),
        grammarSuggestions: Array.isArray(obj.grammar_feedback)
          ? obj.grammar_feedback.map(String)
          : [],
        structureSuggestions: Array.isArray(obj.structure_feedback)
          ? obj.structure_feedback.map(String)
          : [],
      });
      notify("🤖 AI রাইটিং কোচ আপনার খসড়া বিশ্লেষণ করেছে!", "ok");
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setAiBusy(false);
    }
  };

  const submitFinalWriting = async () => {
    if (!activeCircle || !activeChapter) {
      notify("প্রথমে একটি স্টাডি সার্কেলে যুক্ত হোন।", "err");
      return;
    }
    const hasLink = /^https?:\/\/.+/i.test(submissionUrl.trim());
    if (wordCount < 15 && !hasLink) {
      notify("জমা দেওয়ার আগে অনুগ্রহ করে গবেষণা অনুচ্ছেদ লিখুন অথবা বৈধ Google Drive লিংক দিন।", "err");
      return;
    }
    setSubmittingWriting(true);
    try {
      const { error } = await server().rpc("submit_writing_task_rpc", {
        p_circle_id: activeCircle.id,
        p_chapter_no: activeChapter.chapterNo,
        p_content: draft.trim(),
        p_language: writeLang,
        p_submission_url: submissionUrl.trim(),
      });
      if (error) throw error;
      notify("🎉 আপনার গবেষণা / প্র্যাকটিক্যাল কাজ সফলভাবে মেন্টরের কাছে জমা হয়েছে!", "ok");
      onRefresh();
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setSubmittingWriting(false);
    }
  };

  const downloadCompiledPaper = () => {
    if (!activeBook) return;
    const submittedChapters = myProgress
      .filter((p) => (!activeCircle || p.circleId === activeCircle.id) && p.writingContent.trim())
      .sort((a, b) => a.chapterNo - b.chapterNo);

    const sectionsMd =
      submittedChapters.length > 0
        ? submittedChapters
            .map((p) => `## অধ্যায় ${p.chapterNo}\n\n${p.writingContent.trim()}\n`)
            .join("\n---\n\n")
        : `## অধ্যায় ${activeChapter?.chapterNo ?? 1}: ${activeChapter?.title ?? ""}\n\n${draft.trim()}\n`;

    const fullMd = `# ${activeBook.title} — সমন্বিত গবেষণা প্রবন্ধ\n\n**গবেষক:** ${myProfile.name} (${myProfile.department})\n**তারিখ:** ${new Date().toLocaleDateString("bn-BD")}\n\n---\n\n${sectionsMd}`;
    const blob = new Blob([fullMd], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `SPARC_Research_Paper_${myProfile.name.replace(/\s+/g, "_")}.md`;
    a.click();
    URL.revokeObjectURL(url);
    notify("📥 আপনার পূর্ণাঙ্গ গবেষণাপত্র (.md) ডাউনলোড হয়েছে!", "ok");
  };

  const submitTopup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trxId.trim()) {
      notify("সঠিক TrxID দিন।", "err");
      return;
    }
    setToppingUp(true);
    try {
      const { error } = await server().rpc("topup_wallet_rpc", {
        p_method: "manual_trx",
        p_amount_bdt: amountBdt,
        p_manual_trx_id: trxId.trim(),
        p_payment_phone: senderPhone.trim(),
        p_channel: channel,
      });
      if (error) throw error;
      setTrxId("");
      notify("✓ টপ-আপ অনুরোধ জমা হয়েছে! অ্যাডমিন ভেরিফাই করলেই ব্যালেন্স যুক্ত হবে।", "ok");
      onRefresh();
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setToppingUp(false);
    }
  };

  const submitCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!couponCode.trim()) return;
    setRedeeming(true);
    try {
      const { data, error } = await server().rpc("redeem_scholarship_coupon_rpc", {
        p_code: couponCode.trim().toUpperCase(),
      });
      if (error) throw error;
      const bonus = (data as { credited_bdt?: number } | null)?.credited_bdt ?? 0;
      setCouponCode("");
      notify(`🎉 অভিনন্দন! স্কলারশিপ ভাউচার থেকে ৳${bonus} আপনার ওয়ালেটে যুক্ত হয়েছে!`, "ok");
      onRefresh();
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setRedeeming(false);
    }
  };

  const issueCertificate = async () => {
    setIssuingCert(true);
    try {
      const { data, error } = await server().rpc("issue_or_get_certificate_rpc", {
        ...(activeCircle ? { p_circle_id: activeCircle.id } : {}),
        ...(activeBook ? { p_book_id: activeBook.id } : {}),
        p_title: activeBook
          ? `${activeBook.title} — SPARC Scholarly Completion`
          : "SPARC Study Circle Scholarly Completion Certificate",
      });
      if (error) throw error;
      const code = String((data as { certificate_code?: string } | null)?.certificate_code ?? "");
      setCertCode(code);
      notify(`🎓 আপনার ভেরিফায়েবল সার্টিফিকেট প্রস্তুত! কোড: ${code}`, "ok");
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setIssuingCert(false);
    }
  };

  const topResearchers = useMemo(
    () => [...profiles].sort((a, b) => b.points - a.points).slice(0, 20),
    [profiles]
  );

  return (
    <div className="space-y-5">
      {/* Sub-navigation */}
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap rounded-xl bg-slate-100 p-1 text-xs font-semibold gap-1">
          <button
            type="button"
            onClick={() => setSubTab("writing")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg cursor-pointer ${
              subTab === "writing" ? "bg-white text-[#0F5132] shadow-sm font-bold" : "text-slate-600"
            }`}
          >
            <Sparkles className="w-4 h-4" /> গবেষণা রাইটিং স্টুডিও ও AI কোচ
          </button>
          <button
            type="button"
            onClick={() => setSubTab("wallet")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg cursor-pointer ${
              subTab === "wallet" ? "bg-white text-[#0F5132] shadow-sm font-bold" : "text-slate-600"
            }`}
          >
            <CreditCard className="w-4 h-4" /> ক্রেডিট ওয়ালেট ও স্কলারশিপ কুপন (৳{myProfile.walletBalance})
          </button>
          <button
            type="button"
            onClick={() => setSubTab("leaderboard")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg cursor-pointer ${
              subTab === "leaderboard" ? "bg-white text-[#0F5132] shadow-sm font-bold" : "text-slate-600"
            }`}
          >
            <Trophy className="w-4 h-4" /> লিডারবোর্ড ও সার্টিফিকেট
          </button>
        </div>

        {subTab === "writing" && (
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
        )}
      </Card>

      {/* =====================================================================
          SUB-TAB 1: RESEARCH WRITING STUDIO & AI COACH
         ===================================================================== */}
      {subTab === "writing" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-8 space-y-4">
            <Card className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold text-slate-900">
                      ✍️ অধ্যায়ভিত্তিক একাডেমিক গবেষণা খসড়া (অধ্যায় {activeChapter?.chapterNo ?? 1})
                    </h2>
                    {currentProgress?.writingApproved ? (
                      <Pill tone="emerald">✓ মেন্টর অনুমোদিত</Pill>
                    ) : currentProgress?.writingSubmitted ? (
                      <Pill tone="amber">⏳ মেন্টর রিভিউতে আছে</Pill>
                    ) : null}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    ল্যাপটপ কিবোর্ডে স্বাচ্ছন্দ্যে লিখুন — রিডারের স্প্লিট-স্ক্রিন নোটের সাথে এটি স্বয়ংক্রিয়ভাবে সিঙ্ক থাকে।
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <select
                    value={writeLang}
                    onChange={(e) => setWriteLang(e.target.value as "bn" | "en")}
                    className={`${inputCls} w-auto py-1 text-xs`}
                  >
                    <option value="bn">বাংলা প্রবন্ধ</option>
                    <option value="en">English Academic Essay</option>
                  </select>
                  <Btn variant="ghost" onClick={downloadCompiledPaper}>
                    <Download className="w-3.5 h-3.5 mr-1" /> পূর্ণ পেপার (.md)
                  </Btn>
                </div>
              </div>

              {activeChapter?.writingTaskPrompt && (
                <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs text-emerald-950 leading-relaxed space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong>গবেষণা / প্র্যাকটিক্যাল প্রম্পট:</strong>
                    {activeChapter.practicalTask?.submission_type && (
                      <Pill tone="amber">
                        জমা মাধ্যম: {activeChapter.practicalTask.submission_type}
                        {activeChapter.practicalTask.max_marks
                          ? ` • ${activeChapter.practicalTask.max_marks} নম্বর`
                          : ""}
                      </Pill>
                    )}
                  </div>
                  <p className="whitespace-pre-line">{activeChapter.writingTaskPrompt}</p>
                  {activeChapter.practicalTask?.grading_rubric && (
                    <p className="pt-1 border-t border-emerald-200/80 text-[11px] text-emerald-900">
                      <strong>মূল্যায়ন রুব্রিক (Rubric):</strong> {activeChapter.practicalTask.grading_rubric}
                    </p>
                  )}
                </div>
              )}

              <textarea
                rows={13}
                value={draft}
                onChange={(e) => updateDraft(e.target.value)}
                placeholder="ভূমিকা, মূল তাত্ত্বিক যুক্তি, বাস্তব উদাহরণ ও উপসংহারসহ আপনার একাডেমিক খসড়া বা কাজের সারসংক্ষেপ এখানে লিখুন…"
                className={`${inputCls} text-sm sm:text-base leading-relaxed font-sans`}
              />

              {/* Multi-Subject Google Drive / Practical Link Box */}
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                <label className="text-xs font-bold text-slate-800 block">
                  🔗 Google Drive / PDF / ভিডিও / অডিও লিংক (গণিত খাতা, ল্যাব ডেমো, স্পোকেন বা বড় PDF ফাইলের জন্য)
                </label>
                <input
                  type="url"
                  value={submissionUrl}
                  onChange={(e) => setSubmissionUrl(e.target.value)}
                  placeholder="https://drive.google.com/file/d/... (যে কেউ দেখতে পারে এমন ভিউ লিংক দিন)"
                  className={inputCls}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                <div className="flex items-center gap-3 text-xs">
                  <span
                    className={`font-bold px-2.5 py-1 rounded-lg ${
                      wordCount >= minW && wordCount <= maxW + 150
                        ? "bg-emerald-100 text-emerald-900"
                        : "bg-amber-100 text-amber-900"
                    }`}
                  >
                    শব্দসংখ্যা: {wordCount} (লক্ষ্যমাত্রা: {minW}–{maxW})
                  </span>
                  {autoSaveTime && <span className="text-slate-500">✓ অটো-সেভড {autoSaveTime}</span>}
                </div>

                <div className="flex flex-wrap gap-2">
                  {customization.aiCoachEnabled && (
                    <Btn variant="amber" busy={aiBusy} onClick={askAiCoach}>
                      <Bot className="w-4 h-4 mr-1.5" /> AI রাইটিং কোচের ফিডব্যাক নিন
                    </Btn>
                  )}
                  <Btn busy={submittingWriting} onClick={submitFinalWriting}>
                    <Send className="w-4 h-4 mr-1.5" /> মেন্টরের কাছে চূড়ান্ত জমা দিন
                  </Btn>
                </div>
              </div>
            </Card>
          </div>

          {/* AI Coach Panel + Submitted Chapters Overview */}
          <div className="lg:col-span-4 space-y-4">
            <Card className="space-y-3">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Bot className="w-4 h-4 text-[#0F5132]" /> AI একাডেমিক রাইটিং কোচ
              </h3>
              {!aiFeedback ? (
                <p className="text-xs text-slate-600 leading-relaxed">
                  খসড়া লিখে <strong>“AI রাইটিং কোচের ফিডব্যাক নিন”</strong> বাটনে ক্লিক করলে আপনার লেখার একাডেমিক টোন স্কোর, ব্যাকরণ ও গঠনগত উন্নতির পরামর্শ এখানে দেখতে পাবেন।
                </p>
              ) : (
                <div className="space-y-3 text-xs">
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between">
                    <span className="font-semibold text-emerald-950">একাডেমিক টোন স্কোর</span>
                    <span className="text-lg font-extrabold text-[#0F5132]">
                      {aiFeedback.academicToneScore}/100
                    </span>
                  </div>
                  {aiFeedback.toneFeedback && (
                    <p className="text-slate-700 leading-relaxed">{aiFeedback.toneFeedback}</p>
                  )}
                  {aiFeedback.structureSuggestions.length > 0 && (
                    <div className="space-y-1">
                      <p className="font-bold text-slate-800">📐 গঠনগত পরামর্শ:</p>
                      <ul className="list-disc pl-4 space-y-1 text-slate-700">
                        {aiFeedback.structureSuggestions.map((s, i) => (
                          <li key={i}>{s}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {aiFeedback.grammarSuggestions.length > 0 && (
                    <div className="space-y-1">
                      <p className="font-bold text-slate-800">✍️ ভাষা ও বানান উন্নয়ন:</p>
                      <ul className="list-disc pl-4 space-y-1 text-slate-700">
                        {aiFeedback.grammarSuggestions.map((g, i) => (
                          <li key={i}>{g}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </Card>

            <Card className="space-y-2.5">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <FileCheck2 className="w-4 h-4 text-[#0F5132]" /> জমাকৃত অধ্যায়সমূহ
              </h3>
              {myProgress.filter((p) => p.writingSubmitted).length === 0 ? (
                <p className="text-xs text-slate-500">এখনো কোনো অধ্যায়ের চূড়ান্ত খসড়া জমা দেওয়া হয়নি।</p>
              ) : (
                myProgress
                  .filter((p) => p.writingSubmitted)
                  .map((p) => (
                    <div
                      key={p.id}
                      className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between text-xs"
                    >
                      <span className="font-semibold text-slate-800">অধ্যায় {p.chapterNo}</span>
                      <Pill tone={p.writingApproved ? "emerald" : "amber"}>
                        {p.writingApproved ? "অনুমোদিত" : "রিভিউ চলমান"}
                      </Pill>
                    </div>
                  ))
              )}
            </Card>
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-TAB 2: CREDIT WALLET, COUPON & BOOK ORDERS
         ===================================================================== */}
      {subTab === "wallet" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-5 space-y-4">
            <div className="rounded-2xl bg-gradient-to-br from-[#0F5132] to-emerald-900 text-white p-6 shadow-sm space-y-2">
              <p className="text-xs text-emerald-200 font-medium">আপনার বর্তমান SPARC ক্রেডিট ব্যালেন্স</p>
              <p className="text-3xl font-extrabold">৳ {myProfile.walletBalance.toFixed(0)}</p>
              <p className="text-[11px] text-emerald-100">
                বই অর্ডার, জামানত ধার এবং রিসার্চ সুপারভিশন ফি পরিশোধে ব্যবহারযোগ্য।
              </p>
            </div>

            {/* Scholarship Coupon Redeemer */}
            <Card className="space-y-3">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Ticket className="w-4 h-4 text-[#0F5132]" /> স্কলারশিপ / ওয়ার্কশপ ভাউচার কোড রিডিম
              </h3>
              <form onSubmit={submitCoupon} className="flex gap-2">
                <input
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                  placeholder="ভাউচার কোড (যেমন: SPARC200)"
                  className={`${inputCls} font-mono uppercase`}
                />
                <Btn type="submit" busy={redeeming}>
                  রিডিম
                </Btn>
              </form>
            </Card>

            {/* Manual TrxID Top-up */}
            <Card className="space-y-3">
              <h3 className="text-sm font-bold text-slate-900">💳 ওয়ালেট টপ-আপ (bKash / Nagad / Rocket)</h3>
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs space-y-1.5">
                <p className="font-semibold text-amber-950">অফিসিয়াল মার্চেন্ট / সেন্ড মানি নম্বর:</p>
                {customization.bkashNumber && (
                  <div className="flex justify-between items-center">
                    <span>bKash: <strong>{customization.bkashNumber}</strong></span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(customization.bkashNumber);
                        notify("bKash নম্বর কপি হয়েছে!", "ok");
                      }}
                      className="text-[#0F5132] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" /> কপি
                    </button>
                  </div>
                )}
                {customization.nagadNumber && (
                  <div className="flex justify-between items-center">
                    <span>Nagad: <strong>{customization.nagadNumber}</strong></span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(customization.nagadNumber);
                        notify("Nagad নম্বর কপি হয়েছে!", "ok");
                      }}
                      className="text-[#0F5132] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" /> কপি
                    </button>
                  </div>
                )}
                {customization.rocketNumber && <p>Rocket: <strong>{customization.rocketNumber}</strong></p>}
                <p className="text-[11px] text-amber-900 pt-1">{customization.paymentInstructionsBn}</p>
              </div>

              <form onSubmit={submitTopup} className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-xs font-semibold text-slate-700">মাধ্যম</label>
                    <select
                      value={channel}
                      onChange={(e) => setChannel(e.target.value as "bKash" | "Nagad" | "Rocket")}
                      className={inputCls}
                    >
                      <option value="bKash">bKash</option>
                      <option value="Nagad">Nagad</option>
                      <option value="Rocket">Rocket</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-700">পরিমাণ (৳)</label>
                    <input
                      type="number"
                      min={customization.minTopupBdt}
                      value={amountBdt}
                      onChange={(e) => setAmountBdt(Number(e.target.value) || 100)}
                      className={inputCls}
                    />
                  </div>
                </div>
                <input
                  value={senderPhone}
                  onChange={(e) => setSenderPhone(e.target.value)}
                  placeholder="যে নম্বর থেকে টাকা পাঠিয়েছেন (01XXXXXXXXX)"
                  className={inputCls}
                />
                <input
                  required
                  value={trxId}
                  onChange={(e) => setTrxId(e.target.value)}
                  placeholder="ট্রানজেকশন আইডি (TrxID)"
                  className={`${inputCls} font-mono`}
                />
                <Btn type="submit" busy={toppingUp} className="w-full justify-center">
                  টপ-আপ অনুরোধ জমা দিন
                </Btn>
              </form>
            </Card>
          </div>

          <div className="lg:col-span-7 space-y-4">
            <Card className="space-y-3">
              <h3 className="text-sm font-bold text-slate-900">📜 সাম্প্রতিক ওয়ালেট লেনদেন ({walletTxs.length})</h3>
              {walletTxs.length === 0 ? (
                <Empty>এখনো কোনো ওয়ালেট লেনদেন নেই।</Empty>
              ) : (
                <div className="space-y-2">
                  {walletTxs.map((tx) => (
                    <div
                      key={tx.id}
                      className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <p className="font-bold text-slate-900">
                          ৳{tx.amountBdt} • <span className="font-mono">{tx.ref}</span>
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {tx.notes || tx.txType} • {shortDate(tx.createdAt)}
                        </p>
                      </div>
                      <Pill
                        tone={
                          tx.status === "verified"
                            ? "emerald"
                            : tx.status === "rejected"
                            ? "red"
                            : "amber"
                        }
                      >
                        {tx.status === "verified"
                          ? "অনুমোদিত"
                          : tx.status === "rejected"
                          ? "বাতিল"
                          : "অপেক্ষমাণ"}
                      </Pill>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card className="space-y-3">
              <h3 className="text-sm font-bold text-slate-900">📦 আমার হার্ডকপি বই অর্ডার ({bookOrders.length})</h3>
              {bookOrders.length === 0 ? (
                <p className="text-xs text-slate-500">কোনো প্রিন্ট বই অর্ডার করা হয়নি।</p>
              ) : (
                <div className="space-y-2">
                  {bookOrders.map((o) => (
                    <div
                      key={o.id}
                      className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <p className="font-bold text-slate-900">
                          {o.bookTitle} ({o.orderMode === "borrow" ? "ধার" : "ক্রয়"} — ৳{o.amountBdt})
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {o.address} • {shortDate(o.createdAt)}
                        </p>
                      </div>
                      <Pill tone={o.status === "delivered" ? "emerald" : "amber"}>{o.status}</Pill>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-TAB 3: LEADERBOARD & VERIFIABLE CERTIFICATE
         ===================================================================== */}
      {subTab === "leaderboard" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-5 space-y-4">
            <Card className="space-y-4 bg-gradient-to-br from-amber-50 via-white to-emerald-50 border-amber-200">
              <div className="flex items-center gap-2">
                <Award className="w-6 h-6 text-[#0F5132]" />
                <div>
                  <h3 className="text-base font-bold text-slate-900">🎓 কিউআর-যাচাইযোগ্য ডিজিটাল সার্টিফিকেট</h3>
                  <p className="text-xs text-slate-600">
                    অন্তত ১টি অধ্যায় মেন্টর কর্তৃক যাচাইকৃত (Learning Verified) হলেই সার্টিফিকেট ইস্যু করতে পারবেন।
                  </p>
                </div>
              </div>

              {certCode ? (
                <div className="p-4 rounded-xl bg-white border-2 border-[#0F5132] space-y-2">
                  <p className="text-xs text-slate-500">সার্টিফিকেট ভেরিফিকেশন কোড:</p>
                  <p className="font-mono text-lg font-extrabold text-[#0F5132]">{certCode}</p>
                  <a
                    href={`/verify?code=${encodeURIComponent(certCode)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-bold text-[#0F5132] underline"
                  >
                    পাবলিক ভেরিফিকেশন পেজে দেখুন ও প্রিন্ট করুন <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              ) : (
                <Btn busy={issuingCert} onClick={issueCertificate} className="w-full justify-center">
                  সার্টিফিকেট তৈরি / ডাউনলোড করুন
                </Btn>
              )}

              <div className="pt-3 border-t border-slate-200/70 grid grid-cols-2 gap-2 text-xs">
                <div className="p-2.5 rounded-lg bg-white border border-slate-200">
                  <p className="text-slate-500">🔥 পাঠ স্ট্রিক</p>
                  <p className="text-base font-bold text-slate-900">{myProfile.streakDays} দিন</p>
                </div>
                <div className="p-2.5 rounded-lg bg-white border border-slate-200">
                  <p className="text-slate-500">⭐ অর্জিত পয়েন্ট</p>
                  <p className="text-base font-bold text-[#0F5132]">{myProfile.points} XP</p>
                </div>
              </div>
            </Card>
          </div>

          <div className="lg:col-span-7">
            <Card className="space-y-3">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Trophy className="w-4 h-4 text-amber-500" /> সেরা গবেষক লিডারবোর্ড (Researcher of the Month)
              </h3>
              <div className="space-y-2">
                {topResearchers.map((r, idx) => (
                  <div
                    key={r.id}
                    className={`p-3 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                      r.id === myProfile.id
                        ? "bg-emerald-50 border-[#0F5132]"
                        : idx < 3
                        ? "bg-amber-50/50 border-amber-200"
                        : "bg-slate-50 border-slate-200"
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-6 h-6 rounded-full bg-[#0F5132] text-white font-bold flex items-center justify-center shrink-0">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 truncate">
                          {r.name} {r.id === myProfile.id && "(আমি)"}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">{r.department}</p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-extrabold text-[#0F5132]">{r.points} XP</p>
                      <p className="text-[11px] text-slate-500">🔥 {r.streakDays}d</p>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
