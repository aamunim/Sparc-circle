"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  BookmarkPlus,
  Copy,
  ExternalLink,
  FileText,
  Headphones,
  List,
  Lock,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Search,
  ShoppingBag,
  StickyNote,
  Timer,
  Type,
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
import {
  Btn,
  Card,
  Drawer,
  Empty,
  PageHeader,
  Pill,
  SectionCard,
  SegmentedPills,
  inputCls,
} from "@/components/ui";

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
  openReaderTick?: number;
  onImmersiveChange?: (immersive: boolean) => void;
  notify: (msg: string, tone?: "ok" | "err") => void;
  onRefresh: () => void;
  onRequireSignIn: () => void;
  onJumpToModule?: (mod: "circle" | "practice" | "publish") => void;
}

const PAPER_STYLES: Record<ReaderPaper, { bg: string; text: string; border: string; label: string }> = {
  white: { bg: "bg-white", text: "text-slate-900", border: "border-slate-200", label: "White Paper" },
  sepia: { bg: "bg-[#FBF3E4]", text: "text-[#3B2F2F]", border: "border-amber-200", label: "Warm Sepia" },
  mint: { bg: "bg-[#ECF7F0]", text: "text-[#143625]", border: "border-emerald-200", label: "Soft Mint" },
  night: { bg: "bg-[#121619]", text: "text-slate-100", border: "border-slate-800", label: "Night OLED" },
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
  openReaderTick,
  onImmersiveChange,
  notify,
  onRefresh,
  onRequireSignIn,
  onJumpToModule,
}: Props) {
  const isBn = lang === "bn";
  const [view, setView] = useState<"catalog" | "reader">("catalog");
  const [readerTab, setReaderTab] = useState<"text" | "pdf">("text");
  const [zenFullScreen, setZenFullScreen] = useState(false);

  // Catalog search & single category filter
  const [bookQuery, setBookQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");

  // Slide-over drawers inside the distraction-free reader
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [comfortOpen, setComfortOpen] = useState(false);

  useEffect(() => {
    if (openReaderTick && openReaderTick > 0) {
      setView("reader");
    }
  }, [openReaderTick]);

  useEffect(() => {
    onImmersiveChange?.(view === "reader");
    return () => onImmersiveChange?.(false);
  }, [view, onImmersiveChange]);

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

  const categories = useMemo(() => {
    const set = new Set<string>();
    books.forEach((b) => {
      if (b.category?.trim()) set.add(b.category.trim());
    });
    return ["all", ...Array.from(set)];
  }, [books]);

  const filteredBooks = useMemo(() => {
    return books.filter((b) => {
      const catOk = selectedCategory === "all" || b.category === selectedCategory;
      const q = bookQuery.trim().toLowerCase();
      const qOk =
        !q ||
        b.title.toLowerCase().includes(q) ||
        b.author.toLowerCase().includes(q) ||
        (b.subtitle ?? "").toLowerCase().includes(q);
      return catOk && qOk;
    });
  }, [books, selectedCategory, bookQuery]);

  // =========================================================================
  // VIEW 1: CLEAN BOOK CATALOG
  // =========================================================================
  if (view === "catalog" || !activeBook) {
    return (
      <div className="max-w-5xl mx-auto space-y-5">
        <PageHeader
          title={isBn ? "পড়ুন — ডিজিটাল লাইব্রেরি" : "Read — Digital Library"}
          subtitle={
            isBn
              ? "প্রতিটি বইয়ের ১ম অধ্যায় সবার জন্য উন্মুক্ত"
              : "Chapter 1 of every book is free to read and listen"
          }
          right={
            activeBook && (
              <Btn onClick={() => setView("reader")}>
                <BookOpen className="w-4 h-4" />
                {isBn ? "পড়া চালিয়ে যান" : "Resume Reading"}
              </Btn>
            )
          }
        />

        {/* Single Search + 1 Category Chip Row */}
        <div className="space-y-3">
          <div className="relative max-w-md">
            <Search className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={bookQuery}
              onChange={(e) => setBookQuery(e.target.value)}
              placeholder={isBn ? "বই বা লেখকের নাম লিখুন…" : "Search books or authors…"}
              className={`${inputCls} pl-9`}
            />
          </div>

          {categories.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
              {categories.map((cat) => {
                const active = selectedCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`shrink-0 px-3 py-1 rounded-full text-xs font-medium border cursor-pointer transition ${
                      active
                        ? "bg-brand text-brand-on border-brand"
                        : "bg-surface text-muted border-line hover:text-ink"
                    }`}
                  >
                    {cat === "all" ? (isBn ? "সব বই" : "All Books") : cat}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {filteredBooks.length === 0 ? (
          <SectionCard>
            <Empty>{isBn ? "কোনো বই খুঁজে পাওয়া যায়নি।" : "No matching books found."}</Empty>
          </SectionCard>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredBooks.map((book) => {
              const chCount = Math.max(book.totalChapters, book.chapters.length, 1);
              return (
                <SectionCard
                  key={book.id}
                  className="flex flex-col justify-between hover:border-brand/40 transition"
                >
                  <div className="space-y-3">
                    <div className="flex items-start gap-3.5">
                      <img
                        src={book.coverUrl}
                        alt={book.title}
                        className="w-20 h-28 rounded-xl object-cover border border-line shadow-sm shrink-0 bg-surface-2"
                      />
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Pill tone="emerald">{book.category || (isBn ? "একাডেমিক" : "Academic")}</Pill>
                          {book.isFirstChapterFree && (
                            <Pill tone="amber">{isBn ? "১ম বই ব্যাচ ফ্রি" : "1st Batch Free"}</Pill>
                          )}
                        </div>
                        <h3 className="text-sm sm:text-base font-semibold text-ink leading-snug line-clamp-2">
                          {book.title}
                        </h3>
                        <p className="text-xs font-medium text-brand truncate">{book.author}</p>
                        <p className="text-[11px] text-muted">
                          {chCount} {isBn ? "অধ্যায়" : "chapters"}
                          {book.physicalPriceBdt > 0 ? ` · ৳${book.physicalPriceBdt} ${isBn ? "প্রিন্ট" : "print"}` : ""}
                        </p>
                      </div>
                    </div>

                    {book.subtitle && (
                      <p className="text-xs text-muted line-clamp-2">{book.subtitle}</p>
                    )}
                  </div>

                  <div className="pt-4 mt-4 border-t border-line flex items-center gap-2">
                    <Btn
                      onClick={() => openBookReader(book, 1)}
                      className="flex-1 justify-center"
                    >
                      <BookOpen className="w-4 h-4" />
                      {isGuest
                        ? isBn
                          ? "১ম অধ্যায় পড়ুন"
                          : "Read Ch. 1 Free"
                        : isBn
                        ? "পড়ুন"
                        : "Open Reader"}
                    </Btn>
                    {!isGuest && onJumpToModule && (
                      <Btn
                        variant="ghost"
                        title={isBn ? "স্টাডি ব্যাচে যুক্ত হোন" : "Join Study Batch"}
                        onClick={() => {
                          onSelectBookId(book.id);
                          onJumpToModule("circle");
                        }}
                      >
                        {isBn ? "ব্যাচ" : "Batch"}
                      </Btn>
                    )}
                    {book.physicalPriceBdt > 0 && (
                      <Btn
                        variant="ghost"
                        title={isBn ? "প্রিন্ট কপি অর্ডার" : "Order print copy"}
                        onClick={() => {
                          if (isGuest) {
                            onRequireSignIn();
                            return;
                          }
                          setOrderBook(book);
                        }}
                      >
                        <ShoppingBag className="w-4 h-4" />
                      </Btn>
                    )}
                  </div>
                </SectionCard>
              );
            })}
          </div>
        )}

        {/* Physical Book Order Modal */}
        {orderBook && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
            <form
              onSubmit={submitBookOrder}
              className="bg-surface text-ink rounded-card max-w-md w-full p-6 space-y-4 shadow-xl border border-line"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-ink">
                    {isBn ? "হার্ডকপি বই অর্ডার / ধার নিন" : "Order or Borrow Print Copy"}
                  </h3>
                  <p className="text-xs text-muted mt-0.5">{orderBook.title}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setOrderBook(null)}
                  className="text-muted hover:text-ink text-sm font-bold px-2 cursor-pointer"
                >
                  ✕
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 bg-surface-2 p-1 rounded-xl text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setOrderMode("purchase")}
                  className={`py-2 rounded-lg cursor-pointer ${
                    orderMode === "purchase" ? "bg-surface text-brand shadow-card" : "text-muted"
                  }`}
                >
                  {isBn ? `স্থায়ী ক্রয় (৳${orderBook.physicalPriceBdt})` : `Buy (৳${orderBook.physicalPriceBdt})`}
                </button>
                <button
                  type="button"
                  onClick={() => setOrderMode("borrow")}
                  className={`py-2 rounded-lg cursor-pointer ${
                    orderMode === "borrow" ? "bg-surface text-brand shadow-card" : "text-muted"
                  }`}
                >
                  {isBn ? `ধার (৳${customization.borrowDepositBdt})` : `Borrow (৳${customization.borrowDepositBdt})`}
                </button>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-ink">
                  {isBn ? "পূর্ণ ডেলিভারি ঠিকানা" : "Delivery Address"}
                </label>
                <textarea
                  required
                  rows={2}
                  value={orderAddress}
                  onChange={(e) => setOrderAddress(e.target.value)}
                  placeholder="House, Road, Thana, District"
                  className={inputCls}
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-ink">
                  {isBn ? "যোগাযোগের মোবাইল নম্বর" : "Phone Number"}
                </label>
                <input
                  required
                  value={orderPhone}
                  onChange={(e) => setOrderPhone(e.target.value)}
                  placeholder="01XXXXXXXXX"
                  className={inputCls}
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-ink">
                  {isBn ? "পেমেন্ট মাধ্যম" : "Payment Method"} (৳{walletBalance})
                </label>
                <select
                  value={orderPayment}
                  onChange={(e) => setOrderPayment(e.target.value as "wallet" | "cod" | "direct_trx")}
                  className={inputCls}
                >
                  <option value="wallet">{isBn ? "ক্রেডিট ওয়ালেট" : "Credit Wallet"}</option>
                  <option value="cod">{isBn ? "ক্যাশ অন ডেলিভারি (COD)" : "Cash on Delivery"}</option>
                  <option value="direct_trx">bKash / Nagad TrxID</option>
                </select>
              </div>

              {orderPayment === "direct_trx" && (
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-ink">
                    TrxID ({customization.bkashNumber})
                  </label>
                  <input
                    required
                    value={orderTrxId}
                    onChange={(e) => setOrderTrxId(e.target.value)}
                    placeholder="BKA8921XYZ"
                    className={inputCls}
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <Btn variant="ghost" onClick={() => setOrderBook(null)}>
                  {isBn ? "বাতিল" : "Cancel"}
                </Btn>
                <Btn type="submit" busy={ordering}>
                  {isBn ? "অর্ডার নিশ্চিত করুন" : "Confirm Order"}
                </Btn>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // VIEW 2: DISTRACTION-FREE SMART READER + FLOATING AUDIO DOCK + DRAWERS
  // =========================================================================
  const paperTheme = PAPER_STYLES[paper];
  const paragraphs = activeChapter ? splitTextIntoParagraphs(activeChapter.fullTextContent) : [];
  const pomoMin = String(Math.floor(pomoSec / 60)).padStart(2, "0");
  const pomoRem = String(pomoSec % 60).padStart(2, "0");

  return (
    <div
      className={
        zenFullScreen
          ? "fixed inset-0 z-50 bg-paper overflow-y-auto px-3 sm:px-6 py-4 space-y-4"
          : "max-w-3xl mx-auto space-y-4 pb-24"
      }
    >
      {/* Compact Slim Reader Top Bar */}
      <div className="sticky top-2 z-20 flex flex-wrap items-center justify-between gap-2 bg-surface/95 backdrop-blur border border-line rounded-card px-3.5 py-2.5 shadow-card">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => {
              setZenFullScreen(false);
              setView("catalog");
            }}
            className="px-2.5 py-1 rounded-full bg-surface-2 hover:bg-brand-soft text-xs font-semibold text-ink cursor-pointer"
          >
            ← {isBn ? "বই" : "Books"}
          </button>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-ink truncate">
              {activeChapter ? `${isBn ? "অধ্যায়" : "Ch."} ${activeChapter.chapterNo}: ${activeChapter.title}` : activeBook.title}
            </p>
            <p className="text-[11px] text-muted truncate">{activeBook.title}</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <SegmentedPills
            size="sm"
            value={readerTab}
            onChange={setReaderTab}
            options={[
              { key: "text", label: isBn ? "পাঠ" : "Text", icon: Headphones },
              { key: "pdf", label: "PDF", icon: FileText },
            ]}
          />
          <button
            type="button"
            onClick={() => setChaptersOpen(true)}
            title={isBn ? "অধ্যায়সমূহ" : "Chapters"}
            className="p-2 rounded-full border border-line bg-surface hover:bg-surface-2 text-ink cursor-pointer"
          >
            <List className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setNotesOpen(true)}
            title={isBn ? "নোট ও ডেস্ক" : "Notes & Desk"}
            className="p-2 rounded-full border border-line bg-surface hover:bg-surface-2 text-ink cursor-pointer"
          >
            <StickyNote className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setComfortOpen(true)}
            title={isBn ? "ফন্ট ও পেপার" : "Aa Display"}
            className="px-2.5 py-1.5 rounded-full border border-line bg-surface hover:bg-surface-2 text-xs font-semibold text-ink cursor-pointer inline-flex items-center gap-1"
          >
            <Type className="w-3.5 h-3.5" /> Aa
          </button>
        </div>
      </div>

      {/* Main Distraction-Free Reading Surface */}
      {readerTab === "text" ? (
        <div
          className={`rounded-card border p-6 sm:p-10 shadow-card transition ${paperTheme.bg} ${paperTheme.text} ${paperTheme.border}`}
        >
          {activeChapter ? (
            <article className="space-y-6">
              <header className="border-b border-current/10 pb-4 space-y-1">
                <span className="text-xs font-medium uppercase tracking-wider opacity-65">
                  {isBn ? "অধ্যায়" : "Chapter"} {activeChapter.chapterNo} ·{" "}
                  {activeChapter.defaultReadingMinutes} min read
                </span>
                <h1 className="text-xl sm:text-2xl font-semibold leading-snug">
                  {activeChapter.title}
                </h1>
              </header>

              {paragraphs.length > 0 ? (
                <div
                  className="space-y-4 font-reader"
                  style={{ fontSize: `${fontSize}px`, lineHeight: 1.85 }}
                >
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
                                    ? "bg-amber-300 text-slate-950 font-semibold"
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
                <div className="py-12 text-center space-y-3 opacity-80">
                  <p className="text-sm">
                    {isBn
                      ? "এই অধ্যায়ে মূল PDF সংযুক্ত রয়েছে।"
                      : "This chapter uses an attached PDF document."}
                  </p>
                  {activePdfUrl && (
                    <Btn onClick={() => setReaderTab("pdf")}>
                      {isBn ? "PDF খুলুন" : "Open Smart PDF"}
                    </Btn>
                  )}
                </div>
              )}

              {activeChapter.learningOutcomes.length > 0 && (
                <div className="mt-6 pt-4 border-t border-current/15 space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wide opacity-70">
                    {isBn ? "এই অধ্যায়ের শিখনফল" : "Learning Outcomes"}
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
            <Empty>{isBn ? "এই বইয়ে এখনো কোনো অধ্যায় যুক্ত হয়নি।" : "No chapters available yet."}</Empty>
          )}
        </div>
      ) : (
        <div
          className={`rounded-card border overflow-hidden shadow-card ${paperTheme.bg} ${paperTheme.border}`}
        >
          <div className="px-4 py-2.5 border-b border-line bg-surface-2 flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-ink">
              {activeChapter?.chapterPdfUrl
                ? `${isBn ? "অধ্যায়" : "Chapter"} ${activeChapter.chapterNo} PDF`
                : isBn
                ? "বইয়ের PDF"
                : "Book PDF"}
            </span>
            {activePdfUrl && (
              <a
                href={activePdfUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-brand hover:underline"
              >
                {isBn ? "বড় করে খুলুন" : "Open full"} <ExternalLink className="w-3.5 h-3.5" />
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
                className="w-full h-[74vh] border-0"
              />
            </div>
          ) : (
            <div className="p-12 text-center space-y-3 text-muted">
              <p className="text-sm">{isBn ? "কোনো PDF পাওয়া যায়নি।" : "No PDF attached for this chapter."}</p>
              <Btn variant="ghost" onClick={() => setReaderTab("text")}>
                {isBn ? "টেক্সট রিডারে ফিরুন" : "Back to Text View"}
              </Btn>
            </div>
          )}
        </div>
      )}

      {/* Guest CTA */}
      {isGuest && (
        <SectionCard className="bg-gold-soft/70 border-gold/30">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-ink">
                {isBn
                  ? "গেস্ট প্রিভিউ মোডে ১ম অধ্যায় পড়ছেন"
                  : "Previewing Chapter 1 in Guest Mode"}
              </p>
              <p className="text-xs text-muted">
                {isBn
                  ? "সব অধ্যায় ও অনুশীলনীর জন্য ফ্রি সাইন-ইন করুন।"
                  : "Sign in free to unlock all chapters, circles & exercises."}
              </p>
            </div>
            <Btn onClick={onRequireSignIn}>{isBn ? "সাইন-ইন করুন" : "Sign In"}</Btn>
          </div>
        </SectionCard>
      )}

      {/* Floating Minimal Emerald Bottom Audio Dock */}
      {activeChapter && (
        <div className="fixed bottom-4 inset-x-4 z-30 pointer-events-none flex justify-center">
          <div className="pointer-events-auto w-full max-w-lg rounded-full bg-brand text-brand-on px-4 py-2 shadow-xl flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setNotesOpen(true)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-white/90 hover:text-white cursor-pointer"
            >
              <StickyNote className="w-4 h-4" />
              <span className="hidden sm:inline">{isBn ? "নোট" : "Notes"}</span>
            </button>

            <div className="flex items-center gap-2.5 flex-1 justify-center">
              <button
                type="button"
                onClick={toggleAudioPlay}
                className="w-8 h-8 rounded-full bg-white text-[#0F5132] flex items-center justify-center shadow-sm cursor-pointer shrink-0"
                aria-label="Play/Pause Audio"
              >
                {playing || ttsSpeaking ? (
                  <Pause className="w-4 h-4" />
                ) : (
                  <Play className="w-4 h-4 ml-0.5" />
                )}
              </button>
              <div className="text-[11px] text-white/90 flex items-center gap-1.5 truncate">
                <Volume2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {activeChapter.audioSummaryUrl
                    ? `${formatTimestampMs(posMs)} / ${formatTimestampMs(
                        durMs || activeChapter.audioDurationSeconds * 1000
                      )}`
                    : isBn
                    ? `অডিও / ভয়েস — অধ্যায় ${activeChapter.chapterNo}`
                    : `Listen — Ch. ${activeChapter.chapterNo}`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const speeds = [0.85, 1, 1.25, 1.5];
                  const next = speeds[(speeds.indexOf(speed) + 1) % speeds.length];
                  setSpeed(next);
                  if (audioRef.current) audioRef.current.playbackRate = next;
                }}
                className="px-2 py-0.5 rounded-full bg-white/15 hover:bg-white/25 text-[11px] font-semibold cursor-pointer shrink-0"
              >
                {speed}x
              </button>
            </div>

            <button
              type="button"
              onClick={() => setChaptersOpen(true)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-white/90 hover:text-white cursor-pointer"
            >
              <List className="w-4 h-4" />
              <span className="hidden sm:inline">{isBn ? "অধ্যায়" : "Chapters"}</span>
            </button>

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
        </div>
      )}

      {/* SLIDE-OVER DRAWER 1: CHAPTERS & 80% COHORT GATE */}
      <Drawer
        open={chaptersOpen}
        onClose={() => setChaptersOpen(false)}
        title={activeBook.title}
        subtitle={
          !isGuest && activeCircleForBook
            ? `${isBn ? "সার্কেল অগ্রগতি" : "Circle Gate"}: ${cohortGate.percent}% / ${cohortGate.thresholdPercent}%`
            : isBn
            ? "অধ্যায় নির্বাচন করুন"
            : "Select chapter"
        }
      >
        <div className="divide-y divide-line">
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
                type="button"
                onClick={() => {
                  if (lockedGuest) {
                    onRequireSignIn();
                    return;
                  }
                  if (lockedCohort) {
                    notify(
                      isBn
                        ? `সার্কেলের ${cohortGate.percent}% রিডিং প্র্যাকটিস হয়েছে। ৮০% পূর্ণ হলে অধ্যায় ${ch.chapterNo} খুলবে।`
                        : `Circle is at ${cohortGate.percent}%. Chapter ${ch.chapterNo} unlocks at 80%.`,
                      "err"
                    );
                    return;
                  }
                  onSelectChapterNo(ch.chapterNo);
                  setChaptersOpen(false);
                }}
                className={`w-full py-3.5 px-2 flex items-center justify-between gap-3 text-left rounded-xl cursor-pointer ${
                  selected ? "bg-brand-soft text-brand font-semibold" : "hover:bg-surface-2"
                }`}
              >
                <div className="min-w-0">
                  <p className="text-sm truncate">
                    {isBn ? "অধ্যায়" : "Chapter"} {ch.chapterNo}: {ch.title}
                  </p>
                  <p className="text-xs text-muted">
                    {ch.defaultReadingMinutes} min · {ch.questions.length} {isBn ? "প্রশ্ন" : "questions"}
                  </p>
                </div>
                {locked ? (
                  <Lock className="w-4 h-4 text-muted shrink-0" />
                ) : selected ? (
                  <Pill tone="emerald">{isBn ? "চলমান" : "Reading"}</Pill>
                ) : null}
              </button>
            );
          })}
        </div>
      </Drawer>

      {/* SLIDE-OVER DRAWER 2: NOTES, WRITING DESK, MATRIX & FLASH NOTES */}
      <Drawer
        open={notesOpen}
        onClose={() => setNotesOpen(false)}
        title={isBn ? "নোট, খসড়া ও সাইটেশন" : "Notes, Study Desk & Citations"}
        subtitle={activeChapter ? `${isBn ? "অধ্যায়" : "Chapter"} ${activeChapter.chapterNo}` : undefined}
        width="max-w-xl"
      >
        <div className="space-y-5">
          {/* Pomodoro Focus Timer */}
          <SectionCard>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-ink inline-flex items-center gap-1.5">
                <Timer className="w-4 h-4 text-brand" />
                {isBn ? "ফোকাস টাইমার" : "Focus Timer"}
              </span>
              <div className="flex items-center gap-2">
                <span className="font-mono text-sm font-bold px-2.5 py-0.5 rounded-full bg-brand-soft text-brand">
                  {pomoMin}:{pomoRem}
                </span>
                <Btn
                  variant={pomoRunning ? "amber" : "primary"}
                  onClick={() => setPomoRunning((r) => !r)}
                >
                  {pomoRunning ? (isBn ? "বিরতি" : "Pause") : isBn ? "শুরু" : "Start"}
                </Btn>
                <button
                  type="button"
                  onClick={() => {
                    setPomoRunning(false);
                    setPomoSec(25 * 60);
                  }}
                  className="text-xs text-muted hover:text-ink cursor-pointer"
                >
                  {isBn ? "রিসেট" : "Reset"}
                </button>
              </div>
            </div>
            {!isGuest && onJumpToModule && (
              <div className="flex gap-2 mt-3 pt-3 border-t border-line">
                <Btn
                  variant="soft"
                  className="flex-1"
                  onClick={() => {
                    setNotesOpen(false);
                    onJumpToModule("practice");
                  }}
                >
                  {isBn ? "অধ্যায়ের অনুশীলনী" : "Chapter Exercise"}
                </Btn>
                <Btn
                  variant="ghost"
                  className="flex-1"
                  onClick={() => {
                    setNotesOpen(false);
                    onJumpToModule("publish");
                  }}
                >
                  {isBn ? "পূর্ণ রাইটিং স্টুডিও" : "Writing Studio"}
                </Btn>
              </div>
            )}
          </SectionCard>

          {/* Draft Pad */}
          <SectionCard
            title={isBn ? "গবেষণা খসড়া" : "Research Draft"}
            right={
              <span className="text-xs text-brand font-medium">
                {wordCount} / {activeChapter?.minWords ?? 500} words
              </span>
            }
          >
            {activeChapter?.writingTaskPrompt && (
              <p className="text-xs text-muted mb-2 bg-surface-2 p-2.5 rounded-xl">
                {activeChapter.writingTaskPrompt}
              </p>
            )}
            <textarea
              rows={5}
              value={deskDraft}
              onChange={(e) => handleDraftChange(e.target.value)}
              placeholder={
                isBn
                  ? "পড়তে পড়তে আপনার মূল পয়েন্ট লিখুন…"
                  : "Capture arguments & synthesis while reading…"
              }
              className={inputCls}
            />
            <p className="text-[11px] text-muted mt-1.5">
              {savedAtLabel ? `✓ Auto-saved (${savedAtLabel})` : "Browser auto-save enabled"}
            </p>
          </SectionCard>

          {/* Reading Matrix & Flash Notes */}
          {activeChapter?.readingMatrix && activeChapter.readingMatrix.length > 0 && (
            <SectionCard title={isBn ? "পাঠ নির্দেশিকা" : "Reading Guide"}>
              <div className="space-y-2 text-xs">
                {activeChapter.readingMatrix.map((rm, idx) => (
                  <div key={idx} className="p-2.5 rounded-xl bg-surface-2 space-y-0.5">
                    <div className="flex justify-between font-medium text-ink">
                      <span>{rm.seq_no}. {rm.title}</span>
                      <span className="font-mono text-brand">{rm.duration_min}m</span>
                    </div>
                    <p className="text-muted">{rm.focus_bn || rm.focus_en}</p>
                  </div>
                ))}
              </div>
            </SectionCard>
          )}

          {activeChapter && activeChapter.flashNotes.length > 0 && (
            <SectionCard title={isBn ? "মূল ধারণা ও পরিভাষা" : "Flash Notes & Glossary"}>
              <ul className="space-y-1.5 text-xs text-ink list-disc pl-4">
                {activeChapter.flashNotes.map((fn, idx) => (
                  <li key={idx}>{fn}</li>
                ))}
              </ul>
            </SectionCard>
          )}

          {/* Highlights & APA Citations */}
          <SectionCard
            title={
              <span className="inline-flex items-center gap-1.5">
                <BookmarkPlus className="w-4 h-4 text-brand" />
                {isBn ? "হাইলাইট ও নোট" : "Highlights & Notes"}
              </span>
            }
            right={
              <button
                type="button"
                onClick={copyApaCitation}
                className="inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline cursor-pointer"
              >
                <Copy className="w-3 h-3" /> Cite APA
              </button>
            }
          >
            <form onSubmit={saveHighlight} className="space-y-2.5">
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="number"
                  min={1}
                  value={pageNo}
                  onChange={(e) => setPageNo(Number(e.target.value) || 1)}
                  className={inputCls}
                  title="Page number"
                />
                <select
                  value={visibility}
                  onChange={(e) => setVisibility(e.target.value as "group" | "supervisor" | "private")}
                  className={`${inputCls} col-span-2`}
                >
                  <option value="group">{isBn ? "সার্কেলে শেয়ার" : "Share with Circle"}</option>
                  <option value="supervisor">{isBn ? "শুধু মেন্টর" : "Mentor Only"}</option>
                  <option value="private">{isBn ? "ব্যক্তিগত" : "Private"}</option>
                </select>
              </div>
              <input
                value={quoteText}
                onChange={(e) => setQuoteText(e.target.value)}
                placeholder={isBn ? "গুরুত্বপূর্ণ উদ্ধৃতি…" : "Quote from book…"}
                className={inputCls}
              />
              <textarea
                rows={2}
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder={isBn ? "আপনার নোট…" : "Your note…"}
                className={inputCls}
              />
              <Btn type="submit" busy={savingHl} className="w-full justify-center">
                {isBn ? "নোট সংরক্ষণ করুন" : "Save Highlight & Log"}
              </Btn>
            </form>

            {chapterHighlights.length > 0 && (
              <div className="pt-4 mt-4 border-t border-line space-y-2">
                {chapterHighlights.slice(0, 8).map((hl) => (
                  <div key={hl.id} className="p-2.5 rounded-xl bg-surface-2 text-xs space-y-1">
                    <div className="flex justify-between text-[11px] text-muted">
                      <span className="font-medium text-ink">{hl.userName}</span>
                      <span>p. {hl.pageNo}</span>
                    </div>
                    {hl.highlightedText && (
                      <blockquote className="italic border-l-2 border-gold pl-2 text-ink/80">
                        “{hl.highlightedText}”
                      </blockquote>
                    )}
                    {hl.noteText && <p className="text-ink">{hl.noteText}</p>}
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        </div>
      </Drawer>

      {/* SLIDE-OVER DRAWER 3: READER COMFORT (Aa) */}
      <Drawer
        open={comfortOpen}
        onClose={() => setComfortOpen(false)}
        title={isBn ? "রিডার ডিসপ্লে (Aa)" : "Reader Display (Aa)"}
      >
        <div className="space-y-5">
          <div className="space-y-2">
            <label className="text-xs font-semibold text-ink block">
              {isBn ? "পেপার থিম" : "Paper Surface"}
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(Object.keys(PAPER_STYLES) as ReaderPaper[]).map((pKey) => (
                <button
                  key={pKey}
                  type="button"
                  onClick={() => onChangePaper(pKey)}
                  className={`px-3 py-2.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                    paper === pKey ? "ring-2 ring-brand border-brand" : "border-line"
                  } ${PAPER_STYLES[pKey].bg} ${PAPER_STYLES[pKey].text}`}
                >
                  {PAPER_STYLES[pKey].label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex justify-between text-xs font-semibold text-ink">
              <span>{isBn ? "ফন্ট সাইজ" : "Font Size"}</span>
              <span>{fontSize}px</span>
            </div>
            <div className="flex items-center gap-3">
              <Btn variant="ghost" onClick={() => onChangeFontSize(Math.max(14, fontSize - 2))}>
                A-
              </Btn>
              <input
                type="range"
                min={14}
                max={26}
                step={1}
                value={fontSize}
                onChange={(e) => onChangeFontSize(Number(e.target.value))}
                className="flex-1 accent-emerald-700"
              />
              <Btn variant="ghost" onClick={() => onChangeFontSize(Math.min(26, fontSize + 2))}>
                A+
              </Btn>
            </div>
          </div>

          <Btn
            variant="soft"
            className="w-full"
            onClick={() => {
              setZenFullScreen((v) => !v);
              setComfortOpen(false);
            }}
          >
            {zenFullScreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            {zenFullScreen
              ? isBn
                ? "ফুল-স্ক্রিন বন্ধ করুন"
                : "Exit Fullscreen"
              : isBn
              ? "ফুল-স্ক্রিন জেন মোড"
              : "Fullscreen Zen Mode"}
          </Btn>
        </div>
      </Drawer>
    </div>
  );
}
