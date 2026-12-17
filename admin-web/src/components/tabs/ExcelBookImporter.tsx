"use client";

import React, { useState } from "react";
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
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react";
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
}

interface Props {
  existingBooks: BookOption[];
  notify: (msg: string, tone?: "ok" | "err") => void;
  onImported: (bookId: string) => void;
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

export default function ExcelBookImporter({ existingBooks, notify, onImported }: Props) {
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

  const activePromptText = buildMasterXlsxAiPrompt({
    bookTitle: promptBookTitle.trim() || undefined,
    author: promptAuthor.trim() || undefined,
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

  const handleExcelFiles = async (fileList: FileList | null, appendToCurrent = false) => {
    if (!fileList || fileList.length === 0) return;
    setParsing(true);
    setParseErr(null);
    try {
      const newlyParsed: { name: string; wb: ParsedMasterBookWorkbook }[] = [];
      for (const file of Array.from(fileList)) {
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
          ? `✓ ${combinedList.length}টি .xlsx খণ্ড মার্জ হয়ে "${merged.book.title}" প্রস্তুত (${merged.stats.totalChapters}টি অধ্যায়, ${merged.stats.totalQuestions}টি প্রশ্ন)!`
          : `✓ "${merged.book.title}" সফলভাবে পার্স হয়েছে (${merged.stats.totalChapters}টি অধ্যায়, ${merged.stats.totalQuestions}টি প্রশ্ন)!`,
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
    } catch {
      setCoverPreviewDataUri("");
    }
  };

  const clearLoadedWorkbooks = () => {
    setLoadedWorkbooks([]);
    setParsed(null);
    setParseErr(null);
  };

  const handlePublishWorkbook = async () => {
    if (!parsed) return;
    setImporting(true);
    try {
      let finalPdfUrl = pdfUrlOverride.trim() || parsed.book.pdf_url;
      if (pdfFile) {
        finalPdfUrl = await uploadBookAssetToStorage("books", pdfFile);
      }

      let finalCoverUrl = coverUrlOverride.trim() || parsed.book.cover_url;
      if (coverFile) {
        finalCoverUrl = await uploadBookAssetToStorage("covers", coverFile);
      }

      const payload = {
        book: {
          ...parsed.book,
          pdf_url: finalPdfUrl,
          cover_url: finalCoverUrl,
          batch_fee_bdt: Math.max(0, Number(batchFeeOverride) || 0),
          promo_badge_bn: promoBadgeBn.trim(),
          promo_headline_bn: promoHeadlineBn.trim(),
          quiz_mode: quizModeOverride,
          arcade_enabled: arcadeEnabledOverride,
          rules_config: {
            ...parsed.book.rules_config,
            quiz_mode: quizModeOverride,
            arcade_enabled: arcadeEnabledOverride,
          },
        },
        chapters: parsed.chapters,
      };

      const { data, error } = await server().rpc("import_master_book_workbook_rpc", {
        p_payload: payload,
        p_target_book_id: targetMode === "existing" && targetBookId ? targetBookId : null,
        p_create_default_circle: createDefaultCircle,
        p_replace_questions: replaceQuestions,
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

      notify(
        `🎉 "${out.book_title ?? parsed.book.title}" সফলভাবে পুরো অ্যাপে সেট হয়েছে! (${
          out.chapters_upserted ?? parsed.stats.totalChapters
        }টি অধ্যায়, ${out.questions_imported ?? parsed.stats.totalQuestions}টি প্রশ্ন${
          out.batch_name ? ` ও "${out.batch_name}" প্রস্তুত` : ""
        })`,
        "ok"
      );
      onImported(out.book_id ?? "");
    } catch (er) {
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
      parsed?.book.title || "SPARC New Book",
      parsed?.book.author || "SPARC Study Circle",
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
              AI প্রম্পট দিয়ে বইয়ের মাস্টার Excel তৈরি করুন এবং এক ক্লিকেই পুরো অ্যাপে নতুন বই হিসেবে সেট করুন
            </h3>
            <p className="text-xs text-emerald-100 leading-relaxed">
              <strong>১.</strong> নিচের <strong>🤖 মাস্টার AI প্রম্পট কপি</strong> করে ChatGPT/Claude/Gemini-তে বইয়ের PDF দিন →{" "}
              <strong>২.</strong> তৈরি হওয়া <strong>.xlsx ফাইল</strong>, কভার ছবি ও PDF নিচে দিন →{" "}
              <strong>৩.</strong> এক ক্লিকে বই, সব অধ্যায়, দ্বিভাষিক কুইজ, পৃষ্ঠা নম্বর, আর্কেড ও <strong>Batch #1</strong> লাইভ করুন।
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

      {/* Step 1: One-Stop 3-Box Launchpad (.xlsx Workbook/Batches + Cover Image + Master PDF) */}
      <Card className="space-y-4">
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
                    : "১. এখানে ক্লিক করে মাস্টার .xlsx ফাইল দিন"}
                </p>
                <p className="text-[11px] text-slate-500">
                  একক পূর্ণাঙ্গ ফাইল অথবা একাধিক অধ্যায়-খণ্ড (Ch 1-4 + Ch 5-8) একসাথে সিলেক্ট করতে পারবেন
                </p>
              </div>
              <input
                type="file"
                multiple
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(e) => {
                  handleExcelFiles(e.target.files, false);
                  e.currentTarget.value = "";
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
                          handleExcelFiles(e.target.files, true);
                          e.currentTarget.value = "";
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
              onChange={(e) => setPdfFile(e.target.files?.[0] ?? null)}
              className="text-[11px] w-full text-slate-700 file:mr-2.5 file:px-3 file:py-1.5 file:rounded-lg file:border-0 file:bg-[#0F5132] file:text-white file:font-semibold file:cursor-pointer"
            />
            <input
              value={pdfUrlOverride}
              onChange={(e) => setPdfUrlOverride(e.target.value)}
              placeholder="অথবা ক্লাউড PDF লিংক দিন (https://...)"
              className={`${inputCls} text-xs`}
            />
            <p className="text-[10px] text-slate-500">
              মাস্টার এক্সেলের সাথেই এক ক্লিকে বইয়ের PDF আপলোড ও অধ্যায়সমূহের সাথে যুক্ত হয়ে যাবে।
            </p>
          </div>
        </div>

        {parseErr && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{parseErr}</span>
          </div>
        )}
      </Card>

      {/* Step 2: Live Validation, Pre-Flight Quality Checklist, Promo Controls & Publish */}
      {parsed && (
        <Card className="space-y-4 border-emerald-300">
          {/* Summary Stats Row */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-slate-900">{parsed.book.title}</h3>
                <Pill tone="emerald">
                  <CheckCircle2 className="w-3 h-3" /> ভ্যালিডেটেড ({parsed.sheetNames.length} শিট)
                </Pill>
                {loadedWorkbooks.length > 1 && (
                  <Pill tone="blue">{loadedWorkbooks.length}টি খণ্ড মার্জড</Pill>
                )}
                {parsed.skippedExampleRows > 0 && (
                  <Pill tone="amber">
                    {parsed.skippedExampleRows}টি [Example] সারি স্বয়ংক্রিয়ভাবে বাদ
                  </Pill>
                )}
              </div>
              <p className="text-xs text-slate-600 mt-0.5">
                ✍️ {parsed.book.author} • ক্যাটাগরি: {parsed.book.category} • মোট অধ্যায়:{" "}
                <strong>{parsed.stats.totalChapters}টি</strong> • মোট প্রশ্ন:{" "}
                <strong>
                  {parsed.stats.totalQuestions}টি ({parsed.stats.autoQuestions} Auto +{" "}
                  {parsed.stats.manualQuestions} Manual)
                </strong>
              </p>
            </div>

            <div className="flex flex-wrap gap-2 text-xs">
              <Pill tone="blue">ম্যাট্রিক্স: {parsed.stats.readingMatrixRows}</Pill>
              <Pill tone="blue">স্লাইড প্ল্যান: {parsed.stats.slidePlanRows}</Pill>
              <Pill tone="slate">পরিভাষা: {parsed.stats.keyTermsCount}</Pill>
              <Pill tone="slate">শিখনফল (LO): {parsed.stats.learningObjectivesCount}</Pill>
              <Pill tone="amber">প্র্যাকটিক্যাল: {parsed.stats.practicalTasksCount}</Pill>
            </div>
          </div>

          {/* Pre-Flight Quality Checklist */}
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

          {/* Promo Banner, Batch Fee & Quiz Mode Quick Config (Pre-filled from Sheet 1) */}
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
            <p className="font-bold text-slate-800">
              ✨ প্রমোশনাল ব্যানার, ২য়+ বই আনলক ফি ও কুইজ সেটিংস (শিট ১ থেকে লোডকৃত, প্রয়োজনে সম্পাদনা করুন)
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
                className={inputCls}
              />
            </div>
          </div>

          {/* Preview Sub-tabs */}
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

          {/* Preview Content Area */}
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

          {/* Target Book Mode & 1-Click Publish Action */}
          <div className="p-4 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="space-y-1">
                <label className="font-bold text-slate-800 block">ইমপোর্ট মোড নির্বাচন করুন</label>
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
                    🆕 নতুন বই হিসেবে সেট করুন
                  </button>
                  {existingBooks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setTargetMode("existing")}
                      className={`flex-1 py-2 px-3 rounded-lg border font-semibold cursor-pointer ${
                        targetMode === "existing"
                          ? "bg-[#0F5132] text-white border-[#0F5132]"
                          : "bg-white text-slate-700 border-slate-300"
                      }`}
                    >
                      ➕ বিদ্যমান বইয়ে অধ্যায় যোগ / আপডেট
                    </button>
                  )}
                </div>
              </div>

              {targetMode === "existing" && existingBooks.length > 0 && (
                <div className="space-y-1">
                  <label className="font-bold text-slate-800 block">
                    কোন বইয়ে অধ্যায় যোগ বা আপডেট করবেন? (অন্য অধ্যায় অক্ষুণ্ন থাকবে)
                  </label>
                  <select
                    value={targetBookId}
                    onChange={(e) => setTargetBookId(e.target.value)}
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
                <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={replaceQuestions}
                    onChange={(e) => setReplaceQuestions(e.target.checked)}
                  />
                  ইমপোর্টকৃত অধ্যায়ের পুরনো প্রশ্ন প্রতিস্থাপন করুন
                </label>
              </div>

              <Btn
                busy={importing}
                onClick={handlePublishWorkbook}
                className="px-5 py-2.5 text-sm shadow"
              >
                <Rocket className="w-4 h-4 mr-1.5" /> পুরো অ্যাপে নতুন বই হিসেবে সেট ও প্রকাশ করুন
              </Btn>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
