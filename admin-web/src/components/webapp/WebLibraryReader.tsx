"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  BookmarkPlus,
  Columns2,
  Copy,
  ExternalLink,
  FileText,
  Headphones,
  Lock,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  ShoppingBag,
  Sparkles,
  Timer,
  Volume2,
} from "lucide-react";
import { friendlyError, server } from "@/lib/server";
import {
  buildWordTimestampsFromParagraphAnchors,
  findActiveWordIndex,
  formatTimestampMs,
  splitTextIntoParagraphs,
} from "@/lib/wordSync";
import {
  computeCircleChapterGate,
  type AppLang,
  type ProgressStage,
  type ReaderPaper,
  type WebBook,
  type WebChapter,
  type WebCircle,
  type WebCustomization,
  type WebHighlight,
  type WebProgress,
} from "@/lib/webappData";
import { Btn, Card, Pill, inputCls } from "@/components/ui";

interface Props {
  lang: AppLang;
  isGuest: boolean;
  myUid: string | null;
  myRole?: string;
  walletBalance: number;
  customization: WebCustomization;
  books: WebBook[];
  circles: WebCircle[];
  activeCircleId?: string;
  myProgress?: WebProgress[];
  publicMemberChapterStages?: Record<string, Record<number, Record<string, ProgressStage>>>;
  highlights: WebHighlight[];
  paper: ReaderPaper;
  onChangePaper: (p: ReaderPaper) => void;
  fontSize: number;
  onChangeFontSize: (s: number) => void;
  selectedBookId: string;
  onSelectBookId: (id: string) => void;
  selectedChapterNo: number;
  onSelectChapterNo: (no: number) => void;
  notify: (msg: string, tone?: "ok" | "err") => void;
  onRefresh: () => void;
  onRequireSignIn: () => void;
  onJumpToModule?: (mod: "circle" | "practice" | "publish") => void;
}

const PAPER_STYLES: Record<ReaderPaper, { bg: string; text: string; border: string; label: string }> = {
  white: { bg: "bg-white", text: "text-slate-900", border: "border-slate-200", label: "সাদা পেপার" },
  sepia: { bg: "bg-[#FBF3E4]", text: "text-[#3B2F2F]", border: "border-amber-200", label: "ওয়ার্ম সেপিয়া" },
  mint: { bg: "bg-[#ECF7F0]", text: "text-[#143625]", border: "border-emerald-200", label: "সফট মিন্ট" },
  night: { bg: "bg-[#121619]", text: "text-slate-100", border: "border-slate-800", label: "নাইট OLED" },
};

