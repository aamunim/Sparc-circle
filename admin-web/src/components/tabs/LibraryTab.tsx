"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BookPlus, Edit3, FileQuestion, FileSpreadsheet, HelpCircle, Layers, Plus, Save, Trash2 } from "lucide-react";
import { buildBookCategoryOptions } from "@/lib/bookCategories";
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
import { Btn, Card, Drawer, ErrorBox, Loading, Pill, SectionTitle, inputCls } from "@/components/ui";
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

type StudioSubView = "catalog" | "excel_importer" | "book_and_chapter_studio" | "quiz_importer";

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
  const [studioStepMode, setStudioStepMode] = useState<"create_book" | "edit_chapters">("create_book");
  const [selectedBookId, setSelectedBookId] = useState<string>("");
  const [selectedChapterNo, setSelectedChapterNo] = useState<number>(1);
  const [editingBook, setEditingBook] = useState<BookRow | null>(null);
  const [guideOpen, setGuideOpen] = useState<boolean>(false);
  const [lastSyncedLabel, setLastSyncedLabel] = useState<string>("");
  const [hasUnsavedDraft, setHasUnsavedDraft] = useState<boolean>(false);

  const load = useCallback(async (): Promise<BookRow[]> => {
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
      const now = new Date();
      setLastSyncedLabel(
        now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
      );
      return list;
    } catch (e) {
      setErr(friendlyError(e));
      return [];
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleManualRefresh = async () => {
    const list = await load();
    if (hasUnsavedDraft) {
      notify(
        `⚠️ সার্ভার থেকে সেভকৃত তালিকা রিলোড হয়েছে (${list.length}টি বই)। লক্ষ করুন: Refresh বাটন লোকাল ফাইল সেভ করে না—ফাইল সংরক্ষণ করতে ফর্মের “💾 সেভ” বাটনে ক্লিক করুন!`,
        "err"
      );
    } else {
      notify(`✓ সার্ভার ডেটাবেস থেকে সর্বশেষ সেভকৃত ${list.length}টি বই রিলোড হয়েছে।`, "ok");
    }
  };

  const openCoreBookCreator = () => {
    setStudioStepMode("create_book");
    setSubView("book_and_chapter_studio");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const openChapterEditorFor = (bookId: string, chNo: number) => {
    setSelectedBookId(bookId);
    setSelectedChapterNo(chNo);
    setStudioStepMode("edit_chapters");
    setSubView("book_and_chapter_studio");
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

  const existingCategoryList = useMemo(() => books.map((b) => b.category), [books]);

  return (
    <div className="space-y-5">
      <SectionTitle
        onRefresh={handleManualRefresh}
        loading={loading}
        right={
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            {hasUnsavedDraft && (
              <Pill tone="amber">🟡 অসংরক্ষিত ড্রাফট আছে — Save বাটনে চাপুন</Pill>
            )}
            {lastSyncedLabel && (
              <Pill tone="emerald">🟢 সার্ভার তালিকা লোডেড: {lastSyncedLabel}</Pill>
            )}
          </div>
        }
      >
        📚 পূর্ণাঙ্গ বই ও বহু-অধ্যায় (Multi-Chapter) লাইব্রেরি স্টুডিও ({books.length} টি বই)
      </SectionTitle>

      {/* Clean Unified 4-Tab Studio Sub-Navigation */}
      <div className="bg-white border border-slate-200 rounded-xl p-1.5 flex flex-wrap gap-1.5 shadow-sm">
        <SubNavBtn active={subView === "catalog"} onClick={() => setSubView("catalog")} icon={Layers}>
          ① বই ও সব অধ্যায় তালিকা ({books.length})
        </SubNavBtn>
        {canEdit && (
          <SubNavBtn active={subView === "excel_importer"} onClick={() => setSubView("excel_importer")} icon={FileSpreadsheet}>
            ② 📊 মাস্টার এক্সেল (.xlsx) ইম্পোর্ট
          </SubNavBtn>
        )}
        {canEdit && (
          <SubNavBtn
            active={subView === "book_and_chapter_studio"}
            onClick={() => {
              if (books.length === 0 && isAdmin) setStudioStepMode("create_book");
              setSubView("book_and_chapter_studio");
            }}
            icon={BookPlus}
          >
            ③ 📖 নতুন বই ও অধ্যায় স্টুডিও (২-ধাপ)
          </SubNavBtn>
        )}
        {canEdit && (
          <SubNavBtn active={subView === "quiz_importer"} onClick={() => setSubView("quiz_importer")} icon={FileQuestion}>
            ④ ❓ কুইজ মোড, পাবলিশ ও প্রশ্ন ইমপোর্ট
          </SubNavBtn>
        )}
        <button
          type="button"
          onClick={() => setGuideOpen(true)}
          className="ml-auto inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-amber-50 border border-amber-200 text-amber-950 hover:bg-amber-100 transition cursor-pointer"
        >
          <HelpCircle className="w-3.5 h-3.5" /> 📘 ৪-ট্যাব স্টুডিও গাইড
        </button>
      </div>

      <Drawer
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        title="📘 লাইব্রেরি স্টুডিওর ৪টি ট্যাবের পার্থক্য ও ব্যবহারবিধি"
      >
        <div className="space-y-4 text-xs leading-relaxed text-ink">
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 space-y-1">
            <p className="font-extrabold text-sm">কোন ট্যাব কখন ব্যবহার করবেন?</p>
            <p>
              • <strong>২ নং ট্যাব (মাস্টার এক্সেল ইম্পোর্ট):</strong> AI প্রম্পট দিয়ে তৈরি ৭-শিটের <code>.xlsx</code> ফাইল দিয়ে এক ক্লিকে পুরো বই, সব অধ্যায় ও ৩০–৩৬টি কুইজ একসাথে বাল্ক আপলোড করার জন্য।<br />
              • <strong>৩ নং ট্যাব (নতুন বই ও অধ্যায় স্টুডিও — ২-ধাপ):</strong> এক্সেল ছাড়া ম্যানুয়ালি কাজ করার জন্য। <strong>ধাপ ১</strong>-এ শুধু মূল বইয়ের মেটাডেটা ও কভার সেভ করুন (অধ্যায় ছাড়াই), এরপর <strong>ধাপ ২</strong>-এ এক এক করে অধ্যায়ের PDF এবং সরাসরি Markdown (<code>.md</code>) / টেক্সট পেস্ট ও অডিও যোগ করুন।
            </p>
          </div>

          <div className="space-y-2.5">
            <div className="p-3 rounded-xl border border-line bg-surface-2 space-y-1">
              <p className="font-bold">① বই ও সব অধ্যায় তালিকা</p>
              <p className="text-muted">সার্ভারে সংরক্ষিত সব বই ও অধ্যায়ের তালিকা, বইয়ের কভার/তথ্য সম্পাদনা ও নির্দিষ্ট অধ্যায়ে সরাসরি এডিট বা কুইজ যোগ করার শর্টকাট।</p>
            </div>
            <div className="p-3 rounded-xl border border-line bg-surface-2 space-y-1">
              <p className="font-bold">② 📊 মাস্টার এক্সেল (.xlsx) ইম্পোর্ট</p>
              <p className="text-muted">অল-ইন-ওয়ান বাল্ক ইমপোর্ট: <code>.xlsx</code> শিট + কভার ছবি + মূল PDF নির্বাচন করে <strong>“💾 বই সেভ ও প্রকাশ করুন”</strong> বাটনে চাপলেই পুরো বই সেভ হয়ে যাবে।</p>
            </div>
            <div className="p-3 rounded-xl border border-line bg-surface-2 space-y-1">
              <p className="font-bold">③ 📖 নতুন বই ও অধ্যায় স্টুডিও (২-ধাপ)</p>
              <p className="text-muted">পূর্বের আলাদা দুটি ট্যাবকে একীভূত করা হয়েছে: প্রথমে <strong>ধাপ ১</strong>-এ ক্যাটাগরি ড্রপডাউন ও কভারসহ মূল বই সেভ করুন; তারপর <strong>ধাপ ২</strong>-এ যেকোনো অধ্যায়ের PDF আপলোড এবং সরাসরি Markdown (<code>.md</code>)/টেক্সট কপি-পেস্ট ও অডিও সিঙ্ক সেভ করুন।</p>
            </div>
            <div className="p-3 rounded-xl border border-line bg-surface-2 space-y-1">
              <p className="font-bold">④ ❓ কুইজ মোড, পাবলিশ ও প্রশ্ন ইমপোর্ট</p>
              <p className="text-muted">অধ্যায়ভিত্তিক কুইজ উত্তর প্রকাশের মোড, গেমিফাইড আর্কেড সুইচ ও একক অধ্যায়ের প্রশ্ন টেমপ্লেট ইমপোর্ট কনসোল।</p>
            </div>
          </div>
        </div>
      </Drawer>

      <ErrorBox message={err} />

      {/* =====================================================================
          TAB 2: 7-SHEET MASTER EXCEL (.XLSX) BULK BOOK IMPORTER
      ===================================================================== */}
      {subView === "excel_importer" && canEdit && (
        <ExcelBookImporter
          existingBooks={books}
          notify={notify}
          onUnsavedChange={setHasUnsavedDraft}
          onImported={(bookId) => {
            setHasUnsavedDraft(false);
            load().then(() => {
              if (bookId) setSelectedBookId(bookId);
              setSubView("catalog");
            });
          }}
        />
      )}

      {/* =====================================================================
          TAB 3 (UNIFIED): TWO-STEP CORE BOOK CREATOR + CHAPTER 1..N STUDIO
      ===================================================================== */}
      {subView === "book_and_chapter_studio" && canEdit && (
        <div className="space-y-5">
          {/* Step Switcher Header */}
          <Card className="bg-emerald-50/70 border-emerald-200 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <p className="text-xs font-extrabold text-[#0F5132]">
                  📖 ২-ধাপ ম্যানুয়াল বই ও অধ্যায় স্টুডিও (একীভূত ওয়ার্কফ্লো)
                </p>
                <p className="text-[11px] text-slate-600">
                  <strong>ধাপ ১:</strong> প্রথমে অধ্যায় ছাড়াই মূল বইয়ের মেটাডেটা সেভ করুন → <strong>ধাপ ২:</strong> এরপর যেকোনো অধ্যায়ে PDF আপলোড ও সরাসরি Markdown (.md)/টেক্সট কপি-পেস্ট করুন।
                </p>
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setStudioStepMode("create_book")}
                    className={`px-3.5 py-2 rounded-xl font-bold border transition cursor-pointer ${
                      studioStepMode === "create_book"
                        ? "bg-[#0F5132] text-white border-[#0F5132] shadow-xs"
                        : "bg-white text-slate-800 border-slate-300 hover:bg-emerald-50"
                    }`}
                  >
                    ➕ ধাপ ১: নতুন মূল বই তৈরি ও সেভ
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setStudioStepMode("edit_chapters")}
                  className={`px-3.5 py-2 rounded-xl font-bold border transition cursor-pointer ${
                    studioStepMode === "edit_chapters"
                      ? "bg-[#0F5132] text-white border-[#0F5132] shadow-xs"
                      : "bg-white text-slate-800 border-slate-300 hover:bg-emerald-50"
                  }`}
                >
                  📑 ধাপ ২: অধ্যায় আপলোডার (PDF + .md টেক্সট + অডিও)
                </button>
              </div>
            </div>
          </Card>

          {studioStepMode === "create_book" && isAdmin && (
            <CoreBookCreatorCard
              existingCategories={existingCategoryList}
              notify={notify}
              onUnsavedChange={setHasUnsavedDraft}
              onBookCreated={(newBookId) => {
                setHasUnsavedDraft(false);
                load().then(() => {
                  if (newBookId) {
                    setSelectedBookId(newBookId);
                    setSelectedChapterNo(1);
                  }
                  setStudioStepMode("edit_chapters");
                });
              }}
            />
          )}

          {(studioStepMode === "edit_chapters" || !isAdmin) && (
            books.length === 0 ? (
              <Card className="text-center py-8 space-y-3">
                <p className="text-sm text-slate-600">অধ্যায় যোগ করার আগে প্রথমে ধাপ ১ থেকে মূল বইটি সেভ করুন।</p>
                {isAdmin && (
                  <Btn onClick={() => setStudioStepMode("create_book")}>
                    + ধাপ ১: প্রথম মূল বইটি সেভ করুন
                  </Btn>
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
                onUnsavedChange={setHasUnsavedDraft}
                notify={notify}
                onSaved={() => {
                  setHasUnsavedDraft(false);
                  load();
                }}
              />
            )
          )}
        </div>
      )}

      {/* =====================================================================
          TAB 4: CHAPTER QUIZ MODE, PUBLISH CONSOLE & TEMPLATE IMPORTER
      ===================================================================== */}
      {subView === "quiz_importer" && canEdit && (
        books.length === 0 ? (
          <Card className="text-center py-8 space-y-3">
            <p className="text-sm text-slate-600">প্রশ্নপত্র ইমপোর্ট করার আগে প্রথমে একটি বই সেভ করুন।</p>
            {isAdmin && <Btn onClick={openCoreBookCreator}>+ নতুন মূল বই সেভ করুন</Btn>}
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
          TAB 1: CATALOG OF ALL BOOKS & CHAPTERS WITH +ADD / EDIT / DELETE
      ===================================================================== */}
      {subView === "catalog" && (
        <>
          {canEdit && books.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 bg-emerald-50/60 border border-emerald-200 rounded-xl px-4 py-2.5 text-xs">
              <span className="font-semibold text-slate-700">
                নতুন বই যোগ করতে চান? ধাপ ১-এ শুধু মূল বই সেভ করে পরে অধ্যায় যোগ করুন, অথবা মাস্টার Excel ব্যবহার করুন:
              </span>
              <div className="flex flex-wrap gap-2">
                {isAdmin && (
                  <Btn onClick={openCoreBookCreator}>
                    <BookPlus className="w-3.5 h-3.5 mr-1" /> + নতুন মূল বই সেভ করুন (ধাপ ১)
                  </Btn>
                )}
                <Btn variant="ghost" onClick={() => setSubView("excel_importer")}>
                  <FileSpreadsheet className="w-3.5 h-3.5 mr-1" /> 📊 মাস্টার Excel ইম্পোর্ট
                </Btn>
              </div>
            </div>
          )}

          {loading && books.length === 0 && <Loading />}
          {!loading && books.length === 0 && (
            <Card className="text-center py-10 space-y-3">
              <p className="text-sm font-semibold text-slate-700">লাইব্রেরিতে এখনো কোনো বই যোগ করা হয়নি।</p>
              <p className="text-xs text-slate-500">
                প্রথমে মূল বইয়ের তথ্য সেভ করুন, এরপর ধাপে ধাপে অধ্যায় যুক্ত করুন:
              </p>
              {isAdmin && (
                <Btn onClick={openCoreBookCreator} className="px-5 py-2.5 text-sm">
                  + প্রথম মূল বইটি তৈরি ও সেভ করুন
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
                          <Pill tone={bookChs.length === 0 ? "amber" : "blue"}>
                            {bookChs.length === 0 ? "০ টি অধ্যায় (অধ্যায় যোগ করুন)" : `মোট ${bookChs.length} টি অধ্যায়`}
                          </Pill>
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
                    {bookChs.length === 0 && canEdit && (
                      <div className="bg-amber-50/70 border border-dashed border-amber-300 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
                        <span>📌 মূল বইটি সেভ হয়েছে। এখন ধাপ ২ থেকে অধ্যায় ১, ২, ৩... (PDF বা সরাসরি .md টেক্সট) যোগ করুন।</span>
                        <button
                          type="button"
                          onClick={() => openChapterEditorFor(b.id, 1)}
                          className="px-3 py-1 rounded-lg bg-[#0F5132] text-white font-bold cursor-pointer"
                        >
                          + অধ্যায় ১ আপলোড / পেস্ট করুন
                        </button>
                      </div>
                    )}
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
          existingCategories={existingCategoryList}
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
   1. STEP 1 — STANDALONE CORE BOOK METADATA CREATOR (Save Core Book First!)
============================================================================ */
function CoreBookCreatorCard({
  existingCategories,
  notify,
  onUnsavedChange,
  onBookCreated,
}: {
  existingCategories: string[];
  notify: TabProps["notify"];
  onUnsavedChange?: (hasUnsaved: boolean) => void;
  onBookCreated: (newBookId?: string) => void;
}) {
  const categoryOptions = useMemo(
    () => buildBookCategoryOptions(existingCategories),
    [existingCategories]
  );

  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [category, setCategory] = useState(categoryOptions[0] ?? "Research & Pedagogy");
  const [price, setPrice] = useState(0);
  const [batchFee, setBatchFee] = useState(250);
  const [expectedChapters, setExpectedChapters] = useState(8);
  const [firstChapterFree, setFirstChapterFree] = useState(true);
  const [minMembers, setMinMembers] = useState(10);
  const [attribution, setAttribution] = useState("");
  const [permitted, setPermitted] = useState(true);
  const [createDefaultCircle, setCreateDefaultCircle] = useState(true);
  const [masterPdfFile, setMasterPdfFile] = useState<File | null>(null);
  const [masterPdfUrlInput, setMasterPdfUrlInput] = useState("");
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverUrlInput, setCoverUrlInput] = useState("");
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progressMsg, setProgressMsg] = useState<string | null>(null);

  const selectableCategories = useMemo(
    () => buildBookCategoryOptions(existingCategories, category),
    [existingCategories, category]
  );

  const hasUnsavedInputs = Boolean(
    title.trim() ||
      author.trim() ||
      coverFile ||
      coverUrlInput.trim() ||
      masterPdfFile ||
      masterPdfUrlInput.trim()
  );

  useEffect(() => {
    onUnsavedChange?.(hasUnsavedInputs);
    return () => {
      onUnsavedChange?.(false);
    };
  }, [hasUnsavedInputs, onUnsavedChange]);

  const handleCoverSelect = (f: File | null) => {
    setCoverFile(f);
    if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl);
    setCoverPreviewUrl(f ? URL.createObjectURL(f) : null);
  };

  const saveCoreBook = async (e: React.FormEvent) => {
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

    setBusy(true);
    try {
      const sb = server();
      let finalMasterPdfUrl = masterPdfUrlInput.trim();
      if (masterPdfFile) {
        setProgressMsg("মূল বইয়ের PDF আপলোড হচ্ছে…");
        finalMasterPdfUrl = await uploadStorageFile("sparc-books", "pdfs", masterPdfFile);
      }

      let finalCoverUrl = coverUrlInput.trim();
      if (coverFile) {
        setProgressMsg("বইয়ের কভার ছবি আপলোড হচ্ছে…");
        finalCoverUrl = await uploadStorageFile("sparc-books", "covers", coverFile);
      }

      const effectiveAuthor = author.trim() || "SPARC Academic Press";
      const effectiveCategory = category.trim() || "Research & Pedagogy";

      setProgressMsg("মূল বইয়ের তথ্য সার্ভারে সংরক্ষণ করা হচ্ছে…");
      const payload = {
        book: {
          title: effectiveTitle,
          subtitle: "SPARC Study Circle Edition",
          author: effectiveAuthor,
          category: effectiveCategory,
          total_chapters: Math.max(1, Number(expectedChapters) || 1),
          pdf_url: finalMasterPdfUrl,
          cover_url: finalCoverUrl,
          batch_fee_bdt: Math.max(0, Number(batchFee) || 0),
          is_free_batch_eligible: true,
          is_first_chapter_free: firstChapterFree,
          min_members_to_start: Math.max(2, Number(minMembers) || 10),
          max_members_limit: 25,
          circle_access: "open",
          promo_badge_bn: "🔥 নতুন ব্যাচে ভর্তি চলছে",
          promo_badge_en: "🔥 New Batch Enrolling",
          promo_headline_bn: `“${effectiveTitle}” বইয়ের অধ্যায়ভিত্তিক অনুশীলনী, কুইজ ও লাইভ স্টাডি ব্যাচে যুক্ত হোন।`,
          promo_headline_en: `Join the guided chapter-by-chapter study batch for "${effectiveTitle}".`,
          quiz_mode: "instant_per_question",
          arcade_enabled: true,
          rules_config: {
            progress_mode: "collective",
            rules_source: "sparc_default",
            pass_mark_percent: 60,
            red_flag_percent: 50,
            reattempt_wait_hours: 48,
            group_threshold_percent: 80,
            max_session_interval_days: 10,
            poke_sender_limit_daily: 10,
            quiet_hours: "22:00 - 07:00",
            quiz_mode: "instant_per_question",
            arcade_enabled: true,
          },
        },
        chapters: [],
      };

      const { data, error: saveErr } = await sb.rpc("import_master_book_workbook_rpc", {
        p_payload: payload,
        p_target_book_id: null,
        p_create_default_circle: createDefaultCircle,
        p_replace_questions: false,
      });
      if (saveErr) throw saveErr;

      const bookId = (data as { book_id?: string } | null)?.book_id;
      if (!bookId) throw new Error("বইয়ের আইডি পাওয়া যায়নি।");

      // Persist hardcopy price, min members & source attribution cleanly
      await sb.rpc("update_book_metadata_admin_rpc", {
        p_book_id: bookId,
        p_title: effectiveTitle,
        p_author: effectiveAuthor,
        p_category: effectiveCategory,
        p_price_bdt: Math.max(0, Number(price) || 0),
        p_is_first_chapter_free: firstChapterFree,
        p_min_members: Math.max(2, Number(minMembers) || 10),
        p_pdf_url: finalMasterPdfUrl || null,
        p_source_attribution: attribution.trim(),
      });

      setTitle("");
      setAuthor("");
      setCoverFile(null);
      setMasterPdfFile(null);
      setCoverUrlInput("");
      setMasterPdfUrlInput("");
      if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl);
      setCoverPreviewUrl(null);
      onUnsavedChange?.(false);

      notify(
        `✓ "${effectiveTitle}" মূল বইটি সফলভাবে সেভ হয়েছে! এখন ধাপ ২ থেকে অধ্যায় ১, ২, ৩... (PDF অথবা সরাসরি .md টেক্সট) যোগ করুন।`
      );
      onBookCreated(bookId);
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setBusy(false);
      setProgressMsg(null);
    }
  };

  const activeCoverPreview = coverPreviewUrl || coverUrlInput.trim() || null;

  return (
    <Card className="border-2 border-emerald-700/30">
      <form onSubmit={saveCoreBook} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-slate-200">
          <div>
            <h3 className="text-base font-bold text-[#0F5132]">
              ➕ ধাপ ১: নতুন মূল বইয়ের মেটাডেটা ও কভার সেভ করুন (অধ্যায় ছাড়াই সেভ হবে)
            </h3>
            <p className="text-xs text-slate-600">
              এখানে কোনো অধ্যায় আপলোড করা বাধ্যতামূলক নয়। আগে মূল বইটি সেভ করুন, এরপর স্বয়ংক্রিয়ভাবে <strong>ধাপ ২ (অধ্যায় আপলোডার)</strong> খুলে যাবে।
            </p>
          </div>
          <Btn type="submit" busy={busy} className="px-5 py-2.5 text-sm font-extrabold shadow">
            <Save className="w-4 h-4" /> 💾 মূল বই সেভ করুন (ধাপ ১)
          </Btn>
        </div>

        {hasUnsavedInputs && (
          <div className="rounded-xl bg-amber-50 border border-amber-300 px-3.5 py-2 text-xs text-amber-950 font-semibold flex flex-wrap items-center justify-between gap-2">
            <span>🟡 অসংরক্ষিত বইয়ের তথ্য প্রস্তুত আছে — সেভ করতে “💾 মূল বই সেভ করুন (ধাপ ১)” বাটনে ক্লিক করুন।</span>
          </div>
        )}

        <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="text-xs font-bold text-slate-800 uppercase">১. বইয়ের মূল তথ্য (Core Book Metadata)</div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-2">
              <label className="text-xs font-semibold">বই / প্রবন্ধের শিরোনাম *</label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                placeholder="যেমন: Doctoral Proposal Writing"
                className={`${inputCls} bg-white`}
              />
            </div>
            <div>
              <label className="text-xs font-semibold">ক্যাটাগরি (ড্রপডাউন থেকে নির্বাচন করুন) *</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className={`${inputCls} bg-white font-semibold`}
              >
                {selectableCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold">লেখকের নাম</label>
              <input
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                placeholder="যেমন: Peter Samuels"
                className={`${inputCls} bg-white`}
              />
            </div>
            <div>
              <label className="text-xs font-semibold">আনুমানিক মোট অধ্যায় সংখ্যা</label>
              <input
                type="number"
                min={1}
                max={40}
                value={expectedChapters}
                onChange={(e) => setExpectedChapters(Math.max(1, Number(e.target.value) || 1))}
                className={`${inputCls} bg-white`}
              />
            </div>
            <div>
              <label className="text-xs font-semibold">২য়+ বইয়ের ব্যাচ ফি (৳, ১ম বই ফ্রি)</label>
              <input
                type="number"
                min={0}
                value={batchFee}
                onChange={(e) => setBatchFee(Math.max(0, Number(e.target.value) || 0))}
                className={`${inputCls} bg-white`}
              />
            </div>
            <div>
              <label className="text-xs font-semibold">প্রিন্টেড হার্ডকপি মূল্য (৳, ফ্রি হলে ০)</label>
              <input
                type="number"
                min={0}
                value={price}
                onChange={(e) => setPrice(Math.max(0, Number(e.target.value) || 0))}
                className={`${inputCls} bg-white`}
              />
            </div>
            <div>
              <label className="text-xs font-semibold">সার্কেলের ন্যূনতম সদস্যসংখ্যা</label>
              <input
                type="number"
                min={2}
                value={minMembers}
                onChange={(e) => setMinMembers(Math.max(2, Number(e.target.value) || 10))}
                className={`${inputCls} bg-white`}
              />
            </div>
            <div>
              <label className="text-xs font-semibold">সূত্র / লাইসেন্স / অনুমতি নোট (ঐচ্ছিক)</label>
              <input
                value={attribution}
                onChange={(e) => setAttribution(e.target.value)}
                placeholder="যেমন: Open Access / Author Permission"
                className={`${inputCls} bg-white`}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            <div className="border border-dashed border-emerald-700 bg-white rounded-xl p-3 text-xs space-y-2">
              <div className="flex items-start gap-3">
                {activeCoverPreview && (
                  <img
                    src={activeCoverPreview}
                    alt="Cover preview"
                    className="w-12 h-16 rounded-lg object-cover border border-slate-200 shrink-0"
                  />
                )}
                <div className="flex-1 space-y-1.5">
                  <label className="block font-semibold text-[#0F5132] cursor-pointer">
                    🖼️ বইয়ের কভার ছবি / থাম্বনেইল (JPG / PNG / WebP)
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleCoverSelect(e.target.files?.[0] ?? null)}
                      className="mt-1 block w-full text-xs"
                    />
                  </label>
                  <input
                    value={coverUrlInput}
                    onChange={(e) => setCoverUrlInput(e.target.value)}
                    placeholder="অথবা কভার ছবির লিংক (https://...)"
                    className={inputCls}
                  />
                </div>
              </div>
            </div>

            <div className="border border-dashed border-sky-700 bg-white rounded-xl p-3 text-xs space-y-1.5">
              <label className="block font-semibold text-sky-950 cursor-pointer">
                📄 সম্পূর্ণ বইয়ের একক মাস্টার PDF ফাইল (ঐচ্ছিক — পরে অধ্যায়ভিত্তিকও দেওয়া যাবে)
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
              <input
                value={masterPdfUrlInput}
                onChange={(e) => setMasterPdfUrlInput(e.target.value)}
                placeholder="অথবা ক্লাউড PDF লিংক পেস্ট করুন (https://...)"
                className={inputCls}
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-5 text-xs pt-1">
            <label className="flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={firstChapterFree}
                onChange={(e) => setFirstChapterFree(e.target.checked)}
              />
              ১ম অধ্যায় সবাইকে ফ্রি পড়তে দিন
            </label>
            <label className="flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={createDefaultCircle}
                onChange={(e) => setCreateDefaultCircle(e.target.checked)}
              />
              প্রথম স্টাডি সার্কেল (Batch #1) ও লাইভ সেশন রুম স্বয়ংক্রিয়ভাবে তৈরি করুন
            </label>
            <label className="flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={permitted}
                onChange={(e) => setPermitted(e.target.checked)}
              />
              কপিরাইট / ওপেন-অ্যাক্সেস অনুমতি নিশ্চিত করা হয়েছে *
            </label>
          </div>
        </div>

        {progressMsg && (
          <div className="bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-xs font-semibold text-amber-950">
            ⏳ {progressMsg}
          </div>
        )}

        <Btn type="submit" busy={busy} className="w-full py-3 text-sm font-extrabold shadow-md">
          <Save className="w-4 h-4" /> 💾 মূল বই সেভ করুন (ধাপ ১ — এরপর ধাপ ২-এ অধ্যায় যোগ করুন)
        </Btn>
      </form>
    </Card>
  );
}

/* ============================================================================
   2. STEP 2 — UNIFIED CHAPTER 1..N UPLOADER (PDF + DIRECT .MD TEXT + AUDIO)
============================================================================ */
function MultiChapterStudio({
  books,
  chaptersByBook,
  selectedBookId,
  selectedChapterNo,
  onSelectBook,
  onSelectChapterNo,
  onUnsavedChange,
  notify,
  onSaved,
}: {
  books: BookRow[];
  chaptersByBook: Record<string, ChapterRow[]>;
  selectedBookId: string;
  selectedChapterNo: number;
  onSelectBook: (id: string) => void;
  onSelectChapterNo: (no: number) => void;
  onUnsavedChange?: (hasUnsaved: boolean) => void;
  notify: TabProps["notify"];
  onSaved: () => void;
}) {
  const bookId = selectedBookId || books[0]?.id || "";
  const selectedBook = useMemo(() => books.find((b) => b.id === bookId), [books, bookId]);
  const bookChs = useMemo(() => chaptersByBook[bookId] ?? [], [chaptersByBook, bookId]);
  const nextNewChNo = useMemo(
    () => bookChs.reduce((mx, c) => Math.max(mx, c.chapter_no), 0) + 1,
    [bookChs]
  );

  const [chapterTitle, setChapterTitle] = useState("");
  const [chapterType, setChapterType] = useState<"standard" | "long">("standard");
  const [contentMode, setContentMode] = useState<ChapterContentMode>("hybrid");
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
  const [dirtyText, setDirtyText] = useState(false);
  const [busy, setBusy] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const existing = bookChs.find((c) => c.chapter_no === selectedChapterNo);
    if (existing) {
      setChapterTitle(existing.title);
      setChapterType(existing.type === "long" ? "long" : "standard");
      setContentMode(existing.content_mode ?? "hybrid");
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
      setDirtyText(false);
    } else {
      setChapterTitle(`অধ্যায় ${selectedChapterNo}`);
      setChapterType("standard");
      setContentMode("hybrid");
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
      setDirtyText(false);
    }
  }, [bookId, selectedChapterNo, bookChs]);

  const hasUnsavedChapterDraft = Boolean(chapterPdfFile || audioFile || dirtyText);

  useEffect(() => {
    onUnsavedChange?.(hasUnsavedChapterDraft);
    return () => {
      onUnsavedChange?.(false);
    };
  }, [hasUnsavedChapterDraft, onUnsavedChange]);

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
      setDirtyText(true);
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
    setDirtyText(true);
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
    const hasText = text.trim().length > 0;
    const hasPdf = Boolean(chapterPdfFile || chapterPdfUrl.trim() || selectedBook?.pdf_url?.trim());

    if (!hasText && !hasPdf && !audioFile && !audioUrl.trim()) {
      notify(
        "অধ্যায়ের জন্য অন্তত PDF ফাইল আপলোড করুন অথবা নিচে সরাসরি Markdown (.md) / টেক্সট কপি-পেস্ট করুন।",
        "err"
      );
      return;
    }

    // Automatically resolve the cleanest content mode so neither PDF-only nor Markdown-only saves ever fail
    let effectiveMode: ChapterContentMode = contentMode;
    if (contentMode === "hybrid") {
      if (hasText && hasPdf) effectiveMode = "hybrid";
      else if (hasText) effectiveMode = "text";
      else if (hasPdf) effectiveMode = "pdf";
    } else if (contentMode === "text" && !hasText && hasPdf) {
      effectiveMode = "pdf";
    } else if (contentMode === "pdf" && hasText && !hasPdf) {
      effectiveMode = "text";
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
        p_content_mode: effectiveMode,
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
      setDirtyText(false);
      onUnsavedChange?.(false);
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
      {/* Top Action Header with Save Button */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-slate-200">
        <div>
          <h3 className="text-base font-bold text-[#0F5132]">
            📑 ধাপ ২: অধ্যায় আপলোডার — PDF আপলোড + সরাসরি Markdown (.md) টেক্সট কপি-পেস্ট + অডিও সিঙ্ক
          </h3>
          <p className="text-xs text-slate-600">
            নিচে যেকোনো অধ্যায়ে <strong>PDF ফাইল</strong> আপলোড করুন, অথবা সরাসরি <strong>Markdown (.md) / টেক্সট কপি-পেস্ট</strong> করুন (অথবা দুটোই একসাথে দিন)।
          </p>
        </div>
        <Btn onClick={saveChapter} busy={busy} className="px-5 py-2.5 text-sm font-extrabold shadow">
          <Save className="w-4 h-4" /> 💾 অধ্যায় {selectedChapterNo} সংরক্ষণ করুন
        </Btn>
      </div>

      {hasUnsavedChapterDraft && (
        <div className="rounded-xl bg-amber-50 border border-amber-300 px-3.5 py-2 text-xs text-amber-950 font-semibold">
          🟡 অধ্যায় {selectedChapterNo}-এ অসংরক্ষিত ফাইল বা টেক্সট আছে — সেভ করতে <strong>“💾 অধ্যায় {selectedChapterNo} সংরক্ষণ করুন”</strong> বাটনে ক্লিক করুন।
        </div>
      )}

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
            <label className="text-[11px] font-bold text-slate-600">রিডার ডিসপ্লে মোড (অটোমেটিক)</label>
            <select value={contentMode} onChange={(e) => setContentMode(e.target.value as ChapterContentMode)} className={`${inputCls} bg-white`}>
              <option value="hybrid">📚 হাইব্রিড / অটো (PDF + .md টেক্সট উভয়ই)</option>
              <option value="text">📝 সরাসরি টেক্সট (Read-Along)</option>
              <option value="pdf">📄 শুধু PDF (অধ্যায় PDF)</option>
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
          <input
            value={chapterTitle}
            onChange={(e) => {
              setChapterTitle(e.target.value);
              setDirtyText(true);
            }}
            className={inputCls}
          />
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

      {/* File Upload Strip: Chapter PDF + Chapter Audio ALWAYS AVAILABLE */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
        <label className="border border-dashed border-sky-700 bg-sky-50/40 rounded-xl p-3 cursor-pointer space-y-1">
          <div className="font-bold text-sky-950">
            📄 অধ্যায় {selectedChapterNo}-এর আলাদা PDF আপলোড {chapterPdfUrl ? "(✓ পূর্বের PDF আছে)" : "(ঐচ্ছিক)"}
          </div>
          <input
            type="file"
            accept="application/pdf"
            onChange={(e) => setChapterPdfFile(e.target.files?.[0] ?? null)}
            className="block w-full text-[11px]"
          />
          {chapterPdfFile && (
            <div className="text-[11px] font-bold text-emerald-800">✓ নির্বাচিত: {chapterPdfFile.name}</div>
          )}
        </label>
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
          {audioFile && (
            <div className="text-[11px] font-bold text-emerald-800">✓ নির্বাচিত: {audioFile.name}</div>
          )}
        </label>
      </div>

      {/* Direct Markdown (.md) / Text Copy-Paste & Live Word-by-Word Timestamp Studio ALWAYS AVAILABLE */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <label className="font-semibold text-slate-700">
              ✍️ অধ্যায় {selectedChapterNo}-এর মূল পাঠ্য / Markdown (.md) কপি-পেস্ট ({cues.length}টি শব্দ)
            </label>
            <div className="flex items-center gap-2">
              <label className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 cursor-pointer font-semibold">
                📂 .txt / .md লোড
                <input
                  type="file"
                  accept=".txt,.md,text/plain,text/markdown"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      setImportedCues(null);
                      setText(await f.text());
                      setDirtyText(true);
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
              setDirtyText(true);
            }}
            placeholder="এখানে অধ্যায়ের সম্পূর্ণ টেক্সট বা Markdown (.md) সরাসরি লিখুন বা কপি-পেস্ট করুন..."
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

      {/* Flash Notes & Writing Task Prompt Editor */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
        <div className="space-y-1">
          <label className="text-xs font-bold text-slate-700">📌 অধ্যায়ের ফ্ল্যাশ নোট (প্রতি লাইনে ১টি মূল পয়েন্ট)</label>
          <textarea
            rows={3}
            value={flashNotesText}
            onChange={(e) => {
              setFlashNotesText(e.target.value);
              setDirtyText(true);
            }}
            placeholder="পয়েন্ট ১&#10;পয়েন্ট ২"
            className={`${inputCls} text-xs bg-white`}
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-bold text-slate-700">✍️ গবেষণা রাইটিং টাস্ক নির্দেশনা (Writing Prompt)</label>
          <textarea
            rows={2}
            value={writingPrompt}
            onChange={(e) => {
              setWritingPrompt(e.target.value);
              setDirtyText(true);
            }}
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
        <Btn onClick={saveChapter} busy={busy} className="flex-1 py-3 text-sm font-extrabold shadow-md">
          <Save className="w-4 h-4" /> 💾 {isCreatingNew ? `নতুন অধ্যায় ${selectedChapterNo} তৈরি ও সংরক্ষণ করুন` : `অধ্যায় ${selectedChapterNo}-এর সব পরিবর্তন সংরক্ষণ করুন`}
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
  existingCategories,
  notify,
  onClose,
  onSaved,
}: {
  book: BookRow;
  existingCategories: string[];
  notify: TabProps["notify"];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState(book.title);
  const [author, setAuthor] = useState(book.author);
  const [category, setCategory] = useState(book.category);
  const selectableCategories = useMemo(
    () => buildBookCategoryOptions(existingCategories, category),
    [existingCategories, category]
  );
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
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className={`${inputCls} bg-white font-semibold`}
              >
                {selectableCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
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
