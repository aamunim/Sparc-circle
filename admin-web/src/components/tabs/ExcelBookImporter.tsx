"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  FileUp,
  ImagePlus,
  Layers,
  Rocket,
  Save,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react";
import { buildBookCategoryOptions } from "@/lib/bookCategories";
import { friendlyError, server } from "@/lib/server";
import { buildFallbackBookCoverDataUri } from "@/lib/webappData";
import {
  buildMasterXlsxAiPrompt,
  mergeParsedMasterWorkbooks,
  parseSparcBookXlsx,
  type ParsedMasterBookWorkbook,
} from "@/lib/xlsxBookParser";
import { Btn, Card, Pill, inputCls } from "@/components/ui";

interface BookOption {
  id: string;
  title: string;
  author: string;
  category?: string;
}

interface Props {
  existingBooks: BookOption[];
  notify: (msg: string, tone?: "ok" | "err") => void;
  onImported: (bookId: string) => void;
  onUnsavedChange?: (hasUnsaved: boolean) => void;
}

type PreviewTab = "chapters" | "config" | "matrix" | "terms" | "questions" | "practical";

async function uploadBookAssetToStorage(folder: "books" | "covers", file: File): Promise<string> {
  const sb = server();
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const path = `${folder}/${Date.now()}_${Math.floor(Math.random() * 1000)}_${safeName}`;
  const up = await sb.storage.from("sparc-books").upload(path, file, { upsert: true });
  if (up.error) {
    if (folder === "covers" && file.type.startsWith("image/")) {
      return await fileToCompressedDataUri(file);
    }
    throw up.error;
  }
  return sb.storage.from("sparc-books").getPublicUrl(path).data.publicUrl;
}

function fileToCompressedDataUri(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("কভার ছবি পড়া যায়নি।"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => resolve(String(reader.result ?? ""));
      img.onload = () => {
        const maxW = 480;
        const scale = img.width > maxW ? maxW / img.width : 1;
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(String(reader.result ?? ""));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/webp", 0.86));
      };
      img.src = String(reader.result ?? "");
    };
    reader.readAsDataURL(file);
  });
}