export default function WebLibraryReader({
  lang,
  isGuest,
  myUid,
  myRole = "member",
  walletBalance,
  customization,
  books,
  circles,
  activeCircleId = "",
  myProgress = [],
  publicMemberChapterStages = {},
  highlights,
  paper,
  onChangePaper,
  fontSize,
  onChangeFontSize,
  selectedBookId,
  onSelectBookId,
  selectedChapterNo,
  onSelectChapterNo,
  notify,
  onRefresh,
  onRequireSignIn,
  onJumpToModule,
}: Props) {
  const [view, setView] = useState<"catalog" | "reader">("catalog");
  const [readerTab, setReaderTab] = useState<"text" | "pdf">("text");
  const [splitDesk, setSplitDesk] = useState(true);
  const [zenFullScreen, setZenFullScreen] = useState(false);

  // Audio / Read-Along state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [posMs, setPosMs] = useState(0);
  const [durMs, setDurMs] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [ttsSpeaking, setTtsSpeaking] = useState(false);

  // Highlight / Note composer
  const [quoteText, setQuoteText] = useState("");
  const [noteText, setNoteText] = useState("");
  const [pageNo, setPageNo] = useState(1);
  const [visibility, setVisibility] = useState<"group" | "supervisor" | "private">("group");
  const [savingHl, setSavingHl] = useState(false);

  // Split-screen live draft synced via localStorage with Module 4
  const activeBook = useMemo(
    () => books.find((b) => b.id === selectedBookId) ?? books[0] ?? null,
    [books, selectedBookId]
  );

  const activeCircleForBook = useMemo(() => {
    if (!activeBook) return null;
    const bySelected = circles.find((c) => c.id === activeCircleId && c.bookId === activeBook.id);
    if (bySelected) return bySelected;
    if (myUid) {
      const joined = circles.find(
        (c) => c.bookId === activeBook.id && c.memberIds.includes(myUid)
      );
      if (joined) return joined;
    }
    return circles.find((c) => c.bookId === activeBook.id) ?? null;
  }, [circles, activeCircleId, activeBook, myUid]);

  const cohortGate = useMemo(
    () =>
      computeCircleChapterGate(
        activeCircleForBook,
        activeBook,
        publicMemberChapterStages,
        myProgress,
        myRole,
        myUid
      ),
    [activeCircleForBook, activeBook, publicMemberChapterStages, myProgress, myRole, myUid]
  );

  const activeChapter: WebChapter | null = useMemo(() => {
    if (!activeBook) return null;
    const maxCh = isGuest
      ? 1
      : cohortGate.isManagerBypass
      ? Number.MAX_SAFE_INTEGER
      : cohortGate.maxUnlockedChapterNo;
    const safeNo = Math.min(selectedChapterNo, maxCh);
    return (
      activeBook.chapters.find((c) => c.chapterNo === safeNo) ??
      activeBook.chapters[0] ??
      null
    );
  }, [activeBook, selectedChapterNo, isGuest, cohortGate]);

  const draftKey = `sparc.web.draft.${activeBook?.id ?? "default"}.ch${activeChapter?.chapterNo ?? 1}`;
  const [deskDraft, setDeskDraft] = useState("");
  const [savedAtLabel, setSavedAtLabel] = useState<string>("");

  // Pomodoro timer (25 min default)
  const [pomoSec, setPomoSec] = useState(25 * 60);
  const [pomoRunning, setPomoRunning] = useState(false);

  // Hardcopy Order Modal
  const [orderBook, setOrderBook] = useState<WebBook | null>(null);
  const [orderMode, setOrderMode] = useState<"purchase" | "borrow">("purchase");
  const [orderAddress, setOrderAddress] = useState("");
  const [orderPhone, setOrderPhone] = useState("");
  const [orderPayment, setOrderPayment] = useState<"wallet" | "cod" | "direct_trx">("wallet");
  const [orderTrxId, setOrderTrxId] = useState("");
  const [ordering, setOrdering] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setDeskDraft(window.localStorage.getItem(draftKey) ?? "");
  }, [draftKey]);

  const handleDraftChange = (val: string) => {
    setDeskDraft(val);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(draftKey, val);
      setSavedAtLabel(new Date().toLocaleTimeString("bn-BD", { hour: "2-digit", minute: "2-digit" }));
    }
  };

  // Switch default reader mode based on chapter content availability
  useEffect(() => {
    if (!activeChapter) return;
    const hasText = activeChapter.fullTextContent.trim().length > 0;
    const hasPdf = Boolean(activeChapter.chapterPdfUrl || activeBook?.pdfUrl);
    if (hasText) setReaderTab("text");
    else if (hasPdf) setReaderTab("pdf");
    setPosMs(0);
    setPlaying(false);
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      setTtsSpeaking(false);
    }
  }, [activeChapter, activeBook?.pdfUrl]);

  // Pomodoro tick
  useEffect(() => {
    if (!pomoRunning) return;
    const id = window.setInterval(() => {
      setPomoSec((prev) => {
        if (prev <= 1) {
          setPomoRunning(false);
          notify("🎉 ২৫ মিনিটের ফোকাস পাঠ সেশন সম্পন্ন হয়েছে!", "ok");
          return 25 * 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [pomoRunning, notify]);

  // Compute word cues (stored or auto-estimated from fullTextContent)
  const effectiveCues = useMemo(() => {
    if (!activeChapter) return [];
    if (activeChapter.wordTimestamps.length > 0) return activeChapter.wordTimestamps;
    if (!activeChapter.fullTextContent.trim()) return [];
    const fallbackDurationMs = Math.max(
      (durMs > 0 ? durMs : activeChapter.audioDurationSeconds * 1000) || 180000,
      30000
    );
    return buildWordTimestampsFromParagraphAnchors(activeChapter.fullTextContent, {}, fallbackDurationMs);
  }, [activeChapter, durMs]);

  const cuesByParagraph = useMemo(() => {
    const map: Record<number, { idx: number; w: string; s: number }[]> = {};
    effectiveCues.forEach((c, idx) => {
      (map[c.p] ??= []).push({ idx, w: c.w, s: c.s });
    });
    return map;
  }, [effectiveCues]);

  const activeWordIdx = useMemo(
    () => (playing ? findActiveWordIndex(effectiveCues, posMs) : -1),
    [effectiveCues, posMs, playing]
  );

  const openBookReader = (book: WebBook, chNo = 1) => {
    if (isGuest && chNo > 1) {
      onRequireSignIn();
      return;
    }
    onSelectBookId(book.id);
    onSelectChapterNo(chNo);
    setView("reader");
  };

  const toggleAudioPlay = () => {
    if (!activeChapter) return;
    if (activeChapter.audioSummaryUrl) {
      const el = audioRef.current;
      if (!el) return;
      if (el.paused) {
        el.playbackRate = speed;
        el.play().catch((e) => notify(friendlyError(e), "err"));
      } else {
        el.pause();
      }
      return;
    }
    // Browser Web Speech fallback TTS if chapter has text but no MP3 uploaded yet
    if (typeof window !== "undefined" && "speechSynthesis" in window && activeChapter.fullTextContent.trim()) {
      if (ttsSpeaking) {
        window.speechSynthesis.cancel();
        setTtsSpeaking(false);
      } else {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(activeChapter.fullTextContent);
        utter.lang = /[\u0980-\u09FF]/.test(activeChapter.fullTextContent) ? "bn-BD" : "en-US";
        utter.rate = speed;
        utter.onend = () => setTtsSpeaking(false);
        utter.onerror = () => setTtsSpeaking(false);
        setTtsSpeaking(true);
        window.speechSynthesis.speak(utter);
      }
    } else {
      notify("এই অধ্যায়ে এখনো অডিও ফাইল সংযুক্ত করা হয়নি।", "err");
    }
  };

  const seekWord = (ms: number) => {
    const el = audioRef.current;
    if (!el || !activeChapter?.audioSummaryUrl) return;
    el.currentTime = Math.max(0, ms / 1000);
    setPosMs(ms);
    if (el.paused) {
      el.play().catch(() => null);
    }
  };

  const saveHighlight = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isGuest || !myUid) {
      onRequireSignIn();
      return;
    }
    if (!activeBook || !activeChapter) return;
    if (!quoteText.trim() && !noteText.trim()) {
      notify("উদ্ধৃতি বা নোট লিখুন।", "err");
      return;
    }
    setSavingHl(true);
    try {
      const sb = server();
      const { error } = await sb.from("reading_highlights").insert({
        user_id: myUid,
        book_id: activeBook.id,
        chapter_id: activeChapter.id,
        page_no: Math.max(1, pageNo),
        highlighted_text: quoteText.trim() || activeChapter.title,
        note_text: noteText.trim(),
        style: "highlight",
        visibility,
      });
      if (error) throw error;

      // Also record daily reading log to increment reading_streak_days
      const today = new Date().toISOString().slice(0, 10);
      await sb
        .from("reading_logs")
        .upsert(
          {
            user_id: myUid,
            book_id: activeBook.id,
            chapter_id: activeChapter.id,
            read_date: today,
            pages_read: 3,
            minutes_spent: 15,
          },
          { onConflict: "user_id,chapter_id,read_date" }
        )
        .then(
          () => null,
          () => null
        );

      setQuoteText("");
      setNoteText("");
      notify("✓ হাইলাইট ও পাঠ-লগ সার্ভারে সংরক্ষিত হয়েছে!", "ok");
      onRefresh();
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setSavingHl(false);
    }
  };

  const copyApaCitation = () => {
    if (!activeBook || !activeChapter) return;
    const year = new Date().getFullYear();
    const cite = `${activeBook.author} (${year}). ${activeChapter.title}. In ${activeBook.title} (pp. ${pageNo}). SPARC Study Circle.`;
    navigator.clipboard?.writeText(cite);
    notify("📋 APA সাইটেশন কপি হয়েছে!", "ok");
  };

  const submitBookOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isGuest || !myUid) {
      onRequireSignIn();
      return;
    }
    if (!orderBook) return;
    if (!orderAddress.trim() || !orderPhone.trim()) {
      notify("ডেলিভারি ঠিকানা ও মোবাইল নম্বর দিন।", "err");
      return;
    }
    setOrdering(true);
    try {
      const { error } = await server().rpc("place_book_order_rpc", {
        p_book_id: orderBook.id,
        p_order_mode: orderMode,
        p_address: orderAddress.trim(),
        p_phone: orderPhone.trim(),
        p_payment_option: orderPayment,
        ...(orderPayment === "direct_trx" && orderTrxId.trim()
          ? { p_direct_trx_id: orderTrxId.trim() }
          : {}),
      });
      if (error) throw error;
      notify("📦 আপনার হার্ডকপি বইয়ের অর্ডার সফলভাবে জমা হয়েছে!", "ok");
      setOrderBook(null);
      setOrderAddress("");
      setOrderPhone("");
      setOrderTrxId("");
      onRefresh();
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setOrdering(false);
    }
  };

  const activePdfUrl = activeChapter?.chapterPdfUrl || activeBook?.pdfUrl || "";
  const chapterHighlights = useMemo(
    () =>
      highlights.filter(
        (h) =>
          activeBook &&
          h.bookId === activeBook.id &&
          (!activeChapter || !h.chapterId || h.chapterId === activeChapter.id)
      ),
    [highlights, activeBook, activeChapter]
  );

  const wordCount = useMemo(
    () => deskDraft.trim().split(/\s+/).filter(Boolean).length,
    [deskDraft]
  );

  // =========================================================================
  // VIEW 1: BOOK CATALOG
  // =========================================================================
  if (view === "catalog" || !activeBook) {
    return (
      <div className="space-y-5">
        <div className="rounded-2xl bg-gradient-to-r from-[#0F5132] via-emerald-800 to-teal-900 text-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1.5 max-w-2xl">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-400/20 text-amber-200 border border-amber-300/30">
                <Sparkles className="w-3.5 h-3.5" />{" "}
                {lang === "bn" ? "ডিজিটাল লাইব্রেরি ও Read-Along স্টুডিও" : "Digital Library & Read-Along Studio"}
              </span>
              <h2 className="text-xl sm:text-2xl font-bold">
                {lang === "bn"
                  ? "বই পড়ুন, শুনুন এবং একই স্ক্রিনে গবেষণা নোট লিখুন"
                  : "Read, Listen & Draft Scholarly Notes Side-by-Side"}
              </h2>
              <p className="text-xs sm:text-sm text-emerald-100 leading-relaxed">
                {lang === "bn"
                  ? "প্রতিটি বইয়ের ১ম অধ্যায় সবার জন্য উন্মুক্ত। ওয়েব ভার্সনে ল্যাপটপ/পিসিতে বাম পাশে বই বা PDF খুলে ডান পাশে সরাসরি আপনার অধ্যায়ভিত্তিক গবেষণাপত্রের খসড়া লিখতে পারবেন।"
                  : "Chapter 1 of every book is free. Open the Split-Screen Study Desk on desktop to read on the left and write your research draft on the right."}
              </p>
            </div>
            {activeBook && (
              <button
                onClick={() => setView("reader")}
                className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs sm:text-sm shadow transition cursor-pointer"
              >
                📖 সর্বশেষ পঠিত অধ্যায়ে ফিরুন →
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {books.map((book) => {
            const bookCircles = circles.filter((c) => c.bookId === book.id);
            const chCount = Math.max(book.totalChapters, book.chapters.length, 1);
            return (
              <Card key={book.id} className="flex flex-col justify-between hover:border-emerald-300 transition">
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <Pill tone="emerald">{book.category || "একাডেমিক গ্রন্থ"}</Pill>
                    {book.isFirstChapterFree && <Pill tone="amber">✨ ১ম অধ্যায় ফ্রি</Pill>}
                  </div>

                  <div>
                    <h3 className="text-base font-bold text-slate-900 leading-snug">{book.title}</h3>
                    {book.subtitle && <p className="text-xs text-slate-600 mt-0.5">{book.subtitle}</p>}
                    <p className="text-xs font-medium text-[#0F5132] mt-1">✍️ {book.author}</p>
                  </div>

                  <div className="flex flex-wrap gap-2 text-[11px] text-slate-600 bg-slate-50 px-3 py-2 rounded-lg border border-slate-100">
                    <span>📑 মোট {chCount}টি অধ্যায়</span>
                    <span>•</span>
                    <span>👥 সক্রিয় সার্কেল: {bookCircles.length}টি</span>
                    {book.physicalPriceBdt > 0 && (
                      <>
                        <span>•</span>
                        <span>📦 প্রিন্ট কপি: ৳{book.physicalPriceBdt}</span>
                      </>
                    )}
                  </div>

                  {book.chapters.length > 0 && (
                    <div className="space-y-1">
                      <p className="text-[11px] font-semibold text-slate-500">অধ্যায়সমূহ (ক্লিক করে পড়ুন):</p>
                      <div className="flex flex-wrap gap-1.5">
                        {book.chapters.slice(0, 6).map((ch) => {
                          const lockedForGuest = isGuest && ch.chapterNo > 1;
                          return (
                            <button
                              key={ch.id}
                              onClick={() => openBookReader(book, ch.chapterNo)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border transition cursor-pointer ${
                                lockedForGuest
                                  ? "bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200"
                                  : "bg-emerald-50 text-[#0F5132] border-emerald-200 hover:bg-emerald-100"
                              }`}
                            >
                              {lockedForGuest && <Lock className="w-3 h-3" />}
                              অধ্যায় {ch.chapterNo}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <div className="pt-4 mt-4 border-t border-slate-100 flex flex-wrap gap-2">
                  <Btn onClick={() => openBookReader(book, 1)} className="flex-1 justify-center">
                    <BookOpen className="w-4 h-4 mr-1.5" />
                    {isGuest ? "১ম অধ্যায় ফ্রি পড়ুন" : "স্মার্ট রিডারে খুলুন"}
                  </Btn>
                  {!isGuest && onJumpToModule && (
                    <Btn
                      variant="ghost"
                      onClick={() => {
                        onSelectBookId(book.id);
                        onJumpToModule("circle");
                      }}
                    >
                      🧭 সার্কেল
                    </Btn>
                  )}
                  {book.physicalPriceBdt > 0 && (
                    <Btn
                      variant="amber"
                      onClick={() => {
                        if (isGuest) {
                          onRequireSignIn();
                          return;
                        }
                        setOrderBook(book);
                      }}
                    >
                      <ShoppingBag className="w-3.5 h-3.5 mr-1" /> প্রিন্ট বই
                    </Btn>
                  )}
                </div>
              </Card>
            );
          })}
        </div>

        {/* Physical Book Order Modal */}
        {orderBook && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
            <form
              onSubmit={submitBookOrder}
              className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl border border-slate-200"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-slate-900">📦 হার্ডকপি বই অর্ডার / ধার নিন</h3>
                  <p className="text-xs text-slate-600 mt-0.5">{orderBook.title}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setOrderBook(null)}
                  className="text-slate-400 hover:text-slate-700 text-sm font-bold px-2"
                >
                  ✕
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 bg-slate-100 p-1 rounded-xl text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setOrderMode("purchase")}
                  className={`py-2 rounded-lg ${
                    orderMode === "purchase" ? "bg-white text-[#0F5132] shadow-sm font-bold" : "text-slate-600"
                  }`}
                >
                  স্থায়ী ক্রয় (৳{orderBook.physicalPriceBdt})
                </button>
                <button
                  type="button"
                  onClick={() => setOrderMode("borrow")}
                  className={`py-2 rounded-lg ${
                    orderMode === "borrow" ? "bg-white text-[#0F5132] shadow-sm font-bold" : "text-slate-600"
                  }`}
                >
                  সার্কেল জামানত ধার (৳{customization.borrowDepositBdt})
                </button>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">পূর্ণ ডেলিভারি ঠিকানা</label>
                <textarea
                  required
                  rows={2}
                  value={orderAddress}
                  onChange={(e) => setOrderAddress(e.target.value)}
                  placeholder="হল/বাসা, রাস্তা, থানা, জেলা"
                  className={inputCls}
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">যোগাযোগের মোবাইল নম্বর</label>
                <input
                  required
                  value={orderPhone}
                  onChange={(e) => setOrderPhone(e.target.value)}
                  placeholder="01XXXXXXXXX"
                  className={inputCls}
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">
                  পেমেন্ট মাধ্যম (ওয়ালেট ব্যালেন্স: ৳{walletBalance})
                </label>
                <select
                  value={orderPayment}
                  onChange={(e) => setOrderPayment(e.target.value as "wallet" | "cod" | "direct_trx")}
                  className={inputCls}
                >
                  <option value="wallet">ক্রেডিট ওয়ালেট থেকে পরিশোধ</option>
                  <option value="cod">ক্যাশ অন ডেলিভারি (COD)</option>
                  <option value="direct_trx">সরাসরি bKash/Nagad TrxID</option>
                </select>
              </div>

              {orderPayment === "direct_trx" && (
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">
                    TrxID ({customization.bkashNumber} নম্বরে পাঠিয়ে দিন)
                  </label>
                  <input
                    required
                    value={orderTrxId}
                    onChange={(e) => setOrderTrxId(e.target.value)}
                    placeholder="যেমন: BKA8921XYZ"
                    className={inputCls}
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <Btn variant="ghost" onClick={() => setOrderBook(null)}>
                  বাতিল
                </Btn>
                <Btn type="submit" busy={ordering}>
                  অর্ডার নিশ্চিত করুন
                </Btn>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // VIEW 2: SMART WEB READER + DESKTOP SPLIT-SCREEN STUDY DESK
  // =========================================================================
  const paperTheme = PAPER_STYLES[paper];
  const paragraphs = activeChapter ? splitTextIntoParagraphs(activeChapter.fullTextContent) : [];
  const pomoMin = String(Math.floor(pomoSec / 60)).padStart(2, "0");
  const pomoRem = String(pomoSec % 60).padStart(2, "0");

  return (
    <div
      className={
        zenFullScreen
          ? "fixed inset-0 z-50 bg-[#F8F7F4] overflow-y-auto p-3 sm:p-6 space-y-4"
          : "space-y-4"
      }
    >
      {/* Top Reader Control Toolbar */}
      <Card className="p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <Btn variant="ghost" onClick={() => setView("catalog")}>
              ← লাইব্রেরি ক্যাটালগ
            </Btn>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900">{activeBook.title}</h2>
              <p className="text-xs text-slate-500">
                {activeChapter ? activeChapter.title : "অধ্যায় নির্বাচন করুন"}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Mode Switch: Read-Along Text vs Smart PDF */}
            <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setReaderTab("text")}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg cursor-pointer ${
                  readerTab === "text" ? "bg-white text-[#0F5132] shadow-sm font-bold" : "text-slate-600"
                }`}
              >
                <Headphones className="w-3.5 h-3.5" /> Read-Along পাঠ
              </button>
              <button
                type="button"
                onClick={() => setReaderTab("pdf")}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg cursor-pointer ${
                  readerTab === "pdf" ? "bg-white text-[#0F5132] shadow-sm font-bold" : "text-slate-600"
                }`}
              >
                <FileText className="w-3.5 h-3.5" /> স্মার্ট PDF
              </button>
            </div>

            {/* Split-Screen Writing Desk toggle (Desktop superpower) */}
            <button
              type="button"
              onClick={() => setSplitDesk((v) => !v)}
              className={`hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition ${
                splitDesk
                  ? "bg-emerald-50 border-emerald-300 text-[#0F5132]"
                  : "bg-white border-slate-300 text-slate-700"
              }`}
            >
              <Columns2 className="w-3.5 h-3.5" /> স্প্লিট-স্ক্রিন রাইটিং ডেস্ক
            </button>

            {/* Full-screen Zen toggle */}
            <button
              type="button"
              onClick={() => setZenFullScreen((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 cursor-pointer"
              title="ফুল-স্ক্রিন জেন মোড"
            >
              {zenFullScreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              {zenFullScreen ? "সাধারণ ভিউ" : "ফুল-স্ক্রিন"}
            </button>
          </div>
        </div>

        {/* Chapter Switcher + Paper Comfort & Font Size Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {activeBook.chapters.map((ch) => {
              const lockedGuest = isGuest && ch.chapterNo > 1;
              const lockedCohort =
                !isGuest &&
                !cohortGate.isManagerBypass &&
                ch.chapterNo > cohortGate.maxUnlockedChapterNo;
              const locked = lockedGuest || lockedCohort;
              const selected = activeChapter?.chapterNo === ch.chapterNo;
              return (
                <button
                  key={ch.id}
                  onClick={() => {
                    if (lockedGuest) {
                      onRequireSignIn();
                      return;
                    }
                    if (lockedCohort) {
                      notify(
                        `🔒 অধ্যায় ${cohortGate.currentGroupChapter}-এ সার্কেলের ${cohortGate.completedMembers}/${cohortGate.totalMembers} জন (${cohortGate.percent}%) রিডিং প্র্যাকটিস শেষ করেছেন। ন্যূনতম ৮০% সম্পন্ন হলে অধ্যায় ${ch.chapterNo} আনলক হবে!`,
                        "err"
                      );
                      return;
                    }
                    onSelectChapterNo(ch.chapterNo);
                  }}
                  title={
                    lockedCohort
                      ? `৮০% কোহর্ট রিডিং প্র্যাকটিস গেট (${cohortGate.percent}%/80%)`
                      : undefined
                  }
                  className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
                    selected
                      ? "bg-[#0F5132] text-white shadow-sm"
                      : locked
                      ? "bg-slate-100 text-slate-400 border border-slate-200"
                      : "bg-slate-100 hover:bg-emerald-50 text-slate-700"
                  }`}
                >
                  {locked && <Lock className="w-3 h-3" />}
                  অধ্যায় {ch.chapterNo}
                </button>
              );
            })}

            {!isGuest && activeCircleForBook && (
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border whitespace-nowrap ${
                  cohortGate.gateMet
                    ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                    : "bg-amber-50 text-amber-800 border-amber-200"
                }`}
                title="সার্কেলের বর্তমান অধ্যায়ের রিডিং প্র্যাকটিস সম্পন্ন হার"
              >
                {cohortGate.gateMet ? "🔓" : "🔒"} কোহর্ট {cohortGate.percent}%/৮০%
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {(Object.keys(PAPER_STYLES) as ReaderPaper[]).map((pKey) => (
              <button
                key={pKey}
                type="button"
                onClick={() => onChangePaper(pKey)}
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                  paper === pKey ? "ring-2 ring-[#0F5132] border-[#0F5132] font-bold" : "border-slate-200"
                } ${PAPER_STYLES[pKey].bg} ${PAPER_STYLES[pKey].text}`}
              >
                {PAPER_STYLES[pKey].label}
              </button>
            ))}

            <div className="inline-flex items-center gap-1 bg-slate-100 rounded-lg px-2 py-0.5">
              <button
                type="button"
                onClick={() => onChangeFontSize(Math.max(14, fontSize - 2))}
                className="px-1.5 font-bold text-slate-700 hover:text-black cursor-pointer"
              >
                A-
              </button>
              <span className="text-[11px] text-slate-600">{fontSize}px</span>
              <button
                type="button"
                onClick={() => onChangeFontSize(Math.min(26, fontSize + 2))}
                className="px-1.5 font-bold text-slate-700 hover:text-black cursor-pointer"
              >
                A+
              </button>
            </div>
          </div>
        </div>

        {/* Synchronized Audio Read-Along Player Bar */}
        {activeChapter && (
          <div className="flex flex-wrap items-center justify-between gap-3 bg-emerald-950 text-white rounded-xl px-3.5 py-2.5">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={toggleAudioPlay}
                className="w-9 h-9 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-950 flex items-center justify-center font-bold shadow cursor-pointer"
              >
                {playing || ttsSpeaking ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
              </button>
              <div>
                <p className="text-xs font-bold flex items-center gap-1.5">
                  <Volume2 className="w-3.5 h-3.5 text-amber-300" />
                  {activeChapter.audioSummaryUrl
                    ? `অডিও Read-Along — অধ্যায় ${activeChapter.chapterNo}`
                    : `ব্রাউজার ভয়েস পাঠ (TTS) — অধ্যায় ${activeChapter.chapterNo}`}
                </p>
                <p className="text-[11px] text-emerald-200">
                  {activeChapter.audioSummaryUrl
                    ? `${formatTimestampMs(posMs)} / ${formatTimestampMs(
                        durMs || activeChapter.audioDurationSeconds * 1000
                      )} • যেকোনো শব্দে ক্লিক করলে অডিও সেখানে যাবে`
                    : "অডিও চলাকালীন মনোযোগ দিয়ে শুনুন ও নোট নিন"}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {[0.85, 1, 1.25, 1.5].map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => {
                    setSpeed(sp);
                    if (audioRef.current) audioRef.current.playbackRate = sp;
                  }}
                  className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                    speed === sp ? "bg-amber-400 text-slate-950 font-bold" : "bg-emerald-900 text-emerald-100"
                  }`}
                >
                  {sp}x
                </button>
              ))}
            </div>

            {activeChapter.audioSummaryUrl && (
              <audio
                ref={audioRef}
                src={activeChapter.audioSummaryUrl}
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onEnded={() => setPlaying(false)}
                onLoadedMetadata={(e) => setDurMs(Math.round(e.currentTarget.duration * 1000))}
                onTimeUpdate={(e) => setPosMs(Math.round(e.currentTarget.currentTime * 1000))}
                className="hidden"
              />
            )}
          </div>
        )}
      </Card>

      {/* Main Split-Screen Grid */}
      <div className={`grid grid-cols-1 ${splitDesk ? "lg:grid-cols-12" : ""} gap-4 items-start`}>
        {/* LEFT PANE: Book Text / Smart PDF Viewer */}
        <div className={`${splitDesk ? "lg:col-span-7" : ""} space-y-4`}>
          {readerTab === "text" ? (
            <div
              className={`rounded-2xl border p-6 sm:p-8 shadow-sm transition ${paperTheme.bg} ${paperTheme.text} ${paperTheme.border}`}
            >
              {activeChapter ? (
                <article className="space-y-5">
                  <header className="border-b border-current/10 pb-4 space-y-1">
                    <span className="text-xs font-bold uppercase tracking-wider opacity-70">
                      অধ্যায় {activeChapter.chapterNo} • আনুমানিক {activeChapter.totalPages} পৃষ্ঠা •{" "}
                      {activeChapter.defaultReadingMinutes} মিনিট পাঠ
                    </span>
                    <h1 className="text-xl sm:text-2xl font-bold leading-snug">{activeChapter.title}</h1>
                  </header>

                  {paragraphs.length > 0 ? (
                    <div className="space-y-4 leading-relaxed" style={{ fontSize: `${fontSize}px`, lineHeight: 1.85 }}>
                      {paragraphs.map((para, pIdx) => {
                        const pCues = cuesByParagraph[pIdx];
                        if (pCues && pCues.length > 0 && activeChapter.audioSummaryUrl) {
                          return (
                            <p key={pIdx}>
                              {pCues.map((cw) => {
                                const isActive = cw.idx === activeWordIdx;
                                return (
                                  <span
                                    key={cw.idx}
                                    onClick={() => seekWord(cw.s)}
                                    className={`cursor-pointer rounded px-0.5 transition ${
                                      isActive
                                        ? "bg-amber-300 text-slate-950 font-bold shadow-xs"
                                        : "hover:bg-emerald-500/15"
                                    }`}
                                  >
                                    {cw.w}{" "}
                                  </span>
                                );
                              })}
                            </p>
                          );
                        }
                        return <p key={pIdx}>{para}</p>;
                      })}
                    </div>
                  ) : (
                    <div className="py-10 text-center space-y-3 opacity-80">
                      <p className="text-sm">
                        এই অধ্যায়ে টেক্সট ট্রান্সক্রিপ্টের বদলে মূল PDF সংযুক্ত রয়েছে।
                      </p>
                      {activePdfUrl && (
                        <Btn onClick={() => setReaderTab("pdf")}>📄 স্মার্ট PDF ভিউয়ারে খুলুন</Btn>
                      )}
                    </div>
                  )}

                  {/* Learning Outcomes box */}
                  {activeChapter.learningOutcomes.length > 0 && (
                    <div className="mt-6 pt-4 border-t border-current/15 space-y-2">
                      <h4 className="text-xs font-bold uppercase tracking-wide opacity-75">
                        🎯 এই অধ্যায়ের শিখনফল (Learning Outcomes)
                      </h4>
                      <ul className="list-disc pl-5 space-y-1 text-xs sm:text-sm opacity-90">
                        {activeChapter.learningOutcomes.map((lo, idx) => (
                          <li key={idx}>{lo}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </article>
              ) : (
                <p className="text-sm opacity-75">এই বইয়ে এখনো কোনো অধ্যায় যুক্ত হয়নি।</p>
              )}
            </div>
          ) : (
            <div className={`rounded-2xl border overflow-hidden shadow-sm ${paperTheme.bg} ${paperTheme.border}`}>
              <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-700">
                  📄 {activeChapter?.chapterPdfUrl ? `অধ্যায় ${activeChapter.chapterNo} PDF` : "সম্পূর্ণ বইয়ের PDF"}
                </span>
                {activePdfUrl && (
                  <a
                    href={activePdfUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-bold text-[#0F5132] hover:underline"
                  >
                    নতুন ট্যাবে বড় করে খুলুন <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
              {activePdfUrl ? (
                <div
                  className={
                    paper === "sepia"
                      ? "sepia-[.28]"
                      : paper === "night"
                      ? "invert hue-rotate-180 contrast-95"
                      : ""
                  }
                >
                  <iframe
                    src={`${activePdfUrl}#page=${pageNo}`}
                    title={activeBook.title}
                    className="w-full h-[72vh] border-0"
                  />
                </div>
              ) : (
                <div className="p-12 text-center space-y-3 text-slate-600">
                  <p className="text-sm font-medium">এই অধ্যায়ে এখনো কোনো PDF লিংক সংযুক্ত করা হয়নি।</p>
                  <Btn variant="ghost" onClick={() => setReaderTab("text")}>
                    🎧 Read-Along টেক্সট ভিউতে ফিরে যান
                  </Btn>
                </div>
              )}
            </div>
          )}

          {/* Guest Preview CTA Banner */}
          {isGuest && (
            <Card className="bg-amber-50 border-amber-300 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <p className="text-sm font-bold text-amber-950">
                  🔓 আপনি বর্তমানে গেস্ট প্রিভিউ মোডে ১ম অধ্যায় পড়ছেন
                </p>
                <p className="text-xs text-amber-900">
                  পরবর্তী সব অধ্যায়, স্টাডি সার্কেল, কুইজ ও AI রাইটিং কোচ ব্যবহার করতে ফ্রি অ্যাকাউন্টে সাইন-ইন করুন।
                </p>
              </div>
              <Btn onClick={onRequireSignIn}>সাইন-ইন / ফ্রি রেজিস্ট্রেশন →</Btn>
            </Card>
          )}
        </div>

        {/* RIGHT PANE: Desktop Split-Screen Study & Research Desk */}
        <div className={`${splitDesk ? "lg:col-span-5" : ""} space-y-4`}>
          {/* 1. Pomodoro Focus Timer + Quick Jump */}
          <Card className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Timer className="w-4 h-4 text-[#0F5132]" />
                <span className="text-xs font-bold text-slate-800">ফোকাস পাঠ টাইমার (Pomodoro)</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="font-mono text-sm font-bold px-2.5 py-0.5 rounded bg-emerald-50 text-[#0F5132]">
                  {pomoMin}:{pomoRem}
                </span>
                <Btn
                  variant={pomoRunning ? "amber" : "primary"}
                  onClick={() => setPomoRunning((r) => !r)}
                  className="py-1 px-2.5 text-xs"
                >
                  {pomoRunning ? "বিরতি" : "শুরু"}
                </Btn>
                <button
                  type="button"
                  onClick={() => {
                    setPomoRunning(false);
                    setPomoSec(25 * 60);
                  }}
                  className="text-[11px] text-slate-500 hover:text-slate-800 px-1.5 cursor-pointer"
                >
                  রিসেট
                </button>
              </div>
            </div>

            {!isGuest && onJumpToModule && (
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => onJumpToModule("practice")}
                  className="px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-[#0F5132] text-xs font-bold text-center cursor-pointer"
                >
                  ✅ অধ্যায়ের কুইজ দিন →
                </button>
                <button
                  type="button"
                  onClick={() => onJumpToModule("publish")}
                  className="px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-950 text-xs font-bold text-center cursor-pointer"
                >
                  🔬 পূর্ণ রাইটিং স্টুডিও →
                </button>
              </div>
            )}
          </Card>

          {/* 2. Side-by-Side Live Research Draft Pad */}
          <Card className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">✍️ সাইড-বাই-সাইড গবেষণা খসড়া</h3>
              <span className="text-[11px] font-semibold text-[#0F5132]">
                {wordCount} / {activeChapter?.minWords ?? 500}–{activeChapter?.maxWords ?? 700} শব্দ
              </span>
            </div>
            {activeChapter?.writingTaskPrompt && (
              <p className="text-xs text-slate-600 bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                <strong>প্রম্পট:</strong> {activeChapter.writingTaskPrompt}
              </p>
            )}
            <textarea
              rows={7}
              value={deskDraft}
              onChange={(e) => handleDraftChange(e.target.value)}
              placeholder="বাম পাশে বই পড়তে পড়তে এখানে আপনার মূল পয়েন্ট, সমালোচনা ও গবেষণাপত্রের খসড়া লিখুন… (স্বয়ংক্রিয়ভাবে সংরক্ষিত হবে)"
              className={`${inputCls} text-sm leading-relaxed`}
            />
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>{savedAtLabel ? `✓ অটো-সেভড (${savedAtLabel})` : "ব্রাউজারে অটো-সেভ সক্রিয়"}</span>
              {!isGuest && onJumpToModule && (
                <button
                  type="button"
                  onClick={() => onJumpToModule("publish")}
                  className="text-[#0F5132] font-bold underline cursor-pointer"
                >
                  AI কোচ ও চূড়ান্ত জমা →
                </button>
              )}
            </div>
          </Card>

          {/* 3a. Page-by-Page Reading Matrix (from Excel Sheet 3) */}
          {activeChapter?.readingMatrix && activeChapter.readingMatrix.length > 0 && (
            <Card className="space-y-2 bg-emerald-50/40 border-emerald-200">
              <h3 className="text-xs font-bold text-emerald-950 uppercase tracking-wide">
                🗺️ পৃষ্ঠাভিত্তিক পাঠ নির্দেশিকা (Reading Matrix)
              </h3>
              <div className="space-y-1.5 text-xs">
                {activeChapter.readingMatrix.map((rm, idx) => (
                  <div key={idx} className="p-2 rounded-lg bg-white border border-emerald-100 space-y-0.5">
                    <div className="flex flex-wrap items-center justify-between gap-1 font-semibold text-slate-900">
                      <span>
                        {rm.seq_no}. {rm.title}
                      </span>
                      <span className="text-[10px] font-mono text-[#0F5132]">
                        {rm.printed_pages} {rm.pdf_pages ? `⇄ ${rm.pdf_pages}` : ""} • {rm.duration_min} মি.
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600">{rm.focus_bn || rm.focus_en}</p>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* 3b. Chapter Flash Notes & Key Terms */}
          {activeChapter && activeChapter.flashNotes.length > 0 && (
            <Card className="space-y-2 bg-amber-50/50 border-amber-200">
              <h3 className="text-xs font-bold text-amber-950 uppercase tracking-wide">
                💡 মূল ধারণা ও পরিভাষা (Flash Notes & Glossary)
              </h3>
              <ul className="space-y-1.5 text-xs text-slate-800 leading-relaxed">
                {activeChapter.flashNotes.map((fn, idx) => (
                  <li key={idx} className="flex gap-2">
                    <span className="font-bold text-amber-700">{idx + 1}.</span>
                    <span>{fn}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {/* 4. Highlight, Sticky Note & APA Citation Saver */}
          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <BookmarkPlus className="w-4 h-4 text-[#0F5132]" /> হাইলাইট, স্টিকি নোট ও APA সাইটেশন
              </h3>
              <button
                type="button"
                onClick={copyApaCitation}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F5132] hover:underline cursor-pointer"
              >
                <Copy className="w-3 h-3" /> Cite APA
              </button>
            </div>

            <form onSubmit={saveHighlight} className="space-y-2.5">
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-[11px] font-semibold text-slate-600">পৃষ্ঠা নং</label>
                  <input
                    type="number"
                    min={1}
                    value={pageNo}
                    onChange={(e) => setPageNo(Number(e.target.value) || 1)}
                    className={inputCls}
                  />
                </div>
                <div className="col-span-2">
                  <label className="text-[11px] font-semibold text-slate-600">দৃশ্যমানতা</label>
                  <select
                    value={visibility}
                    onChange={(e) => setVisibility(e.target.value as "group" | "supervisor" | "private")}
                    className={inputCls}
                  >
                    <option value="group">👥 পুরো স্টাডি সার্কেলে শেয়ার</option>
                    <option value="supervisor">🎓 শুধু মেন্টরের জন্য</option>
                    <option value="private">🔒 ব্যক্তিগত নোট</option>
                  </select>
                </div>
              </div>
              <input
                value={quoteText}
                onChange={(e) => setQuoteText(e.target.value)}
                placeholder="বইয়ের গুরুত্বপূর্ণ লাইন বা উদ্ধৃতি পেস্ট করুন…"
                className={inputCls}
              />
              <textarea
                rows={2}
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder="আপনার বিশ্লেষণ বা প্রশ্ন লিখুন…"
                className={inputCls}
              />
              <Btn type="submit" busy={savingHl} className="w-full justify-center">
                হাইলাইট ও পাঠ-স্ট্রিক সংরক্ষণ করুন
              </Btn>
            </form>

            {chapterHighlights.length > 0 && (
              <div className="pt-3 border-t border-slate-100 space-y-2 max-h-60 overflow-y-auto">
                <p className="text-[11px] font-bold text-slate-500">
                  সার্কেলের সাম্প্রতিক নোট ({chapterHighlights.length})
                </p>
                {chapterHighlights.slice(0, 8).map((hl) => (
                  <div key={hl.id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-100 text-xs space-y-1">
                    <div className="flex justify-between text-[11px] text-slate-500">
                      <span className="font-semibold text-slate-700">{hl.userName}</span>
                      <span>পৃষ্ঠা {hl.pageNo}</span>
                    </div>
                    {hl.highlightedText && (
                      <blockquote className="italic text-slate-700 border-l-2 border-amber-400 pl-2">
                        “{hl.highlightedText}”
                      </blockquote>
                    )}
                    {hl.noteText && <p className="text-slate-800">{hl.noteText}</p>}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
