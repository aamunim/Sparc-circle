"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BookPlus, Edit3, FileQuestion, FileSpreadsheet, Headphones, HelpCircle, Layers, Plus, Trash2 } from "lucide-react";
import { friendlyError, server } from "@/lib/server";
import { AI_GENERATOR_PROMPT_BN, parseTemplate, ParsedTemplate, SAMPLE_TEMPLATE_BN } from "@/lib/templateParser";
import {
  buildWordTimestampsFromParagraphAnchors,
  ChapterContentMode,
  findActiveWordIndex,
  formatTimestampMs,
  parseSubtitleToWordTimestamps,
  splitTextIntoParagraphs,
  WordCue,
} from "@/lib/wordSync";
import { Btn, Card, Drawer, Empty, ErrorBox, Loading, Pill, SectionTitle, inputCls } from "@/components/ui";
import { buildFallbackBookCoverDataUri } from "@/lib/webappData";
import ExcelBookImporter from "@/components/tabs/ExcelBookImporter";
import QuizPublishConsoleCard from "@/components/tabs/QuizPublishConsoleCard";
import type { TabProps } from "@/components/SparcAdminPortal";

interface BookRow {
  id: string;
  title: string;
  author: string;
  category: string;
  cover_url?: string | null;
  batch_fee_bdt?: number | null;
  promo_badge_bn?: string | null;
  promo_badge_en?: string | null;
  promo_headline_bn?: string | null;
  promo_headline_en?: string | null;
  total_chapters: number;
  is_first_chapter_free: boolean;
  min_members_default: number;
  physical_price_bdt: number;
  pdf_url: string;
  source_attribution?: string;
}

interface ChapterRow {
  id: string;
  book_id: string;
  chapter_no: number;
  title: string;
  type: string;
  total_pages: number;
  total_marks: number;
  pass_marks: number;
  audio_summary_url: string | null;
  audio_duration_seconds?: number | null;
  content_mode?: ChapterContentMode;
  full_text_content?: string;
  chapter_pdf_url?: string | null;
  word_timestamps?: WordCue[];
  flash_notes?: string[];
  writing_task_prompt?: string;
  writing_min_words?: number;
  writing_max_words?: number;
}

type StudioSubView = "catalog" | "excel_importer" | "new_book" | "chapter_editor" | "quiz_importer";

async function readAudioDurationMs(file: File): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = document.createElement("audio");
    audio.preload = "metadata";
    audio.onloadedmetadata = () => {
      const ms = Number.isFinite(audio.duration) && audio.duration > 0 ? Math.round(audio.duration * 1000) : 180_000;
      URL.revokeObjectURL(url);
      resolve(ms);
    };
    audio.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(180_000);
    };
    audio.src = url;
  });
}

async function uploadStorageFile(bucket: "sparc-books" | "sparc-audio", folder: string, file: File): Promise<string> {
  const sb = server();
  const ts = Date.now();
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const path = `${folder}/${ts}_${Math.floor(Math.random() * 1000)}_${safeName}`;
  const up = await sb.storage.from(bucket).upload(path, file, { upsert: true });
  if (up.error) throw up.error;
  return sb.storage.from(bucket).getPublicUrl(path).data.publicUrl;
}