function cleanBookTitleFromFilename(fileName: string): string {
  return fileName
    .replace(/\.(pdf|xlsx)$/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export default function ExcelBookImporter({
  existingBooks,
  notify,
  onImported,
  onUnsavedChange,
}: Props) {
  const [loadedWorkbooks, setLoadedWorkbooks] = useState<
    { name: string; wb: ParsedMasterBookWorkbook }[]
  >([]);
  const [parsed, setParsed] = useState<ParsedMasterBookWorkbook | null>(null);
  const [parseErr, setParseErr] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);

  // AI Prompt Studio drawer state
  const [promptOpen, setPromptOpen] = useState(false);
  const [promptBookTitle, setPromptBookTitle] = useState("");
  const [promptAuthor, setPromptAuthor] = useState("");
  const [promptChapters, setPromptChapters] = useState<string>("");

  // Always-editable Book Metadata (auto-populated from .xlsx or PDF filename, OR typed directly)
  const [bookTitleInput, setBookTitleInput] = useState<string>("");
  const [bookAuthorInput, setBookAuthorInput] = useState<string>("");
  const [bookCategoryInput, setBookCategoryInput] = useState<string>("Research Methods");
  const [totalChaptersInput, setTotalChaptersInput] = useState<number>(1);

  // Import configuration & One-Stop Assets (Cover + PDF + Promo + Batch Fee)
  const [targetMode, setTargetMode] = useState<"new" | "existing">("new");
  const [targetBookId, setTargetBookId] = useState<string>(existingBooks[0]?.id ?? "");

  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfUrlOverride, setPdfUrlOverride] = useState<string>("");

  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreviewDataUri, setCoverPreviewDataUri] = useState<string>("");
  const [coverUrlOverride, setCoverUrlOverride] = useState<string>("");

  const [batchFeeOverride, setBatchFeeOverride] = useState<number>(250);
  const [promoBadgeBn, setPromoBadgeBn] = useState<string>("🔥 নতুন ব্যাচে ভর্তি চলছে");
  const [promoHeadlineBn, setPromoHeadlineBn] = useState<string>("");
  const [quizModeOverride, setQuizModeOverride] = useState<
    "instant_per_question" | "instant_on_submit" | "delayed_publish"
  >("instant_per_question");
  const [arcadeEnabledOverride, setArcadeEnabledOverride] = useState<boolean>(true);

  const [createDefaultCircle, setCreateDefaultCircle] = useState<boolean>(true);
  const [replaceQuestions, setReplaceQuestions] = useState<boolean>(true);
  const [previewTab, setPreviewTab] = useState<PreviewTab>("chapters");
  const [importing, setImporting] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<string>("");

  const categoryOptions = useMemo(
    () =>
      buildBookCategoryOptions(
        existingBooks.map((b) => b.category),
        bookCategoryInput
      ),
    [existingBooks, bookCategoryInput]
  );

  const hasUnsavedSelection =
    Boolean(parsed) ||
    loadedWorkbooks.length > 0 ||
    Boolean(coverFile) ||
    Boolean(pdfFile) ||
    Boolean(bookTitleInput.trim()) ||
    Boolean(coverUrlOverride.trim()) ||
    Boolean(pdfUrlOverride.trim());

  useEffect(() => {
    onUnsavedChange?.(hasUnsavedSelection);
  }, [hasUnsavedSelection, onUnsavedChange]);

  const activePromptText = buildMasterXlsxAiPrompt({
    bookTitle: promptBookTitle.trim() || bookTitleInput.trim() || undefined,
    author: promptAuthor.trim() || bookAuthorInput.trim() || undefined,
    totalChapters: Number(promptChapters) > 0 ? Number(promptChapters) : undefined,
  });

  const copyMasterPrompt = async () => {
    try {
      await navigator.clipboard.writeText(activePromptText);
      notify(
        "🤖 মাস্টার এক্সেল (.xlsx) AI প্রম্পট কপি হয়েছে! এখন ChatGPT / Claude / Gemini-তে বইয়ের PDF যুক্ত করে পেস্ট করুন।",
        "ok"
      );
    } catch {
      setPromptOpen(true);
      notify("প্রম্পট বক্স খোলা হয়েছে—সেখান থেকে কপি করুন।", "ok");
    }
  };

  const applySyncedOverridesFromMerged = (merged: ParsedMasterBookWorkbook, isFirstLoad: boolean) => {
    setBookTitleInput(merged.book.title || "");
    setBookAuthorInput(merged.book.author || "");
    setBookCategoryInput(merged.book.category || "Research Methods");
    setTotalChaptersInput(Math.max(1, merged.book.total_chapters || merged.chapters.length || 1));

    if (isFirstLoad) {
      if (merged.book.pdf_url) setPdfUrlOverride(merged.book.pdf_url);
      if (merged.book.cover_url) setCoverUrlOverride(merged.book.cover_url);
      setBatchFeeOverride(merged.book.batch_fee_bdt ?? 250);
      setPromoBadgeBn(merged.book.promo_badge_bn || "🔥 নতুন ব্যাচে ভর্তি চলছে");
      setPromoHeadlineBn(
        merged.book.promo_headline_bn ||
          `“${merged.book.title}” বইয়ের অধ্যায়ভিত্তিক অনুশীলনী, কুইজ ও লাইভ স্টাডি ব্যাচে যুক্ত হোন।`
      );
      setQuizModeOverride(merged.book.quiz_mode ?? "instant_per_question");
      setArcadeEnabledOverride(merged.book.arcade_enabled !== false);
    }

    const match = existingBooks.find(
      (b) => b.title.trim().toLowerCase() === merged.book.title.trim().toLowerCase()
    );
    if (match) {
      setTargetMode("existing");
      setTargetBookId(match.id);
    } else if (isFirstLoad) {
      setTargetMode("new");
    }
  };

  const handleExcelFiles = async (files: File[], appendToCurrent = false) => {
    if (!files || files.length === 0) return;
    setParsing(true);
    setParseErr(null);
    try {
      const newlyParsed: { name: string; wb: ParsedMasterBookWorkbook }[] = [];
      for (const file of files) {
        const ab = await file.arrayBuffer();
        const wb = await parseSparcBookXlsx(ab);
        newlyParsed.push({ name: file.name, wb });
      }

      const combinedList = appendToCurrent ? [...loadedWorkbooks, ...newlyParsed] : newlyParsed;
      const merged = mergeParsedMasterWorkbooks(combinedList.map((item) => item.wb));

      setLoadedWorkbooks(combinedList);
      setParsed(merged);
      applySyncedOverridesFromMerged(merged, !appendToCurrent || loadedWorkbooks.length === 0);

      notify(
        combinedList.length > 1
          ? `✓ ${combinedList.length}টি .xlsx খণ্ড মার্জ হয়ে "${merged.book.title}" প্রস্তুত (${merged.stats.totalChapters}টি অধ্যায়, ${merged.stats.totalQuestions}টি প্রশ্ন)! এখন "💾 বই সেভ ও প্রকাশ করুন" বাটনে চাপুন।`
          : `✓ "${merged.book.title}" সফলভাবে লোড হয়েছে (${merged.stats.totalChapters}টি অধ্যায়, ${merged.stats.totalQuestions}টি প্রশ্ন)! এখন "💾 বই সেভ ও প্রকাশ করুন" বাটনে চাপুন।`,
        "ok"
      );
    } catch (er) {
      if (!appendToCurrent) {
        setParsed(null);
        setLoadedWorkbooks([]);
      }
      setParseErr(friendlyError(er));
    } finally {
      setParsing(false);
    }
  };

  const handleCoverFileSelect = async (file: File | null) => {
    setCoverFile(file);
    if (!file) {
      setCoverPreviewDataUri("");
      return;
    }
    try {
      const previewUri = await fileToCompressedDataUri(file);
      setCoverPreviewDataUri(previewUri);
      notify(`✓ কভার ছবি নির্বাচিত: ${file.name} — সংরক্ষণ করতে "💾 বই সেভ ও প্রকাশ করুন" বাটনে চাপুন।`, "ok");
    } catch {
      setCoverPreviewDataUri("");
    }
  };

  const handlePdfFileSelect = (file: File | null) => {
    setPdfFile(file);
    if (!file) return;
    if (!parsed && !bookTitleInput.trim()) {
      const guessedTitle = cleanBookTitleFromFilename(file.name);
      if (guessedTitle) {
        setBookTitleInput(guessedTitle);
        if (!promoHeadlineBn.trim()) {
          setPromoHeadlineBn(
            `“${guessedTitle}” বইয়ের অধ্যায়ভিত্তিক অনুশীলনী, কুইজ ও লাইভ স্টাডি ব্যাচে যুক্ত হোন।`
          );
        }
      }
    }
    notify(`✓ বইয়ের PDF নির্বাচিত: ${file.name} — সংরক্ষণ করতে "💾 বই সেভ ও প্রকাশ করুন" বাটনে চাপুন।`, "ok");
  };

  const clearLoadedWorkbooks = () => {
    setLoadedWorkbooks([]);
    setParsed(null);
    setParseErr(null);
  };

  const handleSaveAndPublishBook = async () => {
    const existingTarget =
      targetMode === "existing" ? existingBooks.find((b) => b.id === targetBookId) : undefined;

    const effectiveTitle =
      bookTitleInput.trim() ||
      parsed?.book.title?.trim() ||
      existingTarget?.title?.trim() ||
      (pdfFile ? cleanBookTitleFromFilename(pdfFile.name) : "") ||
      (loadedWorkbooks[0]?.name ? cleanBookTitleFromFilename(loadedWorkbooks[0].name) : "");

    if (!effectiveTitle) {
      notify(
        "বই সেভ করার আগে মাস্টার .xlsx ফাইল নির্বাচন করুন অথবা নিচের বক্সে বইয়ের শিরোনাম লিখুন।",
        "err"
      );
      return;
    }

    const effectiveAuthor =
      bookAuthorInput.trim() ||
      parsed?.book.author?.trim() ||
      existingTarget?.author?.trim() ||
      "SPARC Author";

    const effectiveCategory =
      bookCategoryInput.trim() || parsed?.book.category?.trim() || "Research Methods";

    setImporting(true);
    setStatusMsg("ফাইল ও বইয়ের তথ্য সার্ভারে সেভ হচ্ছে…");
    try {
      let finalPdfUrl = pdfUrlOverride.trim() || parsed?.book.pdf_url || "";
      if (pdfFile) {
        setStatusMsg(`বইয়ের মূল PDF (${pdfFile.name}) আপলোড হচ্ছে…`);
        finalPdfUrl = await uploadBookAssetToStorage("books", pdfFile);
      }

      let finalCoverUrl = coverUrlOverride.trim() || parsed?.book.cover_url || "";
      if (coverFile) {
        setStatusMsg(`বইয়ের কভার ছবি (${coverFile.name}) আপলোড হচ্ছে…`);
        finalCoverUrl = await uploadBookAssetToStorage("covers", coverFile);
      }

      // If .xlsx is parsed, import all parsed chapters; otherwise save the core book metadata cleanly without forcing dummy chapters!
      const safeChapterCount = Math.min(Math.max(1, Number(totalChaptersInput) || 1), 40);
      const chaptersPayload = parsed ? parsed.chapters : [];

      const baseBook = parsed?.book ?? {
        subtitle: "SPARC Study Circle Edition",
        publisher_info: "",
        isbn_doi: "",
        suggested_pace: "1 chapter every 10-14 days",
        ownership_type: "sparc_inhouse",
        mentor_name: "SPARC Assigned Supervisor",
        registration_fee_bdt: 0,
        is_free_batch_eligible: true,
        commission_rate_percent: 0,
        is_first_chapter_free: true,
        circle_access: "open" as const,
        min_members_to_start: 10,
        max_members_limit: 25,
        promo_badge_en: "🔥 New Batch Enrolling",
        promo_headline_en: `Join the guided chapter-by-chapter study batch for "${effectiveTitle}".`,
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
        },
      };

      const payload = {
        book: {
          ...baseBook,
          title: effectiveTitle,
          author: effectiveAuthor,
          category: effectiveCategory,
          total_chapters: parsed
            ? Math.max(parsed.book.total_chapters, parsed.chapters.length, safeChapterCount)
            : safeChapterCount,
          pdf_url: finalPdfUrl,
          cover_url: finalCoverUrl,
          batch_fee_bdt: Math.max(0, Number(batchFeeOverride) || 0),
          promo_badge_bn: promoBadgeBn.trim() || "🔥 নতুন ব্যাচে ভর্তি চলছে",
          promo_headline_bn:
            promoHeadlineBn.trim() ||
            `“${effectiveTitle}” বইয়ের অধ্যায়ভিত্তিক অনুশীলনী, কুইজ ও লাইভ স্টাডি ব্যাচে যুক্ত হোন।`,
          quiz_mode: quizModeOverride,
          arcade_enabled: arcadeEnabledOverride,
          rules_config: {
            ...baseBook.rules_config,
            quiz_mode: quizModeOverride,
            arcade_enabled: arcadeEnabledOverride,
          },
        },
        chapters: chaptersPayload,
      };

      setStatusMsg(`"${effectiveTitle}" ডেটাবেসে সেভ ও প্রকাশ করা হচ্ছে…`);
      const { data, error } = await server().rpc("import_master_book_workbook_rpc", {
        p_payload: payload,
        p_target_book_id: targetMode === "existing" && targetBookId ? targetBookId : null,
        p_create_default_circle: createDefaultCircle,
        p_replace_questions: parsed ? replaceQuestions : false,
      });
      if (error) throw error;

      const out = (data ?? {}) as {
        book_id?: string;
        book_title?: string;
        chapters_upserted?: number;
        total_book_chapters?: number;
        questions_imported?: number;
        batch_name?: string | null;
      };

      // Reset unsaved draft flags cleanly before switching back to catalog
      setStatusMsg("");
      setLoadedWorkbooks([]);
      setParsed(null);
      setCoverFile(null);
      setPdfFile(null);
      onUnsavedChange?.(false);

      notify(
        `🎉 "${out.book_title ?? effectiveTitle}" সফলভাবে সার্ভারে সেভ হয়েছে!${
          (out.chapters_upserted ?? 0) > 0 ? ` (${out.chapters_upserted}টি অধ্যায়` : " (মূল বই সংরক্ষিত"
        }${(out.questions_imported ?? 0) > 0 ? `, ${out.questions_imported}টি প্রশ্ন)` : ")"}`,
        "ok"
      );
      onImported(out.book_id ?? "");
    } catch (er) {
      setStatusMsg("");
      notify(friendlyError(er), "err");
    } finally {
      setImporting(false);
    }
  };

  const previewCoverSrc =
    coverPreviewDataUri ||
    coverUrlOverride.trim() ||
    parsed?.book.cover_url ||
    buildFallbackBookCoverDataUri(
      bookTitleInput.trim() || parsed?.book.title || "SPARC New Book",
      bookAuthorInput.trim() || parsed?.book.author || "SPARC Study Circle",
      0
    );

  return (
    <div className="space-y-5">
      {/* Top Banner + 1-Click Master AI Prompt & Official .xlsx Template Download */}
      <Card className="bg-gradient-to-r from-[#0F5132] via-emerald-800 to-teal-900 text-white border-0 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-400/20 text-amber-200 border border-amber-300/30">
              <Sparkles className="w-3.5 h-3.5" /> ওয়ান-স্টপ মাস্টার এক্সেল বুক লঞ্চপ্যাড (.xlsx)
            </span>
            <h3 className="text-lg font-bold">
              AI প্রম্পট দিয়ে বইয়ের মাস্টার Excel তৈরি করুন এবং নিচের Save বাটনে চাপ দিয়ে পুরো অ্যাপে সেট করুন
            </h3>
            <p className="text-xs text-emerald-100 leading-relaxed">
              ১. মাস্টার AI প্রম্পট কপি করে ChatGPT/Claude/Gemini-তে বইয়ের PDF যুক্ত করুন → ২. নিচে .xlsx ফাইল, কভার ছবি ও PDF নির্বাচন করুন → ৩. ফাইল নির্বাচনের পর ঠিক নিচের সবুজ &ldquo;💾 বই সেভ ও প্রকাশ করুন&rdquo; বাটনে ক্লিক করে সার্ভারে সেভ করুন।
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={copyMasterPrompt}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-emerald-50 text-[#0F5132] text-xs font-extrabold shadow transition cursor-pointer"
            >
              <Copy className="w-4 h-4" /> 🤖 ১-ক্লিক মাস্টার AI প্রম্পট কপি
            </button>

            <button
              type="button"
              onClick={() => setPromptOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-emerald-950/60 hover:bg-emerald-950 text-emerald-100 border border-emerald-400/30 text-xs font-bold transition cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" /> প্রম্পট কাস্টমাইজ
            </button>

            <a
              href="/templates/SPARC_Book_Upload_Template.xlsx"
              download="SPARC_Book_Upload_Template.xlsx"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold shadow transition"
            >
              <Download className="w-4 h-4" /> অফিসিয়াল .xlsx টেমপ্লেট ডাউনলোড
            </a>
          </div>
        </div>

        {/* Expandable Master AI Prompt Studio */}
        {promptOpen && (
          <div className="mt-3 pt-3 border-t border-emerald-600/50 space-y-2.5 text-slate-900 bg-white rounded-xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-extrabold text-[#0F5132]">
                🤖 নতুন বইয়ের অধ্যায়ভিত্তিক এক্সারসাইজ, কুইজ ও ৭-শিট মাস্টার Excel তৈরির AI প্রম্পট
              </p>
              <button
                type="button"
                onClick={copyMasterPrompt}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F5132] text-white text-xs font-bold cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" /> সম্পূর্ণ প্রম্পট কপি করুন
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-xs">
              <input
                value={promptBookTitle}
                onChange={(e) => setPromptBookTitle(e.target.value)}
                placeholder="ঐচ্ছিক: নতুন বইয়ের নাম (যেমন: Research Design)"
                className={inputCls}
              />
              <input
                value={promptAuthor}
                onChange={(e) => setPromptAuthor(e.target.value)}
                placeholder="ঐচ্ছিক: লেখকের নাম"
                className={inputCls}
              />
              <input
                type="number"
                min={1}
                value={promptChapters}
                onChange={(e) => setPromptChapters(e.target.value)}
                placeholder="ঐচ্ছিক: মোট অধ্যায় সংখ্যা (যেমন: 10)"
                className={inputCls}
              />
            </div>
            <textarea
              readOnly
              rows={9}
              value={activePromptText}
              className={`${inputCls} font-mono text-[11px] bg-slate-50 leading-relaxed`}
            />
          </div>
        )}
      </Card>

      {/* Step 1: One-Stop 3-Box Upload Strip WITH DIRECT INLINE SAVE BAR */}
      <Card className="space-y-4 border-2 border-emerald-300">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Box 1: Excel File(s) Input + Multi-Batch Merge */}
          <div className="space-y-2">
            <label className="border-2 border-dashed border-emerald-400 bg-emerald-50/50 hover:bg-emerald-50 rounded-2xl p-5 flex flex-col items-center justify-center text-center cursor-pointer transition space-y-2 min-h-[168px]">
              <FileSpreadsheet className="w-8 h-8 text-[#0F5132]" />
              <div className="space-y-0.5">
                <p className="text-xs font-extrabold text-slate-900">
                  {parsing
                    ? "এক্সেল শিট বিশ্লেষণ করা হচ্ছে…"
                    : loadedWorkbooks.length > 0
                    ? `✓ ${loadedWorkbooks.length}টি .xlsx ফাইল লোড হয়েছে`
                    : "১. এখানে ক্লিক করে মাস্টার .xlsx ফাইল নির্বাচন করুন"}
                </p>
                <p className="text-[11px] text-slate-500">
                  একক পূর্ণাঙ্গ ফাইল অথবা একাধিক অধ্যায়-খণ্ড একসাথে সিলেক্ট করতে পারবেন
                </p>
              </div>
              <input
                type="file"
                multiple
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(e) => {
                  const picked = Array.from(e.target.files ?? []);
                  e.currentTarget.value = "";
                  handleExcelFiles(picked, false);
                }}
                className="hidden"
              />
            </label>

            {loadedWorkbooks.length > 0 && (
              <div className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-1.5 text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="font-bold text-emerald-950">
                    লোডকৃত ফাইল ({loadedWorkbooks.length}):
                  </span>
                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0F5132] text-white font-bold cursor-pointer">
                      <Layers className="w-3 h-3" /> + খণ্ড মার্জ
                      <input
                        type="file"
                        multiple
                        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                        onChange={(e) => {
                          const picked = Array.from(e.target.files ?? []);
                          e.currentTarget.value = "";
                          handleExcelFiles(picked, true);
                        }}
                        className="hidden"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={clearLoadedWorkbooks}
                      className="text-red-700 hover:underline font-semibold inline-flex items-center gap-0.5 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" /> রিসেট
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">
                  {loadedWorkbooks.map((item, idx) => (
                    <span
                      key={`${item.name}-${idx}`}
                      className="px-2 py-0.5 rounded bg-white border border-emerald-200 text-slate-700 font-medium"
                    >
                      📊 {item.name} ({item.wb.chapters.length} অধ্যায়)
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Box 2: Book Cover Thumbnail Image Uploader + Live Preview */}
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex gap-3 items-start">
            <img
              src={previewCoverSrc}
              alt="Book Cover Preview"
              className="w-20 h-28 rounded-xl object-cover border border-slate-300 shadow-sm shrink-0 bg-white"
            />
            <div className="space-y-2 min-w-0 flex-1">
              <p className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <ImagePlus className="w-4 h-4 text-[#0F5132] shrink-0" /> ২. বইয়ের কভার ছবি (থাম্বনেইল)
              </p>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => handleCoverFileSelect(e.target.files?.[0] ?? null)}
                className="text-[11px] w-full text-slate-700 file:mr-2 file:px-2.5 file:py-1 file:rounded-lg file:border-0 file:bg-[#0F5132] file:text-white file:font-semibold file:cursor-pointer"
              />
              {coverFile && (
                <p className="text-[11px] font-bold text-emerald-800 truncate">
                  ✓ নির্বাচিত: {coverFile.name}
                </p>
              )}
              <input
                value={coverUrlOverride}
                onChange={(e) => setCoverUrlOverride(e.target.value)}
                placeholder="অথবা কভার ছবির লিংক (https://...)"
                className={`${inputCls} text-xs`}
              />
              <p className="text-[10px] text-slate-500">
                লাইব্রেরি কার্ড ও প্রমো ব্যানারে এই বইয়ের ছবিটি দেখাবে।
              </p>
            </div>
          </div>

          {/* Box 3: Book Master PDF Attachment */}
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
            <p className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
              <FileUp className="w-4 h-4 text-[#0F5132]" /> ৩. বইয়ের মূল PDF সংযুক্ত করুন (ঐচ্ছিক)
            </p>
            <input
              type="file"
              accept="application/pdf,.pdf"
              onChange={(e) => handlePdfFileSelect(e.target.files?.[0] ?? null)}
              className="text-[11px] w-full text-slate-700 file:mr-2.5 file:px-3 file:py-1.5 file:rounded-lg file:border-0 file:bg-[#0F5132] file:text-white file:font-semibold file:cursor-pointer"
            />
            {pdfFile && (
              <p className="text-[11px] font-bold text-emerald-800 truncate">
                ✓ নির্বাচিত PDF: {pdfFile.name}
              </p>
            )}
            <input
              value={pdfUrlOverride}
              onChange={(e) => setPdfUrlOverride(e.target.value)}
              placeholder="অথবা ক্লাউড PDF লিংক পেস্ট করুন (https://...)"
              className={`${inputCls} text-xs`}
            />
            <p className="text-[10px] text-slate-500">
              এক ক্লিকে বইয়ের PDF আপলোড ও সব অধ্যায়ের সাথে যুক্ত হয়ে সেভ হবে।
            </p>
          </div>
        </div>

        {parseErr && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{parseErr}</span>
          </div>
        )}

        {/* DIRECT INLINE SAVE BAR RIGHT INSIDE THE UPLOAD CARD */}
        <div
          className={`p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
            hasUnsavedSelection
              ? "bg-amber-50 border-amber-300"
              : "bg-emerald-50/60 border-emerald-200"
          }`}
        >
          <div className="text-xs space-y-0.5 max-w-2xl">
            {hasUnsavedSelection ? (
              <p className="font-extrabold text-amber-950">
                🟡 অসংরক্ষিত ফাইল/তথ্য প্রস্তুত আছে — সার্ভারে স্থায়ীভাবে সংরক্ষণ করতে ডান পাশের “💾 বই সেভ ও প্রকাশ করুন” বাটনে ক্লিক করুন (Refresh চাপলে ফাইল সেভ হবে না)।
              </p>
            ) : (
              <p className="font-semibold text-slate-700">
                ℹ️ উপরে মাস্টার .xlsx ফাইল (অথবা নিচে বইয়ের নাম + কভার/PDF) নির্বাচন করে ডান পাশের “💾 বই সেভ ও প্রকাশ করুন” বাটনে ক্লিক করুন।
              </p>
            )}
            {statusMsg && <p className="text-emerald-900 font-bold">⏳ {statusMsg}</p>}
          </div>

          <Btn
            busy={importing}
            onClick={handleSaveAndPublishBook}
            className="px-6 py-2.5 text-sm font-extrabold shadow-md"
          >
            <Save className="w-4 h-4 mr-1.5" /> 💾 বই সেভ ও প্রকাশ করুন
          </Btn>
        </div>
      </Card>

      {/* Step 2: ALWAYS-VISIBLE Book Details, Category Dropdown, Validation Preview & Bottom Save */}
      <Card className="space-y-4 border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-1.5">
                <Save className="w-4 h-4 text-[#0F5132]" /> ৪. বইয়ের মেটাডেটা, ক্যাটাগরি ও প্রিভিউ যাচাই
              </h3>
              {parsed ? (
                <Pill tone="emerald">
                  <CheckCircle2 className="w-3 h-3" /> এক্সেল ভ্যালিডেটেড ({parsed.stats.totalChapters} অধ্যায়,{" "}
                  {parsed.stats.totalQuestions} প্রশ্ন)
                </Pill>
              ) : hasUnsavedSelection ? (
                <Pill tone="amber">অসংরক্ষিত ড্রাফট (Save বাটনে চাপুন)</Pill>
              ) : (
                <Pill tone="slate">.xlsx ফাইল অথবা বইয়ের শিরোনাম দিন</Pill>
              )}
            </div>
            <p className="text-xs text-slate-600 mt-0.5">
              মাস্টার .xlsx ফাইল দিলে নিচের ঘরগুলো স্বয়ংক্রিয়ভাবে পূরণ হবে; আর .xlsx ছাড়া শুধু বইয়ের মেটাডেটা, কভার ও PDF-ও সেভ করা যাবে।
            </p>
          </div>
        </div>

        {/* Editable Core Book Info Row with Selectable Category Dropdown */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
          <div className="md:col-span-2">
            <label className="font-bold text-slate-800 block mb-1">বইয়ের শিরোনাম *</label>
            <input
              value={bookTitleInput}
              onChange={(e) => setBookTitleInput(e.target.value)}
              placeholder="বইয়ের নাম লিখুন (মাস্টার .xlsx বা PDF দিলে অটো পূরণ হবে)"
              className={`${inputCls} font-semibold`}
            />
          </div>
          <div>
            <label className="font-bold text-slate-800 block mb-1">লেখকের নাম</label>
            <input
              value={bookAuthorInput}
              onChange={(e) => setBookAuthorInput(e.target.value)}
              placeholder="যেমন: John W. Creswell"
              className={inputCls}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="font-bold text-slate-800 block mb-1">ক্যাটাগরি</label>
              <select
                value={bookCategoryInput}
                onChange={(e) => setBookCategoryInput(e.target.value)}
                className={`${inputCls} bg-white`}
              >
                {categoryOptions.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="font-bold text-slate-800 block mb-1">মোট অধ্যায়</label>
              <input
                type="number"
                min={1}
                max={40}
                value={parsed ? parsed.stats.totalChapters : totalChaptersInput}
                disabled={Boolean(parsed)}
                onChange={(e) =>
                  setTotalChaptersInput(Math.min(40, Math.max(1, Number(e.target.value) || 1)))
                }
                className={inputCls}
              />
            </div>
          </div>
        </div>

        {/* Promo Banner, Batch Fee & Quiz Mode Quick Config */}
        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
          <p className="font-bold text-slate-800">
            ✨ প্রমোশনাল ব্যানার, ২য়+ বই আনলক ফি ও কুইজ সেটিংস
          </p>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
            <div>
              <label className="font-semibold text-slate-700 block mb-0.5">
                ২য়+ বইয়ের ব্যাচ ফি (৳, ১ম বই ফ্রি)
              </label>
              <input
                type="number"
                min={0}
                value={batchFeeOverride}
                onChange={(e) => setBatchFeeOverride(Math.max(0, Number(e.target.value) || 0))}
                className={inputCls}
              />
            </div>
            <div>
              <label className="font-semibold text-slate-700 block mb-0.5">
                প্রমো ব্যাজ (স্লাইডার/পপআপ)
              </label>
              <input
                value={promoBadgeBn}
                onChange={(e) => setPromoBadgeBn(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label className="font-semibold text-slate-700 block mb-0.5">
                কুইজ উত্তর প্রকাশের মোড
              </label>
              <select
                value={quizModeOverride}
                onChange={(e) =>
                  setQuizModeOverride(
                    e.target.value as
                      | "instant_per_question"
                      | "instant_on_submit"
                      | "delayed_publish"
                  )
                }
                className={`${inputCls} bg-white`}
              >
                <option value="instant_per_question">প্রতি প্রশ্নে তাৎক্ষণিক ফলাফল</option>
                <option value="instant_on_submit">সব জমা দেওয়ার পর ফলাফল</option>
                <option value="delayed_publish">পরীক্ষা মোড (উত্তর পরে পাবলিশ)</option>
              </select>
            </div>
            <div className="flex items-end pb-1">
              <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={arcadeEnabledOverride}
                  onChange={(e) => setArcadeEnabledOverride(e.target.checked)}
                />
                🎮 গেমিফাইড আর্কেড সক্রিয়
              </label>
            </div>
          </div>
          <div>
            <label className="font-semibold text-slate-700 block mb-0.5">
              প্রমোশনাল হেডলাইন (অন্য বইয়ের সদস্যদের কাছে এই বইয়ের স্টাডি ব্যাচের বিজ্ঞাপনে দেখাবে)
            </label>
            <input
              value={promoHeadlineBn}
              onChange={(e) => setPromoHeadlineBn(e.target.value)}
              placeholder="এই বইয়ের স্টাডি সার্কেল ব্যাচের আকর্ষণীয় ১ বাক্যের বিবরণ..."
              className={inputCls}
            />
          </div>
        </div>

        {/* Live 7-Sheet Validation & Preview (Shown automatically when .xlsx is loaded) */}
        {parsed && (
          <div className="space-y-3 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap gap-2">
                <Pill tone="blue">ম্যাট্রিক্স: {parsed.stats.readingMatrixRows}</Pill>
                <Pill tone="blue">স্লাইড প্ল্যান: {parsed.stats.slidePlanRows}</Pill>
                <Pill tone="slate">পরিভাষা: {parsed.stats.keyTermsCount}</Pill>
                <Pill tone="slate">শিখনফল (LO): {parsed.stats.learningObjectivesCount}</Pill>
                <Pill tone="amber">প্র্যাকটিক্যাল: {parsed.stats.practicalTasksCount}</Pill>
              </div>
              {loadedWorkbooks.length > 1 && (
                <Pill tone="emerald">{loadedWorkbooks.length}টি খণ্ড মার্জড</Pill>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
              <div className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200 flex items-center justify-between">
                <span className="font-semibold text-slate-800">📖 বইয়ের পৃষ্ঠা নম্বর</span>
                <Pill
                  tone={
                    parsed.qualityChecks.questionsWithPageRef === parsed.qualityChecks.totalQuestions
                      ? "emerald"
                      : "amber"
                  }
                >
                  {parsed.qualityChecks.questionsWithPageRef}/{parsed.qualityChecks.totalQuestions}
                </Pill>
              </div>
              <div className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200 flex items-center justify-between">
                <span className="font-semibold text-slate-800">🌐 দ্বিভাষিক (EN + BN)</span>
                <Pill
                  tone={
                    parsed.qualityChecks.questionsBilingual === parsed.qualityChecks.totalQuestions
                      ? "emerald"
                      : "amber"
                  }
                >
                  {parsed.qualityChecks.questionsBilingual}/{parsed.qualityChecks.totalQuestions}
                </Pill>
              </div>
              <div className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200 flex items-center justify-between">
                <span className="font-semibold text-slate-800">🎮 কুইজ ও আর্কেড উত্তরপত্র</span>
                <Pill
                  tone={
                    parsed.qualityChecks.autoQuestionsWithAnswer ===
                    parsed.qualityChecks.autoQuestionsTotal
                      ? "emerald"
                      : "amber"
                  }
                >
                  {parsed.qualityChecks.autoQuestionsWithAnswer}/
                  {parsed.qualityChecks.autoQuestionsTotal}
                </Pill>
              </div>
              <div className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200 flex items-center justify-between">
                <span className="font-semibold text-slate-800">🔗 ৩-কলাম Matching (E)</span>
                <Pill
                  tone={
                    parsed.qualityChecks.matchingThreeColValid ===
                    parsed.qualityChecks.matchingQuestionsTotal
                      ? "emerald"
                      : "amber"
                  }
                >
                  {parsed.qualityChecks.matchingThreeColValid}/
                  {parsed.qualityChecks.matchingQuestionsTotal}
                </Pill>
              </div>
            </div>

            {parsed.warnings.length > 0 && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-1">
                <p className="font-bold">⚠️ লক্ষণীয় বিষয় ({parsed.warnings.length}):</p>
                <ul className="list-disc pl-5">
                  {parsed.warnings.map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-wrap gap-1.5 bg-slate-100 p-1.5 rounded-xl text-xs font-semibold">
              {(
                [
                  { k: "chapters", l: `অধ্যায় তালিকা (${parsed.chapters.length})` },
                  { k: "config", l: "১. বই ও ব্যাচ কনফিগ" },
                  {
                    k: "matrix",
                    l: `৩. রিডিং ম্যাট্রিক্স ও স্লাইড (${
                      parsed.stats.readingMatrixRows + parsed.stats.slidePlanRows
                    })`,
                  },
                  {
                    k: "terms",
                    l: `৪. পরিভাষা ও LO (${
                      parsed.stats.keyTermsCount + parsed.stats.learningObjectivesCount
                    })`,
                  },
                  { k: "questions", l: `৫. প্রশ্নোত্তর প্রিভিউ (${parsed.stats.totalQuestions})` },
                  { k: "practical", l: `৬. প্র্যাকটিক্যাল টাস্ক (${parsed.stats.practicalTasksCount})` },
                ] as const
              ).map((t) => (
                <button
                  key={t.k}
                  type="button"
                  onClick={() => setPreviewTab(t.k)}
                  className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                    previewTab === t.k
                      ? "bg-white text-[#0F5132] font-bold shadow-xs"
                      : "text-slate-600"
                  }`}
                >
                  {t.l}
                </button>
              ))}
            </div>

            <div className="max-h-80 overflow-y-auto rounded-xl border border-slate-200 p-3.5 bg-slate-50/60 text-xs space-y-2">
              {previewTab === "config" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="p-2.5 bg-white rounded-lg border border-slate-200">
                    <strong>প্রকাশক ও ISBN:</strong> {parsed.book.publisher_info || "—"} •{" "}
                    {parsed.book.isbn_doi || "—"}
                  </div>
                  <div className="p-2.5 bg-white rounded-lg border border-slate-200">
                    <strong>মালিকানা ও ফি:</strong> {parsed.book.ownership_type} • ভর্তি ফি: ৳
                    {parsed.book.registration_fee_bdt} • ২য়+ বই ব্যাচ ফি: ৳{batchFeeOverride}
                  </div>
                  <div className="p-2.5 bg-white rounded-lg border border-slate-200">
                    <strong>ব্যাচ সেটিংস:</strong> {parsed.book.circle_access} (ন্যূনতম{" "}
                    {parsed.book.min_members_to_start}, সর্বোচ্চ {parsed.book.max_members_limit} জন)
                  </div>
                  <div className="p-2.5 bg-white rounded-lg border border-slate-200">
                    <strong>প্রস্তাবিত গতি:</strong> {parsed.book.suggested_pace || "—"}
                  </div>
                </div>
              )}

              {previewTab === "chapters" && (
                <div className="space-y-2">
                  {parsed.chapters.map((ch) => (
                    <div
                      key={ch.chapter_no}
                      className="p-2.5 rounded-lg bg-white border border-slate-200 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div>
                        <p className="font-bold text-slate-900">
                          অধ্যায় {ch.chapter_no}: {ch.title}{" "}
                          {ch.title_en && ch.title_en !== ch.title ? `(${ch.title_en})` : ""}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          ধরন: {ch.type.toUpperCase()} • পৃষ্ঠা: {ch.printed_pages || ch.total_pages}{" "}
                          (PDF: {ch.pdf_pages || "—"}) • পাঠ: {ch.default_reading_minutes} মি. • চেকবক্স
                          সেকশন: {ch.sections.length}টি
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Pill tone={ch.questions.length > 0 ? "emerald" : "slate"}>
                          প্রশ্ন: {ch.questions.length}টি ({ch.computed_total_marks} নম্বর)
                        </Pill>
                        {"title_bn" in ch.practical_task && (
                          <Pill tone="amber">প্র্যাকটিক্যাল যুক্ত</Pill>
                        )}
                        {ch.full_text_content && <Pill tone="blue">পাঠ্য যুক্ত</Pill>}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {previewTab === "matrix" && (
                <div className="space-y-2">
                  {parsed.chapters.flatMap((ch) => [
                    ...ch.reading_matrix.map((m, i) => (
                      <div
                        key={`rm-${ch.chapter_no}-${i}`}
                        className="p-2.5 bg-white rounded-lg border border-slate-200"
                      >
                        <Pill tone="emerald">
                          অধ্যায় {ch.chapter_no} • Reading Matrix #{m.seq_no}
                        </Pill>{" "}
                        <strong className="ml-1">{m.title}</strong> ({m.printed_pages} ⇄{" "}
                        {m.pdf_pages}, {m.duration_min} মি.)
                        <p className="text-[11px] text-slate-600 mt-1">
                          {m.focus_bn || m.focus_en}
                        </p>
                      </div>
                    )),
                    ...ch.slide_plan.map((s, i) => (
                      <div
                        key={`sl-${ch.chapter_no}-${i}`}
                        className="p-2.5 bg-white rounded-lg border border-slate-200"
                      >
                        <Pill tone="blue">
                          অধ্যায় {ch.chapter_no} • Slide #{s.seq_no}
                        </Pill>{" "}
                        <strong className="ml-1">{s.title}</strong> ({s.duration_min} মি.) —{" "}
                        {s.focus_bn || s.focus_en}
                      </div>
                    )),
                  ])}
                </div>
              )}

              {previewTab === "terms" && (
                <div className="space-y-2">
                  {parsed.chapters.flatMap((ch) => [
                    ...ch.key_terms.map((kt, i) => (
                      <div
                        key={`kt-${ch.chapter_no}-${i}`}
                        className="p-2.5 bg-white rounded-lg border border-slate-200"
                      >
                        <Pill tone="amber">পরিভাষা (অধ্যায় {ch.chapter_no})</Pill>{" "}
                        <strong className="ml-1">{kt.term}</strong> ({kt.book_page}): {kt.meaning_bn}{" "}
                        — {kt.meaning_en}
                      </div>
                    )),
                    ...ch.learning_outcomes.map((lo, i) => (
                      <div
                        key={`lo-${ch.chapter_no}-${i}`}
                        className="p-2.5 bg-white rounded-lg border border-slate-200"
                      >
                        <Pill tone="emerald">শিখনফল (অধ্যায় {ch.chapter_no})</Pill>{" "}
                        <span className="ml-1">{lo}</span>
                      </div>
                    )),
                  ])}
                </div>
              )}

              {previewTab === "questions" && (
                <div className="space-y-2">
                  {parsed.chapters.flatMap((ch) =>
                    ch.questions.map((q) => (
                      <div
                        key={`q-${ch.chapter_no}-${q.question_no}`}
                        className="p-2.5 bg-white rounded-lg border border-slate-200 space-y-1"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold text-slate-900">
                              অধ্যায় {ch.chapter_no} • প্রশ্ন {q.question_no} (অংশ {q.section_code} —{" "}
                              {q.question_type_label})
                            </span>
                            {q.book_page_ref && (
                              <Pill tone="amber">📖 Book Page: {q.book_page_ref}</Pill>
                            )}
                          </div>
                          <Pill tone={q.is_auto_scored ? "emerald" : "blue"}>
                            {q.is_auto_scored
                              ? `Auto (${q.max_marks} নম্বর)`
                              : `Mentor (${q.max_marks} নম্বর)`}
                          </Pill>
                        </div>
                        {q.prompt_en && (
                          <p className="font-bold text-slate-950 whitespace-pre-line">
                            {q.prompt_en}
                          </p>
                        )}
                        {q.prompt_bn && q.prompt_bn !== q.prompt_en && (
                          <p className="text-slate-500 whitespace-pre-line">{q.prompt_bn}</p>
                        )}
                        {q.is_auto_scored && (
                          <p className="text-[11px] text-emerald-800 font-semibold">
                            ✓ লকড সঠিক উত্তর: {q.correct_answer}
                          </p>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}

              {previewTab === "practical" && (
                <div className="space-y-2">
                  {parsed.chapters
                    .filter((ch) => "title_bn" in ch.practical_task)
                    .map((ch) => {
                      const pt = ch.practical_task as {
                        title_bn: string;
                        title_en: string;
                        category: string;
                        submission_type: string;
                        target_length: string;
                        max_marks: number;
                        grading_rubric: string;
                      };
                      return (
                        <div
                          key={`pt-${ch.chapter_no}`}
                          className="p-3 bg-white rounded-lg border border-slate-200 space-y-1"
                        >
                          <div className="flex items-center justify-between">
                            <strong>
                              অধ্যায় {ch.chapter_no}: {pt.title_bn} ({pt.title_en})
                            </strong>
                            <Pill tone="amber">
                              {pt.submission_type} • {pt.max_marks} নম্বর
                            </Pill>
                          </div>
                          <p className="text-[11px] text-slate-600">
                            ধরন: {pt.category} • লক্ষ্যমাত্রা: {pt.target_length}
                          </p>
                          {pt.grading_rubric && (
                            <p className="text-[11px] text-emerald-900">
                              <strong>রুব্রিক:</strong> {pt.grading_rubric}
                            </p>
                          )}
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Target Book Mode & Bottom Save & Publish Action Bar */}
        <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="space-y-1">
              <label className="font-bold text-slate-800 block">সেভ মোড নির্বাচন করুন</label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setTargetMode("new")}
                  className={`flex-1 py-2 px-3 rounded-lg border font-semibold cursor-pointer ${
                    targetMode === "new"
                      ? "bg-[#0F5132] text-white border-[#0F5132]"
                      : "bg-white text-slate-700 border-slate-300"
                  }`}
                >
                  🆕 নতুন বই হিসেবে সেভ করুন
                </button>
                {existingBooks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setTargetMode("existing");
                      const chosen = existingBooks.find((b) => b.id === targetBookId) ?? existingBooks[0];
                      if (chosen && !parsed && !bookTitleInput.trim()) {
                        setBookTitleInput(chosen.title);
                        setBookAuthorInput(chosen.author);
                        if (chosen.category) setBookCategoryInput(chosen.category);
                      }
                    }}
                    className={`flex-1 py-2 px-3 rounded-lg border font-semibold cursor-pointer ${
                      targetMode === "existing"
                        ? "bg-[#0F5132] text-white border-[#0F5132]"
                        : "bg-white text-slate-700 border-slate-300"
                    }`}
                  >
                    ➕ বিদ্যমান বই আপডেট / অধ্যায় যোগ
                  </button>
                )}
              </div>
            </div>

            {targetMode === "existing" && existingBooks.length > 0 && (
              <div className="space-y-1">
                <label className="font-bold text-slate-800 block">
                  কোন বইয়ে সেভ / আপডেট করবেন? (অন্য অধ্যায় অক্ষুণ্ন থাকবে)
                </label>
                <select
                  value={targetBookId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setTargetBookId(id);
                    const b = existingBooks.find((x) => x.id === id);
                    if (b && !parsed) {
                      setBookTitleInput(b.title);
                      setBookAuthorInput(b.author);
                      if (b.category) setBookCategoryInput(b.category);
                    }
                  }}
                  className={inputCls}
                >
                  {existingBooks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title} ({b.author})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-emerald-200/70 text-xs">
            <div className="flex flex-wrap gap-4">
              <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={createDefaultCircle}
                  onChange={(e) => setCreateDefaultCircle(e.target.checked)}
                />
                প্রথম স্টাডি সার্কেল (Batch #1) ও লাইভ সেশন রুম স্বয়ংক্রিয়ভাবে তৈরি করুন
              </label>
              {parsed && (
                <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={replaceQuestions}
                    onChange={(e) => setReplaceQuestions(e.target.checked)}
                  />
                  ইমপোর্টকৃত অধ্যায়ের পুরনো প্রশ্ন প্রতিস্থাপন করুন
                </label>
              )}
            </div>

            <Btn
              busy={importing}
              onClick={handleSaveAndPublishBook}
              className="px-6 py-3 text-sm font-extrabold shadow-md"
            >
              <Rocket className="w-4 h-4 mr-1.5" /> 💾 বই সেভ ও পুরো অ্যাপে প্রকাশ করুন
            </Btn>
          </div>
        </div>
      </Card>
    </div>
  );
}