export default function LibraryTab({ me, notify }: TabProps) {
  const canEdit = me.access === "admin" || me.access === "sparc_rep" || me.access === "supervisor";
  const isAdmin = me.access === "admin";

  const [books, setBooks] = useState<BookRow[]>([]);
  const [chapters, setChapters] = useState<Record<string, ChapterRow[]>>({});
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const [subView, setSubView] = useState<StudioSubView>("catalog");
  const [selectedBookId, setSelectedBookId] = useState<string>("");
  const [selectedChapterNo, setSelectedChapterNo] = useState<number>(1);
  const [editingBook, setEditingBook] = useState<BookRow | null>(null);
  const [guideOpen, setGuideOpen] = useState<boolean>(false);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const sb = server();
      const { data: bs, error: be } = await sb
        .from("books")
        .select("*")
        .order("created_at", { ascending: false });
      if (be) throw be;
      const list = (bs ?? []) as BookRow[];
      setBooks(list);
      if (list.length > 0) {
        setSelectedBookId((prev) => (prev && list.some((b) => b.id === prev) ? prev : list[0].id));
        const { data: chs } = await sb
          .from("chapters")
          .select(
            "id,book_id,chapter_no,title,type,total_pages,total_marks,pass_marks,audio_summary_url,audio_duration_seconds,content_mode,full_text_content,chapter_pdf_url,word_timestamps,flash_notes,writing_task_prompt,writing_min_words,writing_max_words"
          )
          .in("book_id", list.map((b) => b.id))
          .order("chapter_no");
        const grouped: Record<string, ChapterRow[]> = {};
        (chs ?? []).forEach((c) => (grouped[c.book_id] ??= []).push(c as ChapterRow));
        setChapters(grouped);
      } else {
        setChapters({});
      }
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openChapterEditorFor = (bookId: string, chNo: number) => {
    setSelectedBookId(bookId);
    setSelectedChapterNo(chNo);
    setSubView("chapter_editor");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const openQuizImporterFor = (bookId: string, chNo: number) => {
    setSelectedBookId(bookId);
    setSelectedChapterNo(chNo);
    setSubView("quiz_importer");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleDeleteChapter = async (bookId: string, chNo: number) => {
    if (!window.confirm(`আপনি কি নিশ্চিতভাবে অধ্যায় ${chNo} মুছে ফেলতে চান?`)) return;
    try {
      const { error } = await server().rpc("delete_chapter_admin_rpc", {
        p_book_id: bookId,
        p_chapter_no: chNo,
      });
      if (error) throw error;
      notify(`✓ অধ্যায় ${chNo} মুছে ফেলা হয়েছে।`);
      load();
    } catch (e) {
      notify(friendlyError(e), "err");
    }
  };

  const handleDeleteBook = async (book: BookRow) => {
    if (!window.confirm(`সতর্কতা: "${book.title}" বইটি এবং এর সব অধ্যায় ও প্রশ্ন স্থায়ীভাবে মুছে যাবে। নিশ্চিত?`)) return;
    try {
      const { error } = await server().rpc("delete_book_admin_rpc", { p_book_id: book.id });
      if (error) throw error;
      notify(`✓ "${book.title}" বইটি মুছে ফেলা হয়েছে।`);
      load();
    } catch (e) {
      notify(friendlyError(e), "err");
    }
  };

  return (
    <div className="space-y-5">
      <SectionTitle onRefresh={load} loading={loading}>
        📚 পূর্ণাঙ্গ বই ও বহু-অধ্যায় (Multi-Chapter) লাইব্রেরি স্টুডিও ({books.length} টি বই)
      </SectionTitle>

      {/* Clear 5-Mode Studio Sub-Navigation */}
      <div className="bg-white border border-slate-200 rounded-xl p-1.5 flex flex-wrap gap-1.5 shadow-sm">
        <SubNavBtn active={subView === "catalog"} onClick={() => setSubView("catalog")} icon={Layers}>
          বই ও সব অধ্যায় তালিকা ({books.length})
        </SubNavBtn>
        {canEdit && (
          <SubNavBtn active={subView === "excel_importer"} onClick={() => setSubView("excel_importer")} icon={FileSpreadsheet}>
            📊 মাস্টার এক্সেল (.xlsx) ইম্পোর্ট
          </SubNavBtn>
        )}
        {isAdmin && (
          <SubNavBtn active={subView === "new_book"} onClick={() => setSubView("new_book")} icon={BookPlus}>
            + নতুন বই ও একসাথে বহু-অধ্যায় প্রকাশ
          </SubNavBtn>
        )}
        {canEdit && (
          <SubNavBtn active={subView === "chapter_editor"} onClick={() => setSubView("chapter_editor")} icon={Headphones}>
            অধ্যায় আপলোডার (অধ্যায় ১, ২, ৩...N) ও অডিও সিঙ্ক
          </SubNavBtn>
        )}
        {canEdit && (
          <SubNavBtn active={subView === "quiz_importer"} onClick={() => setSubView("quiz_importer")} icon={FileQuestion}>
            কুইজ মোড, পাবলিশ ও প্রশ্ন ইমপোর্ট
          </SubNavBtn>
        )}
        <button
          type="button"
          onClick={() => setGuideOpen(true)}
          className="ml-auto inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-amber-50 border border-amber-200 text-amber-950 hover:bg-amber-100 transition cursor-pointer"
        >
          <HelpCircle className="w-3.5 h-3.5" /> 📘 ৫-ট্যাব স্টুডিও গাইড
        </button>
      </div>

      <Drawer
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        title="📘 লাইব্রেরি স্টুডিওর ৫টি ট্যাব ও গবেষক ভিউ গাইডলাইন"
      >
        <div className="space-y-4 text-xs leading-relaxed text-ink">
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 space-y-1">
            <p className="font-extrabold text-sm">দ্রুত কাজের নিয়ম (৩ মিনিটে নতুন বই প্রকাশ):</p>
            <p>
              • একসাথে পুরো বই, সব অধ্যায় ও প্রশ্ন তুলতে <strong>২ নং ট্যাব (মাস্টার এক্সেল ইম্পোর্ট)</strong> ব্যবহার করুন।<br />
              • আলাদাভাবে কোনো অধ্যায়ের PDF/টেক্সট/অডিও/ফ্ল্যাশ নোট দিতে <strong>৪ নং ট্যাব</strong> এবং প্রশ্নপত্র ও উত্তর লক নিয়ন্ত্রণ করতে <strong>৫ নং ট্যাব</strong> ব্যবহার করুন।
            </p>
          </div>

          <div className="space-y-2.5">
            <h4 className="font-extrabold text-sm text-ink">১. উপরের ৫টি ট্যাবের মূল কাজ</h4>
            <div className="p-3 rounded-xl border border-line bg-surface-2 space-y-1">
              <p className="font-bold">① বই ও সব অধ্যায় তালিকা</p>
              <p className="text-muted">সব প্রকাশিত বই ও অধ্যায়ের তালিকা। এখান থেকেই বই এডিট/ডিলিট অথবা নির্দিষ্ট অধ্যায়ের পাশে <em>কনটেন্ট এডিট</em> বা <em>কুইজ যোগ</em> বাটনে যাওয়া যায়।</p>
            </div>
            <div className="p-3 rounded-xl border border-line bg-surface-2 space-y-1">
              <p className="font-bold">② 📊 মাস্টার এক্সেল (.xlsx) ইম্পোর্ট</p>
              <p className="text-muted">৭-শিটের SPARC Excel ফাইল ও বইয়ের PDF দিলে এক ক্লিকেই বই, সব অধ্যায় (১..N), ফ্ল্যাশ নোট, অনুশীলনী প্রশ্ন ও রাইটিং টাস্ক প্রকাশ হয়ে যায়।</p>
            </div>
            <div className="p-3 rounded-xl border border-line bg-surface-2 space-y-1">
              <p className="font-bold">③ + নতুন বই ও একসাথে বহু-অধ্যায় প্রকাশ (শুধু অ্যাডমিন)</p>
              <p className="text-muted">এক্সেল ছাড়া ম্যানুয়ালি নতুন বইয়ের নাম, লেখক, হার্ডকপি মূল্য, মূল PDF এবং একসাথে একাধিক অধ্যায় তৈরি করার ফর্ম।</p>
            </div>
            <div className="p-3 rounded-xl border border-line bg-surface-2 space-y-1">
              <p className="font-bold">④ 🎧 অধ্যায় আপলোডার (অধ্যায় ১..N) ও অডিও সিঙ্ক</p>
              <p className="text-muted">নির্দিষ্ট অধ্যায়ের কনটেন্ট মোড (শুধু PDF / শুধু টেক্সট / হাইব্রিড), অধ্যায়ের আলাদা PDF, ঐচ্ছিক MP3 অডিও, ফ্ল্যাশ নোট এবং গবেষণা রাইটিং প্রম্পট সেভ করার জায়গা। (MP3 না দিলেও ফোনের অটো ভয়েস রিডার কাজ করে।)</p>
            </div>
            <div className="p-3 rounded-xl border border-line bg-surface-2 space-y-1">
              <p className="font-bold">⑤ ❓ কুইজ মোড, পাবলিশ ও প্রশ্ন ইমপোর্ট</p>
              <p className="text-muted">কুইজের উত্তর চূড়ান্ত সাবমিটের আগে বা মেন্টর পাবলিশ করার আগে লক রাখা, টাইমার ও শাফল সেট করা, লকড উত্তরপত্র ১ ক্লিকে রিলিজ করা এবং টেমপ্লেট থেকে প্রশ্ন ইমপোর্ট করার কনসোল।</p>
            </div>
          </div>

          <div className="space-y-2">
            <h4 className="font-extrabold text-sm text-ink">২. কোথায় কী আপলোড করলে গবেষক অ্যাপের কোথায় দেখবেন?</h4>
            <ul className="list-disc pl-4 space-y-1.5 text-muted">
              <li><strong className="text-ink">বইয়ের নাম, লেখক, মূল্য ও মূল PDF:</strong> গবেষকের <code>Read → Digital Library</code> কার্ডে, <code>Hardcopy</code> অর্ডারে এবং <code>Today</code> ড্যাশবোর্ডে দেখাবে।</li>
              <li><strong className="text-ink">অধ্যায়ের আলাদা PDF / Read-Along টেক্সট:</strong> গবেষক বই খুলে ওই অধ্যায় সিলেক্ট করলে <code>PDF Viewer</code> বা <code>Read-Along Text</code>-এ পড়বেন (সাধারণ গবেষকের কাছে কোনো এডিট বা টেমপ্লেট আপলোড অপশন থাকবে না)।</li>
              <li><strong className="text-ink">MP3 অডিও ও ফ্ল্যাশ নোট:</strong> রিডারের নিচের অডিও প্লেয়ারে এবং <code>Key Flash Notes</code> ও <code>Practice Flashcards</code>-এ দেখাবে।</li>
              <li><strong className="text-ink">রাইটিং টাস্ক প্রম্পট ও শব্দসীমা:</strong> গবেষকের <code>Me → Research Studio</code>-তে অ্যাসাইনমেন্ট হিসেবে যাবে; জমা দিলে অ্যাডমিন প্যানেলের <code>মেন্টর মূল্যায়ন কিউ</code>-তে আসবে।</li>
              <li><strong className="text-ink">কুইজ প্রশ্ন ও উত্তরপত্র লক:</strong> গবেষকের <code>Practice → Reading Practice</code>-এ প্রতিটি প্রশ্ন আলাদাভাবে সাবমিট করা যাবে এবং চূড়ান্ত জমা/পাবলিশের আগে সঠিক উত্তর সম্পূর্ণ গোপন থাকবে।</li>
            </ul>
          </div>
        </div>
      </Drawer>

      <ErrorBox message={err} />

      {/* =====================================================================
          SUB-VIEW 0: 7-SHEET MASTER EXCEL (.XLSX) BOOK IMPORTER
      ===================================================================== */}
      {subView === "excel_importer" && canEdit && (
        <ExcelBookImporter
          existingBooks={books}
          notify={notify}
          onImported={(bookId) => {
            load().then(() => {
              if (bookId) setSelectedBookId(bookId);
              setSubView("catalog");
            });
          }}
        />
      )}

      {/* =====================================================================
          SUB-VIEW 1: NEW BOOK + MULTI-CHAPTER PUBLISHER
      ===================================================================== */}
      {subView === "new_book" && isAdmin && (
        <MultiChapterBookPublisher
          notify={notify}
          onPublished={(newBookId) => {
            load().then(() => {
              if (newBookId) setSelectedBookId(newBookId);
              setSubView("catalog");
            });
          }}
        />
      )}

      {/* =====================================================================
          SUB-VIEW 2: UNIFIED CHAPTER 1..N UPLOADER & READ-ALONG STUDIO
      ===================================================================== */}
      {subView === "chapter_editor" && canEdit && (
        books.length === 0 ? (
          <Card className="text-center py-8 space-y-3">
            <p className="text-sm text-slate-600">অধ্যায় যোগ করার আগে প্রথমে অন্তত একটি বই তৈরি করুন।</p>
            {isAdmin && (
              <Btn onClick={() => setSubView("new_book")}>+ প্রথম বইটি তৈরি করুন</Btn>
            )}
          </Card>
        ) : (
          <MultiChapterStudio
            books={books}
            chaptersByBook={chapters}
            selectedBookId={selectedBookId}
            selectedChapterNo={selectedChapterNo}
            onSelectBook={(id) => {
              setSelectedBookId(id);
              setSelectedChapterNo(1);
            }}
            onSelectChapterNo={setSelectedChapterNo}
            notify={notify}
            onSaved={load}
          />
        )
      )}

      {/* =====================================================================
          SUB-VIEW 3: CHAPTER QUIZ MODE, PUBLISH CONSOLE & TEMPLATE IMPORTER
      ===================================================================== */}
      {subView === "quiz_importer" && canEdit && (
        books.length === 0 ? (
          <Card className="text-center py-8 space-y-3">
            <p className="text-sm text-slate-600">প্রশ্নপত্র ইমপোর্ট করার আগে প্রথমে একটি বই প্রকাশ করুন।</p>
            {isAdmin && <Btn onClick={() => setSubView("new_book")}>+ নতুন বই তৈরি করুন</Btn>}
          </Card>
        ) : (
          <div className="space-y-4">
            <QuizPublishConsoleCard notify={notify} onChanged={load} />
            <TemplateImporter
              books={books}
              chaptersByBook={chapters}
              initialBookId={selectedBookId}
              initialChapterNo={selectedChapterNo}
              notify={notify}
              onImported={load}
            />
          </div>
        )
      )}

      {/* =====================================================================
          SUB-VIEW 4: CATALOG OF ALL BOOKS & CHAPTERS WITH +ADD / EDIT / DELETE
      ===================================================================== */}
      {subView === "catalog" && (
        <>
          {loading && books.length === 0 && <Loading />}
          {!loading && books.length === 0 && (
            <Card className="text-center py-10 space-y-3">
              <p className="text-sm font-semibold text-slate-700">লাইব্রেরিতে এখনো কোনো বই যোগ করা হয়নি।</p>
              <p className="text-xs text-slate-500">
                একসাথে ১ম, ২য়, ৩য়... যেকোনো সংখ্যক অধ্যায়সহ নতুন বই যোগ করতে নিচের বাটনে ক্লিক করুন:
              </p>
              {isAdmin && (
                <Btn onClick={() => setSubView("new_book")} className="px-5 py-2.5 text-sm">
                  + প্রথম বই ও অধ্যায়সমূহ আপলোড করুন
                </Btn>
              )}
            </Card>
          )}

          <div className="space-y-4">
            {books.map((b, bIdx) => {
              const bookChs = chapters[b.id] ?? [];
              const nextChapterNo = bookChs.reduce((mx, c) => Math.max(mx, c.chapter_no), 0) + 1;
              const rawCover = (b.cover_url ?? "").trim();
              const coverSrc =
                rawCover && !rawCover.includes("storage.sparc.org.bd")
                  ? rawCover
                  : buildFallbackBookCoverDataUri(b.title, b.author, bIdx);

              return (
                <Card key={b.id} className="space-y-3">
                  <div className="flex flex-wrap justify-between items-start gap-3">
                    <div className="flex items-start gap-3.5 min-w-0">
                      <img
                        src={coverSrc}
                        alt={b.title}
                        className="w-16 h-24 rounded-xl object-cover border border-slate-200 shadow-xs shrink-0 bg-slate-100"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-bold text-base text-slate-900">{b.title}</h3>
                          {b.is_first_chapter_free && <Pill tone="green">১ম অধ্যায় ফ্রি</Pill>}
                          <Pill tone="blue">মোট {bookChs.length || b.total_chapters} টি অধ্যায়</Pill>
                          <Pill tone="amber">২য়+ ব্যাচ ফি: ৳{Number(b.batch_fee_bdt ?? 250).toFixed(0)}</Pill>
                        </div>
                        <p className="text-xs text-slate-600 mt-0.5">
                          লেখক: {b.author} • ক্যাটাগরি: {b.category} • হার্ডকপি: ৳{Number(b.physical_price_bdt).toFixed(0)} • ন্যূনতম সদস্য: {b.min_members_default}
                        </p>
                        {b.source_attribution && (
                          <p className="text-[11px] text-slate-500 mt-0.5">সূত্র/অনুমতি: {b.source_attribution}</p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {b.pdf_url && (
                        <a
                          href={b.pdf_url}
                          target="_blank"
                          rel="noreferrer"
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-[#0F5132]"
                        >
                          📄 মূল বই PDF
                        </a>
                      )}
                      {canEdit && (
                        <Btn onClick={() => openChapterEditorFor(b.id, nextChapterNo)}>
                          <Plus className="w-3.5 h-3.5" /> অধ্যায় {nextChapterNo} যোগ করুন
                        </Btn>
                      )}
                      {isAdmin && (
                        <>
                          <Btn variant="ghost" onClick={() => setEditingBook(b)}>
                            <Edit3 className="w-3.5 h-3.5" /> বই এডিট
                          </Btn>
                          <Btn variant="danger" onClick={() => handleDeleteBook(b)}>
                            <Trash2 className="w-3.5 h-3.5" />
                          </Btn>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Chapter List inside Book Card */}
                  <div className="space-y-1.5 pt-1">
                    {bookChs.map((ch) => {
                      const mode = ch.content_mode ?? "pdf";
                      const wordCount = (ch.full_text_content ?? "").trim().split(/\s+/).filter(Boolean).length;
                      const cueCount = Array.isArray(ch.word_timestamps) ? ch.word_timestamps.length : 0;
                      const hasChPdf = Boolean(ch.chapter_pdf_url?.trim());

                      return (
                        <div
                          key={ch.id}
                          className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 flex flex-wrap justify-between items-center text-xs gap-2"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-slate-900">
                              অধ্যায় {ch.chapter_no}: {ch.title}
                            </span>
                            <span className="text-slate-500">({ch.total_pages} পৃষ্ঠা • {ch.total_marks} নম্বর)</span>
                            {mode === "text" && <Pill tone="green">📝 টেক্সট ({wordCount} শব্দ)</Pill>}
                            {mode === "hybrid" && <Pill tone="blue">📚 হাইব্রিড ({wordCount} শব্দ + PDF)</Pill>}
                            {mode === "pdf" && <Pill tone="slate">📄 PDF মোড</Pill>}
                            {hasChPdf && (
                              <a href={ch.chapter_pdf_url!} target="_blank" rel="noreferrer" className="underline text-sky-800 font-semibold">
                                অধ্যায় PDF ↗
                              </a>
                            )}
                            {ch.audio_summary_url && (
                              <a href={ch.audio_summary_url} target="_blank" rel="noreferrer" className="underline text-amber-800 font-semibold">
                                🎧 MP3 ↗
                              </a>
                            )}
                            {cueCount > 0 && <Pill tone="amber">⏱️ {cueCount} শব্দ সিঙ্কড</Pill>}
                          </div>

                          {canEdit && (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openChapterEditorFor(b.id, ch.chapter_no)}
                                className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 hover:bg-emerald-50 text-[#0F5132] font-semibold"
                              >
                                ✏️ কনটেন্ট / অডিও এডিট
                              </button>
                              <button
                                type="button"
                                onClick={() => openQuizImporterFor(b.id, ch.chapter_no)}
                                className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 hover:bg-amber-100 text-amber-950 font-semibold"
                              >
                                📝 কুইজ যোগ
                              </button>
                              {isAdmin && bookChs.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteChapter(b.id, ch.chapter_no)}
                                  title="অধ্যায় মুছুন"
                                  className="p-1.5 rounded-lg border border-red-200 hover:bg-red-50 text-red-600"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </Card>
              );
            })}
          </div>
        </>
      )}

      {/* Edit Book Metadata Modal */}
      {editingBook && (
        <EditBookModal
          book={editingBook}
          notify={notify}
          onClose={() => setEditingBook(null)}
          onSaved={() => {
            setEditingBook(null);
            load();
          }}
        />
      )}
    </div>
  );
}

function SubNavBtn({
  active,
  onClick,
  icon: Icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ElementType;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition ${
        active ? "bg-[#0F5132] text-white shadow-sm" : "text-slate-700 hover:bg-slate-100"
      }`}
    >
      <Icon className="w-3.5 h-3.5" />
      {children}
    </button>
  );
}

/* ============================================================================
   1. MULTI-CHAPTER NEW BOOK PUBLISHER (Add Ch 1, 2, 3... all at once or later!)
============================================================================ */
interface DraftChapterInput {
  chapterNo: number;
  title: string;
  type: "standard" | "long";
  contentMode: ChapterContentMode;
  text: string;
  pages: number;
  chapterPdfFile: File | null;
  audioFile: File | null;
  writingPrompt: string;
}

function createDraftChapter(no: number): DraftChapterInput {
  return {
    chapterNo: no,
    title: no === 1 ? "অধ্যায় ১: সূচনা ও মূল ধারণা" : `অধ্যায় ${no}`,
    type: "standard",
    contentMode: "text",
    text: "",
    pages: 12,
    chapterPdfFile: null,
    audioFile: null,
    writingPrompt: "এই অধ্যায়ের আলোকে ৫০০–৭০০ শব্দে আপনার বিশ্লেষণমূলক গবেষণা অনুচ্ছেদ লিখুন।",
  };
}

function MultiChapterBookPublisher({
  notify,
  onPublished,
}: {
  notify: TabProps["notify"];
  onPublished: (newBookId?: string) => void;
}) {
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [category, setCategory] = useState("Research & Pedagogy");
  const [price, setPrice] = useState(0);
  const [firstChapterFree, setFirstChapterFree] = useState(true);
  const [minMembers, setMinMembers] = useState(10);
  const [attribution, setAttribution] = useState("");
  const [permitted, setPermitted] = useState(true);
  const [masterPdfFile, setMasterPdfFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [draftChapters, setDraftChapters] = useState<DraftChapterInput[]>([createDraftChapter(1)]);
  const [busy, setBusy] = useState(false);
  const [progressMsg, setProgressMsg] = useState<string | null>(null);

  const updateDraft = (idx: number, patch: Partial<DraftChapterInput>) => {
    setDraftChapters((prev) => prev.map((c, i) => (i === idx ? { ...c, ...patch } : c)));
  };

  const addAnotherChapter = () => {
    setDraftChapters((prev) => [...prev, createDraftChapter(prev.length + 1)]);
  };

  const removeDraftChapter = (idx: number) => {
    if (draftChapters.length <= 1) return;
    setDraftChapters((prev) =>
      prev.filter((_, i) => i !== idx).map((c, newIdx) => ({ ...c, chapterNo: newIdx + 1 }))
    );
  };

  const publishAll = async (e: React.FormEvent) => {
    e.preventDefault();
    const effectiveTitle =
      title.trim() ||
      (masterPdfFile ? masterPdfFile.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").trim() : "");
    if (!effectiveTitle) {
      notify("বইয়ের শিরোনাম লিখুন।", "err");
      return;
    }
    if (!permitted) {
      notify("কপিরাইট/ওপেন-অ্যাক্সেস অনুমতি নিশ্চিত করুন।", "err");
      return;
    }

    const ch1 = draftChapters[0];
    const ch1Words = ch1.text.trim().split(/\s+/).filter(Boolean).length;
    const hasAnyPdf = Boolean(masterPdfFile || ch1.chapterPdfFile);
    const effectiveCh1Mode: ChapterContentMode =
      ch1Words < 5 && hasAnyPdf ? "pdf" : ch1.contentMode;

    if ((effectiveCh1Mode === "text" || effectiveCh1Mode === "hybrid") && ch1Words < 5 && !hasAnyPdf) {
      notify("সম্পূর্ণ বইয়ের PDF নির্বাচন করুন অথবা অধ্যায় ১-এর টেক্সট দিন।", "err");
      return;
    }

    setBusy(true);
    try {
      const sb = server();
      let masterPdfUrl = "";
      if (masterPdfFile) {
        setProgressMsg("মূল বইয়ের PDF আপলোড হচ্ছে…");
        masterPdfUrl = await uploadStorageFile("sparc-books", "pdfs", masterPdfFile);
      }
      let uploadedCoverUrl: string | null = null;
      if (coverFile) {
        setProgressMsg("বইয়ের কভার ছবি আপলোড হচ্ছে…");
        uploadedCoverUrl = await uploadStorageFile("sparc-books", "covers", coverFile);
      }

      // Upload Ch 1 files
      let ch1PdfUrl = "";
      if (ch1.chapterPdfFile) {
        setProgressMsg("অধ্যায় ১-এর PDF আপলোড হচ্ছে…");
        ch1PdfUrl = await uploadStorageFile("sparc-books", "chapter_pdfs", ch1.chapterPdfFile);
      }
      let ch1AudioUrl = "";
      let ch1DurMs = Math.max(ch1Words * 420, 30_000);
      if (ch1.audioFile) {
        setProgressMsg("অধ্যায় ১-এর অডিও আপলোড হচ্ছে…");
        ch1DurMs = await readAudioDurationMs(ch1.audioFile);
        ch1AudioUrl = await uploadStorageFile("sparc-audio", "summaries", ch1.audioFile);
      }
      const ch1Cues =
        ch1.text.trim().length > 0 ? buildWordTimestampsFromParagraphAnchors(ch1.text, {}, ch1DurMs) : [];

      setProgressMsg("বই ও অধ্যায় ১ সার্ভারে সেভ হচ্ছে…");
      const { data: pubRes, error: pubErr } = await sb.rpc("publish_book_with_text_or_pdf_rpc", {
        p_title: effectiveTitle,
        p_author: author.trim() || "SPARC Academic Press",
        p_category: category.trim() || "Research & Pedagogy",
        p_price_bdt: price,
        p_chapter_title: ch1.title.trim() || "অধ্যায় ১",
        p_total_pages: ch1Words > 0 ? Math.max(Math.ceil(ch1Words / 250), 1) : ch1.pages,
        p_content_mode: effectiveCh1Mode,
        p_full_text_content: ch1.text.trim(),
        p_word_timestamps: ch1Cues,
        p_pdf_url: masterPdfUrl || ch1PdfUrl,
        p_audio_url: ch1AudioUrl || null,
        p_audio_duration_seconds: Math.max(Math.round(ch1DurMs / 1000), 10),
        p_source_attribution: attribution.trim(),
        p_permission_declared: permitted,
      });
      if (pubErr) throw pubErr;

      const bookId = (pubRes as { book_id?: string })?.book_id;
      if (!bookId) throw new Error("বইয়ের আইডি পাওয়া যায়নি।");

      await sb.rpc("update_book_metadata_admin_rpc", {
        p_book_id: bookId,
        p_title: effectiveTitle,
        p_author: author.trim() || "SPARC Academic Press",
        p_category: category.trim() || "Research & Pedagogy",
        p_price_bdt: price,
        p_is_first_chapter_free: firstChapterFree,
        p_min_members: minMembers,
        p_pdf_url: masterPdfUrl || ch1PdfUrl || null,
        p_source_attribution: attribution.trim(),
      });

      if (uploadedCoverUrl) {
        await sb.rpc("update_book_cover_and_promo_rpc", {
          p_book_id: bookId,
          p_cover_url: uploadedCoverUrl,
          p_batch_fee_bdt: 250,
          p_is_free_batch_eligible: true,
          p_promo_badge_bn: "🔥 নতুন ব্যাচে ভর্তি চলছে",
          p_promo_badge_en: "🔥 New Batch Enrolling",
          p_promo_headline_bn: `“${effectiveTitle}” বইয়ের স্টাডি সার্কেল ব্যাচে যুক্ত হোন।`,
          p_promo_headline_en: null,
        });
      }

      if (ch1PdfUrl || ch1.type === "long" || ch1.writingPrompt.trim()) {
        await sb.rpc("upsert_full_chapter_admin_rpc", {
          p_book_id: bookId,
          p_chapter_no: 1,
          p_title: ch1.title.trim() || "অধ্যায় ১",
          p_type: ch1.type,
          p_content_mode: effectiveCh1Mode,
          p_full_text_content: ch1.text.trim(),
          p_chapter_pdf_url: ch1PdfUrl,
          p_total_pages: ch1Words > 0 ? Math.max(Math.ceil(ch1Words / 250), 1) : ch1.pages,
          p_audio_url: ch1AudioUrl || null,
          p_audio_duration_seconds: Math.max(Math.round(ch1DurMs / 1000), 10),
          p_word_timestamps: ch1Cues,
          p_writing_prompt: ch1.writingPrompt.trim(),
        });
      }

      // Publish Chapters 2 .. N sequentially!
      for (let i = 1; i < draftChapters.length; i++) {
        const ch = draftChapters[i];
        setProgressMsg(`অধ্যায় ${ch.chapterNo} আপলোড হচ্ছে (${i + 1}/${draftChapters.length})…`);
        const wCount = ch.text.trim().split(/\s+/).filter(Boolean).length;
        let cPdfUrl = "";
        if (ch.chapterPdfFile) {
          cPdfUrl = await uploadStorageFile("sparc-books", "chapter_pdfs", ch.chapterPdfFile);
        }
        let cAudioUrl = "";
        let cDurMs = Math.max(wCount * 420, 30_000);
        if (ch.audioFile) {
          cDurMs = await readAudioDurationMs(ch.audioFile);
          cAudioUrl = await uploadStorageFile("sparc-audio", "summaries", ch.audioFile);
        }
        const cCues =
          ch.text.trim().length > 0 ? buildWordTimestampsFromParagraphAnchors(ch.text, {}, cDurMs) : [];
        const effMode: ChapterContentMode =
          wCount < 5 && (masterPdfUrl || cPdfUrl) ? "pdf" : ch.contentMode;

        const { error: chErr } = await sb.rpc("upsert_full_chapter_admin_rpc", {
          p_book_id: bookId,
          p_chapter_no: ch.chapterNo,
          p_title: ch.title.trim() || `অধ্যায় ${ch.chapterNo}`,
          p_type: ch.type,
          p_content_mode: effMode,
          p_full_text_content: ch.text.trim(),
          p_chapter_pdf_url: cPdfUrl,
          p_total_pages: wCount > 0 ? Math.max(Math.ceil(wCount / 250), 1) : ch.pages,
          p_audio_url: cAudioUrl || null,
          p_audio_duration_seconds: Math.max(Math.round(cDurMs / 1000), 10),
          p_word_timestamps: cCues,
          p_writing_prompt: ch.writingPrompt.trim(),
        });
        if (chErr) throw chErr;
      }

      notify(`✓ "${effectiveTitle}" বইটি মোট ${draftChapters.length} টি অধ্যায়সহ সফলভাবে সেভ ও প্রকাশিত হয়েছে!`);
      onPublished(bookId);
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setBusy(false);
      setProgressMsg(null);
    }
  };

  return (
    <Card>
      <form onSubmit={publishAll} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[#0F5132]">
              ☁️ নতুন বই ও বহু-অধ্যায় প্রকাশ ফর্ম (অধ্যায় ১, ২, ৩... একসাথে বা ধাপে ধাপে)
            </h3>
            <p className="text-xs text-slate-600">
              নিচে বইয়ের মূল তথ্য ও PDF/কভার ছবি দিয়ে ডান পাশের বা নিচের <strong>“💾 বই সেভ ও প্রকাশ করুন”</strong> বাটনে ক্লিক করুন।
            </p>
          </div>
          <Btn type="submit" busy={busy} className="px-5 py-2.5 text-sm font-extrabold shadow">
            💾 বই সেভ ও প্রকাশ করুন
          </Btn>
        </div>

        {/* Book-Level Info */}
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="text-xs font-bold text-slate-800 uppercase">১. বইয়ের মূল তথ্য</div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="md:col-span-2">
              <label className="text-xs font-semibold">বই / প্রবন্ধের শিরোনাম *</label>
              <input value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="যেমন: Doctoral Proposal Writing" className={inputCls} />
            </div>
            <div>
              <label className="text-xs font-semibold">লেখকের নাম</label>
              <input value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="যেমন: Peter Samuels" className={inputCls} />
            </div>
            <div>
              <label className="text-xs font-semibold">ক্যাটাগরি</label>
              <input value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className="text-xs font-semibold">প্রিন্টেড হার্ডকপি মূল্য (৳, ফ্রি হলে ০)</label>
              <input type="number" min={0} value={price} onChange={(e) => setPrice(Number(e.target.value) || 0)} className={inputCls} />
            </div>
            <div>
              <label className="text-xs font-semibold">সার্কেলের ন্যূনতম সদস্যসংখ্যা</label>
              <input type="number" min={2} value={minMembers} onChange={(e) => setMinMembers(Math.max(2, Number(e.target.value) || 10))} className={inputCls} />
            </div>
            <div>
              <label className="block border border-dashed border-emerald-700 bg-white rounded-lg p-2.5 text-xs cursor-pointer">
                <span className="font-semibold text-[#0F5132]">🖼️ বইয়ের কভার ছবি (ঐচ্ছিক থাম্বনেইল):</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => setCoverFile(e.target.files?.[0] ?? null)}
                  className="mt-1 block w-full text-xs"
                />
              </label>
            </div>
            <div>
              <label className="block border border-dashed border-emerald-700 bg-white rounded-lg p-2.5 text-xs cursor-pointer">
                <span className="font-semibold text-[#0F5132]">📄 সম্পূর্ণ বইয়ের একক PDF ফাইল (ঐচ্ছিক):</span>
                <input
                  type="file"
                  accept="application/pdf"
                  onChange={(e) => {
                    const f = e.target.files?.[0] ?? null;
                    setMasterPdfFile(f);
                    if (f && !title.trim()) {
                      setTitle(f.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").trim());
                    }
                  }}
                  className="mt-1 block w-full text-xs"
                />
              </label>
            </div>
            <div className="md:col-span-2">
              <input value={attribution} onChange={(e) => setAttribution(e.target.value)} placeholder="সূত্র / লাইসেন্স / লেখকের অনুমতি নোট (ঐচ্ছিক)" className={inputCls} />
            </div>
          </div>
          <div className="flex flex-wrap gap-6 text-xs pt-1">
            <label className="flex items-center gap-2 font-semibold cursor-pointer">
              <input type="checkbox" checked={firstChapterFree} onChange={(e) => setFirstChapterFree(e.target.checked)} />
              ১ম অধ্যায় সবাইকে ফ্রি পড়তে দিন
            </label>
            <label className="flex items-center gap-2 font-semibold cursor-pointer">
              <input type="checkbox" checked={permitted} onChange={(e) => setPermitted(e.target.checked)} />
              কপিরাইট / ওপেন-অ্যাক্সেস অনুমতি নিশ্চিত করা হয়েছে *
            </label>
          </div>
        </div>

        {/* Dynamic Multi-Chapter List */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-800 uppercase">
              ২. অধ্যায়সমূহ ({draftChapters.length} টি অধ্যায় প্রস্তুত)
            </span>
            <Btn variant="amber" onClick={addAnotherChapter}>
              <Plus className="w-3.5 h-3.5" /> আরেকটি অধ্যায় যোগ করুন (অধ্যায় {draftChapters.length + 1})
            </Btn>
          </div>

          {draftChapters.map((ch, idx) => {
            const wCount = ch.text.trim().split(/\s+/).filter(Boolean).length;
            return (
              <div key={idx} className="border-2 border-emerald-800/20 bg-emerald-50/30 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-1 rounded-lg bg-[#0F5132] text-white text-xs font-bold">
                      অধ্যায় {ch.chapterNo}
                    </span>
                    <select
                      value={ch.contentMode}
                      onChange={(e) => updateDraft(idx, { contentMode: e.target.value as ChapterContentMode })}
                      className="border border-slate-300 rounded-lg px-2.5 py-1 text-xs bg-white font-semibold"
                    >
                      <option value="text">📝 সরাসরি টেক্সট</option>
                      <option value="pdf">📄 শুধু PDF</option>
                      <option value="hybrid">📚 টেক্সট + PDF</option>
                    </select>
                    <select
                      value={ch.type}
                      onChange={(e) => updateDraft(idx, { type: e.target.value as "standard" | "long" })}
                      className="border border-slate-300 rounded-lg px-2.5 py-1 text-xs bg-white"
                    >
                      <option value="standard">Standard (৫২ নম্বর)</option>
                      <option value="long">Long (৬১ নম্বর)</option>
                    </select>
                  </div>

                  {draftChapters.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeDraftChapter(idx)}
                      className="text-xs text-red-600 hover:underline font-semibold inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> সরান
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                  <div className="md:col-span-2">
                    <input
                      value={ch.title}
                      onChange={(e) => updateDraft(idx, { title: e.target.value })}
                      placeholder={`অধ্যায় ${ch.chapterNo}-এর শিরোনাম`}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <input
                      type="number"
                      min={1}
                      value={ch.pages}
                      onChange={(e) => updateDraft(idx, { pages: Math.max(1, Number(e.target.value) || 1) })}
                      placeholder="পৃষ্ঠা সংখ্যা"
                      className={inputCls}
                    />
                  </div>
                </div>

                {(ch.contentMode === "text" || ch.contentMode === "hybrid") && (
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-semibold text-[#0F5132]">পাঠ্য ({wCount} শব্দ)</span>
                      <label className="underline cursor-pointer text-[#0F5132] font-semibold">
                        📂 .txt / .md ফাইল নিন
                        <input
                          type="file"
                          accept=".txt,.md,text/plain"
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            if (f) updateDraft(idx, { text: await f.text() });
                          }}
                          className="hidden"
                        />
                      </label>
                    </div>
                    <textarea
                      rows={4}
                      value={ch.text}
                      onChange={(e) => updateDraft(idx, { text: e.target.value })}
                      placeholder={`অধ্যায় ${ch.chapterNo}-এর সম্পূর্ণ টেক্সট পেস্ট করুন...`}
                      className={`${inputCls} text-xs bg-white`}
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                  {(ch.contentMode === "pdf" || ch.contentMode === "hybrid") && (
                    <label className="border border-dashed border-sky-700 bg-white rounded-lg p-2 cursor-pointer">
                      📄 অধ্যায় {ch.chapterNo}-এর আলাদা PDF ফাইল (ঐচ্ছিক, মূল বইয়ের PDF না থাকলে দিন)
                      <input
                        type="file"
                        accept="application/pdf"
                        onChange={(e) => updateDraft(idx, { chapterPdfFile: e.target.files?.[0] ?? null })}
                        className="mt-1 block w-full text-[11px]"
                      />
                    </label>
                  )}
                  <label className="border border-dashed border-amber-700 bg-white rounded-lg p-2 cursor-pointer">
                    🎧 অধ্যায় {ch.chapterNo}-এর অডিও MP3/WAV (ঐচ্ছিক)
                    <input
                      type="file"
                      accept="audio/*"
                      onChange={(e) => updateDraft(idx, { audioFile: e.target.files?.[0] ?? null })}
                      className="mt-1 block w-full text-[11px]"
                    />
                  </label>
                </div>
              </div>
            );
          })}

          <button
            type="button"
            onClick={addAnotherChapter}
            className="w-full py-2.5 rounded-xl border-2 border-dashed border-emerald-700/50 hover:bg-emerald-50 text-[#0F5132] text-xs font-bold transition"
          >
            + আরেকটি অধ্যায় যোগ করুন (অধ্যায় {draftChapters.length + 1})
          </button>
        </div>

        {progressMsg && (
          <div className="bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-xs font-semibold text-amber-950">
            ⏳ {progressMsg}
          </div>
        )}

        <Btn type="submit" busy={busy} className="w-full py-2.5 text-sm">
          ☁️ বই এবং সব ({draftChapters.length} টি) অধ্যায় একসাথে সার্ভারে প্রকাশ করুন
        </Btn>
      </form>
    </Card>
  );
}

/* ============================================================================
   2. UNIFIED CHAPTER 1..N UPLOADER & READ-ALONG STUDIO
============================================================================ */
function MultiChapterStudio({
  books,
  chaptersByBook,
  selectedBookId,
  selectedChapterNo,
  onSelectBook,
  onSelectChapterNo,
  notify,
  onSaved,
}: {
  books: BookRow[];
  chaptersByBook: Record<string, ChapterRow[]>;
  selectedBookId: string;
  selectedChapterNo: number;
  onSelectBook: (id: string) => void;
  onSelectChapterNo: (no: number) => void;
  notify: TabProps["notify"];
  onSaved: () => void;
}) {
  const bookId = selectedBookId || books[0]?.id || "";
  const bookChs = useMemo(() => chaptersByBook[bookId] ?? [], [chaptersByBook, bookId]);
  const nextNewChNo = useMemo(
    () => bookChs.reduce((mx, c) => Math.max(mx, c.chapter_no), 0) + 1,
    [bookChs]
  );

  const [chapterTitle, setChapterTitle] = useState("");
  const [chapterType, setChapterType] = useState<"standard" | "long">("standard");
  const [contentMode, setContentMode] = useState<ChapterContentMode>("text");
  const [totalPages, setTotalPages] = useState(12);
  const [text, setText] = useState("");
  const [chapterPdfUrl, setChapterPdfUrl] = useState("");
  const [chapterPdfFile, setChapterPdfFile] = useState<File | null>(null);
  const [audioUrl, setAudioUrl] = useState("");
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [localPreviewUrl, setLocalPreviewUrl] = useState<string | null>(null);
  const [durationMs, setDurationMs] = useState(180_000);
  const [currentMs, setCurrentMs] = useState(0);
  const [anchorsMs, setAnchorsMs] = useState<Record<number, number>>({});
  const [importedCues, setImportedCues] = useState<WordCue[] | null>(null);
  const [flashNotesText, setFlashNotesText] = useState("");
  const [writingPrompt, setWritingPrompt] = useState("");
  const [minWords, setMinWords] = useState(500);
  const [maxWords, setMaxWords] = useState(700);
  const [busy, setBusy] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const existing = bookChs.find((c) => c.chapter_no === selectedChapterNo);
    if (existing) {
      setChapterTitle(existing.title);
      setChapterType(existing.type === "long" ? "long" : "standard");
      setContentMode(existing.content_mode ?? (existing.full_text_content ? "text" : "pdf"));
      setTotalPages(existing.total_pages || 12);
      setText(existing.full_text_content ?? "");
      setChapterPdfUrl(existing.chapter_pdf_url ?? "");
      setChapterPdfFile(null);
      setAudioUrl(existing.audio_summary_url ?? "");
      setAudioFile(null);
      setDurationMs(Math.max((existing.audio_duration_seconds ?? 180) * 1000, 5000));
      setImportedCues(
        Array.isArray(existing.word_timestamps) && existing.word_timestamps.length > 0
          ? existing.word_timestamps
          : null
      );
      setFlashNotesText(Array.isArray(existing.flash_notes) ? existing.flash_notes.join("\n") : "");
      setWritingPrompt(existing.writing_task_prompt ?? "");
      setMinWords(existing.writing_min_words ?? 500);
      setMaxWords(existing.writing_max_words ?? 700);
      setAnchorsMs({});
    } else {
      setChapterTitle(`অধ্যায় ${selectedChapterNo}`);
      setChapterType("standard");
      setContentMode("text");
      setTotalPages(12);
      setText("");
      setChapterPdfUrl("");
      setChapterPdfFile(null);
      setAudioUrl("");
      setAudioFile(null);
      setImportedCues(null);
      setFlashNotesText("অধ্যায়ের মূল যুক্তি চিহ্নিত করুন\nনিজের গবেষণায় প্রয়োগের পয়েন্ট নোট করুন");
      setWritingPrompt("এই অধ্যায়ের আলোকে ৫০০–৭০০ শব্দে আপনার বিশ্লেষণমূলক গবেষণা অনুচ্ছেদ লিখুন।");
      setMinWords(500);
      setMaxWords(700);
      setAnchorsMs({});
    }
  }, [bookId, selectedChapterNo, bookChs]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const el = audioRef.current;
      if (el && !el.paused) {
        setCurrentMs(Math.round(el.currentTime * 1000));
      }
    }, 60);
    return () => window.clearInterval(timer);
  }, []);

  const paragraphs = useMemo(() => splitTextIntoParagraphs(text), [text]);
  const cues: WordCue[] = useMemo(() => {
    if (importedCues && importedCues.length > 0) return importedCues;
    return buildWordTimestampsFromParagraphAnchors(text, anchorsMs, durationMs);
  }, [importedCues, text, anchorsMs, durationMs]);
  const activeWordIdx = useMemo(() => findActiveWordIndex(cues, currentMs), [cues, currentMs]);

  const cuesByParagraph = useMemo(() => {
    const map: Record<number, { cue: WordCue; globalIdx: number }[]> = {};
    cues.forEach((cue, globalIdx) => {
      (map[cue.p] ??= []).push({ cue, globalIdx });
    });
    return map;
  }, [cues]);

  const onSelectAudioFile = async (f: File | null) => {
    setAudioFile(f);
    if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
    if (!f) {
      setLocalPreviewUrl(null);
      return;
    }
    const objUrl = URL.createObjectURL(f);
    setLocalPreviewUrl(objUrl);
    const ms = await readAudioDurationMs(f);
    setDurationMs(ms);
    setImportedCues(null);
  };

  const onImportSubtitleFile = async (f: File | null) => {
    if (!f) return;
    try {
      const raw = await f.text();
      const parsed = parseSubtitleToWordTimestamps(raw);
      setText(parsed.text);
      setImportedCues(parsed.cues);
      const lastEnd = parsed.cues[parsed.cues.length - 1]?.e ?? durationMs;
      setDurationMs(Math.max(durationMs, lastEnd));
      notify(`✓ সাবটাইটেল থেকে ${parsed.cues.length}টি শব্দের টাইমস্ট্যাম্প লোড হয়েছে!`);
    } catch (er) {
      notify(friendlyError(er), "err");
    }
  };

  const markParagraphHere = (pIdx: number) => {
    const el = audioRef.current;
    const ms = el ? Math.round(el.currentTime * 1000) : currentMs;
    setImportedCues(null);
    setAnchorsMs((prev) => ({ ...prev, [pIdx]: ms }));
  };

  const seekToMs = (ms: number) => {
    setCurrentMs(ms);
    if (audioRef.current) {
      audioRef.current.currentTime = ms / 1000;
      audioRef.current.play().catch(() => null);
    }
  };

  const saveChapter = async () => {
    if (!bookId) return;
    if ((contentMode === "text" || contentMode === "hybrid") && !text.trim()) {
      notify("অধ্যায়ের টেক্সট লিখুন বা .txt/.md ফাইল দিন (অথবা 'শুধু PDF' মোড বেছে নিন)।", "err");
      return;
    }
    setBusy(true);
    try {
      let finalChPdf = chapterPdfUrl;
      if (chapterPdfFile) {
        finalChPdf = await uploadStorageFile("sparc-books", "chapter_pdfs", chapterPdfFile);
      }
      let finalAudio = audioUrl;
      if (audioFile) {
        finalAudio = await uploadStorageFile("sparc-audio", "summaries", audioFile);
      }

      const flashArr = flashNotesText
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);

      const { error } = await server().rpc("upsert_full_chapter_admin_rpc", {
        p_book_id: bookId,
        p_chapter_no: selectedChapterNo,
        p_title: chapterTitle.trim() || `অধ্যায় ${selectedChapterNo}`,
        p_type: chapterType,
        p_content_mode: contentMode,
        p_full_text_content: text.trim(),
        p_chapter_pdf_url: finalChPdf,
        p_total_pages: totalPages,
        p_audio_url: finalAudio || null,
        p_audio_duration_seconds: Math.max(Math.round(durationMs / 1000), 5),
        p_word_timestamps: cues,
        p_flash_notes: flashArr.length > 0 ? flashArr : null,
        p_writing_prompt: writingPrompt.trim(),
        p_min_words: minWords,
        p_max_words: maxWords,
      });
      if (error) throw error;

      setChapterPdfFile(null);
      setAudioFile(null);
      notify(`✓ অধ্যায় ${selectedChapterNo} সফলভাবে সার্ভারে সংরক্ষিত হয়েছে!`);
      onSaved();
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setBusy(false);
    }
  };

  const activeSrc = localPreviewUrl || audioUrl;
  const isCreatingNew = !bookChs.some((c) => c.chapter_no === selectedChapterNo);

  return (
    <Card className="space-y-4 border-2 border-emerald-800/20">
      {/* Book Picker + Visual Chapter Tabs + "+ Add Next Chapter" */}
      <div className="space-y-3 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2 items-center">
          <div className="md:col-span-2">
            <label className="text-[11px] font-bold text-slate-600">কোন বইয়ে অধ্যায় যুক্ত/সম্পাদনা করবেন?</label>
            <select value={bookId} onChange={(e) => onSelectBook(e.target.value)} className={`${inputCls} bg-white font-semibold`}>
              {books.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.title} ({(chaptersByBook[b.id] ?? []).length} টি অধ্যায়)
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[11px] font-bold text-slate-600">কনটেন্ট মোড</label>
            <select value={contentMode} onChange={(e) => setContentMode(e.target.value as ChapterContentMode)} className={`${inputCls} bg-white`}>
              <option value="text">📝 সরাসরি টেক্সট (Read-Along)</option>
              <option value="pdf">📄 শুধু PDF (অধ্যায় PDF)</option>
              <option value="hybrid">📚 হাইব্রিড (টেক্সট + PDF)</option>
            </select>
          </div>
        </div>

        {/* Visual Chapter Selector Pills */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-bold text-slate-600">অধ্যায় নির্বাচন করুন অথবা নতুন অধ্যায় যোগ করুন:</div>
          <div className="flex flex-wrap items-center gap-1.5">
            {bookChs.map((c) => {
              const active = c.chapter_no === selectedChapterNo;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onSelectChapterNo(c.chapter_no)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition border ${
                    active
                      ? "bg-[#0F5132] text-white border-[#0F5132] shadow-sm"
                      : "bg-white text-slate-800 border-slate-300 hover:bg-emerald-50"
                  }`}
                >
                  অধ্যায় {c.chapter_no} ✓
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => onSelectChapterNo(nextNewChNo)}
              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold transition border ${
                selectedChapterNo === nextNewChNo && isCreatingNew
                  ? "bg-amber-400 text-slate-950 border-amber-500 shadow-sm"
                  : "bg-amber-50 text-amber-950 border-amber-300 hover:bg-amber-100"
              }`}
            >
              <Plus className="w-3.5 h-3.5" /> নতুন অধ্যায় {nextNewChNo} যোগ করুন
            </button>

            <div className="inline-flex items-center gap-1 ml-auto text-xs">
              <span className="text-slate-500">কাস্টম অধ্যায় নং:</span>
              <input
                type="number"
                min={1}
                value={selectedChapterNo}
                onChange={(e) => onSelectChapterNo(Math.max(1, Number(e.target.value) || 1))}
                className="w-16 border border-slate-300 rounded-lg px-2 py-1 text-xs bg-white font-bold"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Chapter Metadata Row */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
        <div className="md:col-span-2">
          <label className="text-xs font-semibold">অধ্যায় {selectedChapterNo}-এর শিরোনাম</label>
          <input value={chapterTitle} onChange={(e) => setChapterTitle(e.target.value)} className={inputCls} />
        </div>
        <div>
          <label className="text-xs font-semibold">অধ্যায়ের ধরন</label>
          <select value={chapterType} onChange={(e) => setChapterType(e.target.value as "standard" | "long")} className={`${inputCls} bg-white`}>
            <option value="standard">Standard (৫২ নম্বর)</option>
            <option value="long">Long (৬১ নম্বর)</option>
          </select>
        </div>
        <div>
          <label className="text-xs font-semibold">মোট পৃষ্ঠা</label>
          <input type="number" min={1} value={totalPages} onChange={(e) => setTotalPages(Math.max(1, Number(e.target.value) || 1))} className={inputCls} />
        </div>
      </div>

      {/* File Upload Strip: Chapter PDF + Chapter Audio + .txt / .srt */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
        {(contentMode === "pdf" || contentMode === "hybrid") && (
          <label className="border border-dashed border-sky-700 bg-sky-50/40 rounded-xl p-3 cursor-pointer space-y-1">
            <div className="font-bold text-sky-950">
              📄 অধ্যায় {selectedChapterNo}-এর আলাদা PDF আপলোড {chapterPdfUrl ? "(✓ পূর্বের PDF আছে)" : ""}
            </div>
            <input
              type="file"
              accept="application/pdf"
              onChange={(e) => setChapterPdfFile(e.target.files?.[0] ?? null)}
              className="block w-full text-[11px]"
            />
          </label>
        )}
        <label className="border border-dashed border-amber-700 bg-amber-50/40 rounded-xl p-3 cursor-pointer space-y-1">
          <div className="font-bold text-amber-950">
            🎧 অধ্যায় {selectedChapterNo}-এর MP3/WAV অডিও {audioUrl ? "(✓ পূর্বের অডিও আছে)" : "(ঐচ্ছিক)"}
          </div>
          <input
            type="file"
            accept="audio/*"
            onChange={(e) => onSelectAudioFile(e.target.files?.[0] ?? null)}
            className="block w-full text-[11px]"
          />
        </label>
      </div>

      {/* Text & Live Word-by-Word Timestamp Studio */}
      {(contentMode === "text" || contentMode === "hybrid") && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <label className="font-semibold text-slate-700">
                ✍️ অধ্যায় {selectedChapterNo}-এর মূল পাঠ্য ({cues.length}টি শব্দ)
              </label>
              <div className="flex items-center gap-2">
                <label className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 cursor-pointer font-semibold">
                  📂 .txt / .md লোড
                  <input
                    type="file"
                    accept=".txt,.md,text/plain"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        setImportedCues(null);
                        setText(await f.text());
                      }
                    }}
                    className="hidden"
                  />
                </label>
                <label className="px-2 py-1 rounded bg-amber-100 hover:bg-amber-200 text-amber-950 cursor-pointer font-semibold">
                  ⏱️ .srt / .vtt ইমপোর্ট
                  <input
                    type="file"
                    accept=".srt,.vtt,.json,text/plain"
                    onChange={(e) => onImportSubtitleFile(e.target.files?.[0] ?? null)}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
            <textarea
              rows={10}
              value={text}
              onChange={(e) => {
                setImportedCues(null);
                setText(e.target.value);
              }}
              placeholder="এখানে অধ্যায়ের সম্পূর্ণ টেক্সট লিখুন বা পেস্ট করুন..."
              className={`${inputCls} text-xs leading-relaxed`}
            />
          </div>

          <div className="space-y-2 bg-slate-50 border border-slate-200 rounded-xl p-3 flex flex-col">
            <div className="flex flex-wrap justify-between items-center gap-2">
              <span className="text-xs font-bold text-[#0F5132]">
                ▶️ শব্দে-শব্দে টাইমস্ট্যাম্প প্রিভিউ • {formatTimestampMs(currentMs)}
              </span>
              {Object.keys(anchorsMs).length > 0 && (
                <button type="button" onClick={() => setAnchorsMs({})} className="text-[11px] underline text-slate-600">
                  অটো টাইমলাইনে রিসেট
                </button>
              )}
            </div>

            {activeSrc ? (
              <audio
                ref={audioRef}
                controls
                src={activeSrc}
                onLoadedMetadata={(e) => {
                  const dur = e.currentTarget.duration;
                  if (Number.isFinite(dur) && dur > 0) setDurationMs(Math.round(dur * 1000));
                }}
                onTimeUpdate={(e) => setCurrentMs(Math.round(e.currentTarget.currentTime * 1000))}
                className="w-full h-9"
              />
            ) : (
              <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                MP3 না দিলেও অ্যান্ড্রয়েড অ্যাপে ফোনের বিল্ট-ইন ভয়েস (TTS) দিয়ে শব্দে-শব্দে হাইলাইট কাজ করবে।
              </p>
            )}

            <div className="max-h-56 overflow-y-auto space-y-2 pr-1 text-sm leading-relaxed">
              {paragraphs.length === 0 ? (
                <p className="text-xs text-slate-400 py-8 text-center">টেক্সট দিলেই এখানে টাইমস্ট্যাম্প প্রিভিউ দেখাবে।</p>
              ) : (
                paragraphs.map((_, pIdx) => {
                  const items = cuesByParagraph[pIdx] ?? [];
                  const firstCueMs = items[0]?.cue.s ?? 0;
                  const isAnchored = anchorsMs[pIdx] !== undefined;
                  return (
                    <div key={pIdx} className="bg-white border border-slate-200 rounded-lg p-2.5 space-y-1">
                      <div className="flex justify-between items-center text-[11px]">
                        <button
                          type="button"
                          onClick={() => seekToMs(firstCueMs)}
                          className="px-2 py-0.5 rounded bg-emerald-50 text-[#0F5132] font-mono font-bold"
                        >
                          ▶ {formatTimestampMs(firstCueMs)}
                        </button>
                        {activeSrc && (
                          <button
                            type="button"
                            onClick={() => markParagraphHere(pIdx)}
                            className={`px-2 py-0.5 rounded font-semibold ${
                              isAnchored ? "bg-amber-300 text-slate-950" : "bg-slate-100 hover:bg-slate-200 text-slate-700"
                            }`}
                          >
                            {isAnchored ? `✓ সিঙ্কড (${formatTimestampMs(anchorsMs[pIdx])})` : "⏱️ এখানে সিঙ্ক করুন"}
                          </button>
                        )}
                      </div>
                      <p className="text-xs leading-6 text-slate-800">
                        {items.map(({ cue, globalIdx }) => (
                          <span
                            key={globalIdx}
                            onClick={() => seekToMs(cue.s)}
                            className={`cursor-pointer rounded px-0.5 ${
                              globalIdx === activeWordIdx ? "bg-amber-300 text-slate-950 font-bold" : "hover:bg-emerald-100"
                            }`}
                          >
                            {cue.w}{" "}
                          </span>
                        ))}
                      </p>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Flash Notes & Writing Task Prompt Editor */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
        <div className="space-y-1">
          <label className="text-xs font-bold text-slate-700">📌 অধ্যায়ের ফ্ল্যাশ নোট (প্রতি লাইনে ১টি মূল পয়েন্ট)</label>
          <textarea
            rows={3}
            value={flashNotesText}
            onChange={(e) => setFlashNotesText(e.target.value)}
            placeholder="পয়েন্ট ১&#10;পয়েন্ট ২"
            className={`${inputCls} text-xs bg-white`}
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-bold text-slate-700">✍️ গবেষণা রাইটিং টাস্ক নির্দেশনা (Writing Prompt)</label>
          <textarea
            rows={2}
            value={writingPrompt}
            onChange={(e) => setWritingPrompt(e.target.value)}
            className={`${inputCls} text-xs bg-white`}
          />
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="flex items-center gap-1.5">
              <span className="text-slate-600">ন্যূনতম শব্দ:</span>
              <input type="number" value={minWords} onChange={(e) => setMinWords(Number(e.target.value) || 300)} className={`${inputCls} py-1 bg-white`} />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-slate-600">সর্বোচ্চ শব্দ:</span>
              <input type="number" value={maxWords} onChange={(e) => setMaxWords(Number(e.target.value) || 700)} className={`${inputCls} py-1 bg-white`} />
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Btn onClick={saveChapter} busy={busy} className="flex-1 py-2.5 text-sm">
          💾 {isCreatingNew ? `নতুন অধ্যায় ${selectedChapterNo} তৈরি ও সংরক্ষণ করুন` : `অধ্যায় ${selectedChapterNo}-এর সব পরিবর্তন সংরক্ষণ করুন`}
        </Btn>
      </div>
    </Card>
  );
}

/* ============================================================================
   3. CHAPTER-AWARE QUIZ & EXERCISE TEMPLATE IMPORTER
============================================================================ */
function TemplateImporter({
  books,
  chaptersByBook,
  initialBookId,
  initialChapterNo,
  notify,
  onImported,
}: {
  books: BookRow[];
  chaptersByBook: Record<string, ChapterRow[]>;
  initialBookId: string;
  initialChapterNo: number;
  notify: TabProps["notify"];
  onImported: () => void;
}) {
  const [bookId, setBookId] = useState(initialBookId || books[0]?.id || "");
  const [overrideChapterNo, setOverrideChapterNo] = useState<number>(initialChapterNo || 1);
  const [raw, setRaw] = useState("");
  const [replace, setReplace] = useState(true);
  const [preview, setPreview] = useState<ParsedTemplate | null>(null);
  const [parseErr, setParseErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (initialBookId) setBookId(initialBookId);
    if (initialChapterNo) setOverrideChapterNo(initialChapterNo);
  }, [initialBookId, initialChapterNo]);

  const check = (txt: string) => {
    setRaw(txt);
    if (!txt.trim()) {
      setPreview(null);
      setParseErr(null);
      return;
    }
    try {
      const p = parseTemplate(txt);
      setPreview(p);
      if (p.chapterNo) setOverrideChapterNo(p.chapterNo);
      setParseErr(null);
    } catch (e) {
      setPreview(null);
      setParseErr(friendlyError(e));
    }
  };

  const submit = async () => {
    if (!bookId || !preview) return;
    setBusy(true);
    try {
      const targetChNo = Math.max(1, overrideChapterNo || preview.chapterNo || 1);
      const { error } = await server().rpc("import_exercise_template_rpc", {
        p_book_id: bookId,
        p_chapter_no: targetChNo,
        p_title: preview.chapterTitle || `অধ্যায় ${targetChNo}`,
        p_type: preview.chapterType,
        p_total_pages: preview.totalPages,
        p_flash_notes: preview.flashNotes,
        p_learning_outcomes: preview.learningOutcomes,
        p_writing_prompt: preview.writingPrompt,
        p_min_words: preview.minWords,
        p_max_words: preview.maxWords,
        p_questions: preview.questions,
        p_replace_questions: replace,
      });
      if (error) throw error;
      notify(`✓ অধ্যায় ${targetChNo}-এ ${preview.questions.length} টি প্রশ্ন ও অনুশীলনী সফলভাবে ইমপোর্ট হয়েছে!`);
      setRaw("");
      setPreview(null);
      onImported();
    } catch (e) {
      notify(friendlyError(e), "err");
    } finally {
      setBusy(false);
    }
  };

  const bookChs = chaptersByBook[bookId] ?? [];

  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap justify-between items-center gap-2">
        <div>
          <h3 className="text-base font-bold text-[#0F5132]">📝 যেকোনো অধ্যায়ের (১, ২, ৩...N) কুইজ ও প্রশ্ন ইমপোর্টার</h3>
          <p className="text-xs text-slate-600">
            যেকোনো AI-তে আপনার অধ্যায়ের টেক্সট ও নিচের প্রম্পট দিলেই ৩০/৩৬টি প্রশ্নের রেডি টেমপ্লেট তৈরি হয়ে যাবে।
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard.writeText(AI_GENERATOR_PROMPT_BN);
              notify("🤖 AI প্রম্পট কপি হয়েছে! ChatGPT/Gemini-তে অধ্যায়ের টেক্সটসহ পেস্ট করুন।");
            }}
            className="text-xs px-3 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-950 font-bold"
          >
            🤖 ১-ক্লিক AI প্রম্পট কপি
          </button>
          <button type="button" onClick={() => check(SAMPLE_TEMPLATE_BN)} className="text-xs underline text-[#0F5132] font-semibold">
            নমুনা লোড করুন
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
        <div className="md:col-span-2">
          <label className="text-xs font-semibold">বই নির্বাচন করুন</label>
          <select value={bookId} onChange={(e) => setBookId(e.target.value)} className={inputCls}>
            {books.map((b) => (
              <option key={b.id} value={b.id}>
                {b.title}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="text-xs font-semibold">কোন অধ্যায়ে প্রশ্ন বসবে? (অধ্যায় নং)</label>
          <input
            type="number"
            min={1}
            value={overrideChapterNo}
            onChange={(e) => setOverrideChapterNo(Math.max(1, Number(e.target.value) || 1))}
            className={`${inputCls} font-bold`}
          />
          {bookChs.length > 0 && (
            <p className="text-[10px] text-slate-500 mt-0.5">
              বিদ্যমান অধ্যায়: {bookChs.map((c) => c.chapter_no).join(", ")} (নতুন নম্বর দিলে অধ্যায় তৈরি হয়ে যাবে)
            </p>
          )}
        </div>
      </div>

      <input type="file" accept=".txt,.md,.json,.csv" onChange={async (e) => { const f = e.target.files?.[0]; if (f) check(await f.text()); }} className="text-xs" />
      <textarea
        value={raw}
        onChange={(e) => check(e.target.value)}
        rows={9}
        placeholder="এখানে অনুশীলনী টেমপ্লেট পেস্ট করুন..."
        className={`${inputCls} font-mono text-xs`}
      />
      {parseErr && <p className="text-xs text-red-700">{parseErr}</p>}
      {preview && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 text-xs text-emerald-950">
          প্রস্তুত: <strong>অধ্যায় {overrideChapterNo}</strong> — <strong>{preview.questions.length}</strong> টি প্রশ্ন,{" "}
          <strong>{preview.flashNotes.length}</strong> টি ফ্ল্যাশ নোট ইমপোর্ট হবে।
        </div>
      )}
      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
        ওই অধ্যায়ের পুরোনো প্রশ্ন থাকলে মুছে নতুন প্রশ্ন বসান
      </label>
      <Btn onClick={submit} disabled={!preview || !bookId} busy={busy} className="w-full py-2.5 text-sm">
        📥 অধ্যায় {overrideChapterNo}-এ প্রশ্নপত্র সংরক্ষণ করুন
      </Btn>
    </Card>
  );
}

/* ============================================================================
   4. EDIT BOOK METADATA MODAL
============================================================================ */
function EditBookModal({
  book,
  notify,
  onClose,
  onSaved,
}: {
  book: BookRow;
  notify: TabProps["notify"];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState(book.title);
  const [author, setAuthor] = useState(book.author);
  const [category, setCategory] = useState(book.category);
  const [price, setPrice] = useState(Number(book.physical_price_bdt) || 0);
  const [batchFee, setBatchFee] = useState(Number(book.batch_fee_bdt ?? 250));
  const [firstFree, setFirstFree] = useState(book.is_first_chapter_free);
  const [minMembers, setMinMembers] = useState(book.min_members_default || 10);
  const [attribution, setAttribution] = useState(book.source_attribution ?? "");
  const [coverUrlInput, setCoverUrlInput] = useState(
    book.cover_url && !book.cover_url.startsWith("data:") ? book.cover_url : ""
  );
  const [newCover, setNewCover] = useState<File | null>(null);
  const [promoBadgeBn, setPromoBadgeBn] = useState(book.promo_badge_bn ?? "নতুন ব্যাচে ভর্তি চলছে");
  const [promoHeadlineBn, setPromoHeadlineBn] = useState(book.promo_headline_bn ?? "");
  const [newPdf, setNewPdf] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      let pdfUrl: string | null = null;
      if (newPdf) {
        pdfUrl = await uploadStorageFile("sparc-books", "pdfs", newPdf);
      }
      let coverUrl: string | null = coverUrlInput.trim() || null;
      if (newCover) {
        coverUrl = await uploadStorageFile("sparc-books", "covers", newCover);
      }
      const { error } = await server().rpc("update_book_metadata_admin_rpc", {
        p_book_id: book.id,
        p_title: title.trim(),
        p_author: author.trim(),
        p_category: category.trim(),
        p_price_bdt: price,
        p_is_first_chapter_free: firstFree,
        p_min_members: minMembers,
        p_pdf_url: pdfUrl,
        p_source_attribution: attribution.trim(),
      });
      if (error) throw error;

      const { error: promoErr } = await server().rpc("update_book_cover_and_promo_rpc", {
        p_book_id: book.id,
        p_cover_url: coverUrl,
        p_batch_fee_bdt: batchFee,
        p_is_free_batch_eligible: true,
        p_promo_badge_bn: promoBadgeBn.trim(),
        p_promo_badge_en: null,
        p_promo_headline_bn: promoHeadlineBn.trim(),
        p_promo_headline_en: null,
      });
      if (promoErr) throw promoErr;

      notify("✓ বইয়ের তথ্য, কভার ছবি ও প্রমো সেটিংস আপডেট হয়েছে!");
      onSaved();
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-3 shadow-xl my-6">
        <h3 className="text-base font-bold">✏️ বইয়ের তথ্য, কভার ছবি ও ব্যাচ প্রমো সম্পাদনা</h3>
        <form onSubmit={save} className="space-y-3 text-xs">
          <div>
            <label className="font-semibold">বইয়ের শিরোনাম</label>
            <input value={title} onChange={(e) => setTitle(e.target.value)} required className={inputCls} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="font-semibold">লেখক</label>
              <input value={author} onChange={(e) => setAuthor(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className="font-semibold">ক্যাটাগরি</label>
              <input value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className="font-semibold">হার্ডকপি মূল্য (৳)</label>
              <input type="number" min={0} value={price} onChange={(e) => setPrice(Number(e.target.value) || 0)} className={inputCls} />
            </div>
            <div>
              <label className="font-semibold">২য়+ বইয়ের ব্যাচ ফি (৳, ১ম বই ফ্রি)</label>
              <input type="number" min={0} value={batchFee} onChange={(e) => setBatchFee(Math.max(0, Number(e.target.value) || 0))} className={inputCls} />
            </div>
            <div>
              <label className="font-semibold">ন্যূনতম সদস্যসংখ্যা</label>
              <input type="number" min={2} value={minMembers} onChange={(e) => setMinMembers(Math.max(2, Number(e.target.value) || 10))} className={inputCls} />
            </div>
            <div>
              <label className="font-semibold">প্রমো ব্যাজ (স্লাইডার/পপ-আপ)</label>
              <input value={promoBadgeBn} onChange={(e) => setPromoBadgeBn(e.target.value)} className={inputCls} />
            </div>
          </div>
          <div>
            <label className="font-semibold">🖼️ বইয়ের কভার ছবি আপলোড (JPG / PNG / WebP)</label>
            <input
              type="file"
              accept="image/*"
              onChange={(e) => setNewCover(e.target.files?.[0] ?? null)}
              className="mt-1 block w-full text-xs"
            />
            <input
              value={coverUrlInput}
              onChange={(e) => setCoverUrlInput(e.target.value)}
              placeholder="অথবা কভার ছবির লিংক দিন (https://...)"
              className={`${inputCls} mt-1.5`}
            />
          </div>
          <div>
            <label className="font-semibold">📢 প্রমো হেডলাইন (অন্য বইয়ের গবেষকদের আকৃষ্ট করার বার্তা)</label>
            <input
              value={promoHeadlineBn}
              onChange={(e) => setPromoHeadlineBn(e.target.value)}
              placeholder="যেমন: নতুন ব্যাচে যুক্ত হয়ে মেন্টরের তত্ত্বাবধানে গবেষণা এগিয়ে নিন..."
              className={inputCls}
            />
          </div>
          <div>
            <label className="font-semibold">নতুন মূল PDF প্রতিস্থাপন (ঐচ্ছিক)</label>
            <input type="file" accept="application/pdf" onChange={(e) => setNewPdf(e.target.files?.[0] ?? null)} className="mt-1 block w-full text-xs" />
          </div>
          <div>
            <label className="font-semibold">সূত্র / অনুমতি নোট</label>
            <input value={attribution} onChange={(e) => setAttribution(e.target.value)} className={inputCls} />
          </div>
          <label className="flex items-center gap-2 font-semibold">
            <input type="checkbox" checked={firstFree} onChange={(e) => setFirstFree(e.target.checked)} />
            ১ম অধ্যায় ফ্রি ট্রায়াল চালু রাখুন
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Btn variant="ghost" onClick={onClose}>বাতিল</Btn>
            <Btn type="submit" busy={busy}>✓ সংরক্ষণ করুন</Btn>
          </div>
        </form>
      </div>
    </div>
  );
}
