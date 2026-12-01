"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileUp,
  Rocket,
  Sparkles,
} from "lucide-react";
import { friendlyError, server } from "@/lib/server";
import {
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

type PreviewTab = "config" | "chapters" | "matrix" | "terms" | "questions" | "practical";

async function uploadBookPdfToStorage(file: File): Promise<string> {
  const sb = server();
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const path = `books/${Date.now()}_${Math.floor(Math.random() * 1000)}_${safeName}`;
  const up = await sb.storage.from("sparc-books").upload(path, file, { upsert: true });
  if (up.error) throw up.error;
  return sb.storage.from("sparc-books").getPublicUrl(path).data.publicUrl;
}

export default function ExcelBookImporter({ existingBooks, notify, onImported }: Props) {
  const [fileName, setFileName] = useState<string>("");
  const [parsed, setParsed] = useState<ParsedMasterBookWorkbook | null>(null);
  const [parseErr, setParseErr] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);

  // Import configuration
  const [targetMode, setTargetMode] = useState<"new" | "existing">("new");
  const [targetBookId, setTargetBookId] = useState<string>(existingBooks[0]?.id ?? "");
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfUrlOverride, setPdfUrlOverride] = useState<string>("");
  const [createDefaultCircle, setCreateDefaultCircle] = useState<boolean>(true);
  const [replaceQuestions, setReplaceQuestions] = useState<boolean>(true);
  const [previewTab, setPreviewTab] = useState<PreviewTab>("chapters");
  const [importing, setImporting] = useState<boolean>(false);

  const handleExcelFile = async (file: File | null) => {
    if (!file) return;
    setParsing(true);
    setParseErr(null);
    setFileName(file.name);
    try {
      const ab = await file.arrayBuffer();
      const res = await parseSparcBookXlsx(ab);
      setParsed(res);
      if (res.book.pdf_url) setPdfUrlOverride(res.book.pdf_url);

      // Auto-detect if a book with the exact same title already exists
      const match = existingBooks.find(
        (b) => b.title.trim().toLowerCase() === res.book.title.trim().toLowerCase()
      );
      if (match) {
        setTargetMode("existing");
        setTargetBookId(match.id);
      } else {
        setTargetMode("new");
      }
      notify(
        `✓ "${res.book.title}" সফলভাবে পার্স হয়েছে (${res.stats.totalChapters}টি অধ্যায়, ${res.stats.totalQuestions}টি প্রশ্ন)!`,
        "ok"
      );
    } catch (er) {
      setParsed(null);
      setParseErr(friendlyError(er));
    } finally {
      setParsing(false);
    }
  };

  const handlePublishWorkbook = async () => {
    if (!parsed) return;
    setImporting(true);
    try {
      let finalPdfUrl = pdfUrlOverride.trim() || parsed.book.pdf_url;
      if (pdfFile) {
        finalPdfUrl = await uploadBookPdfToStorage(pdfFile);
      }

      const payload = {
        book: {
          ...parsed.book,
          pdf_url: finalPdfUrl,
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
        questions_imported?: number;
      };

      notify(
        `🎉 "${out.book_title ?? parsed.book.title}" সফলভাবে সার্ভারে প্রকাশিত হয়েছে! (${out.chapters_upserted ?? parsed.stats.totalChapters}টি অধ্যায় ও ${out.questions_imported ?? parsed.stats.totalQuestions}টি প্রশ্ন সিঙ্কড)`,
        "ok"
      );
      onImported(out.book_id ?? "");
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Banner + 1-Click Standard Template Download */}
      <Card className="bg-gradient-to-r from-[#0F5132] via-emerald-800 to-teal-900 text-white border-0 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-400/20 text-amber-200 border border-amber-300/30">
              <Sparkles className="w-3.5 h-3.5" /> ৭-শিট মাস্টার এক্সেল ইম্পোর্টার (.xlsx)
            </span>
            <h3 className="text-lg font-bold">
              এক ফাইলেই পুরো বই, সব অধ্যায়, রিডিং ম্যাট্রিক্স, কুইজ ও প্র্যাকটিক্যাল টাস্ক আপলোড করুন
            </h3>
            <p className="text-xs text-emerald-100 leading-relaxed">
              অফিসিয়াল <strong>SPARC_Book_Upload_Template.xlsx</strong> পূরণ করে এখানে সিলেক্ট করলেই ব্রাউজারে তাৎক্ষণিক ভ্যালিডেশন প্রিভিউ দেখাবে এবং ১ ক্লিকে ওয়েব ও অ্যান্ড্রয়েড অ্যাপে লাইভ হবে।
            </p>
          </div>

          <a
            href="/templates/SPARC_Book_Upload_Template.xlsx"
            download="SPARC_Book_Upload_Template.xlsx"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold shadow transition"
          >
            <Download className="w-4 h-4" /> অফিসিয়াল .xlsx টেমপ্লেট ডাউনলোড
          </a>
        </div>
      </Card>

      {/* Step 1: Dropzone & Optional Book PDF Uploader */}
      <Card className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Excel File Input */}
          <label className="border-2 border-dashed border-emerald-400 bg-emerald-50/50 hover:bg-emerald-50 rounded-2xl p-6 flex flex-col items-center justify-center text-center cursor-pointer transition space-y-2">
            <FileSpreadsheet className="w-9 h-9 text-[#0F5132]" />
            <div className="space-y-0.5">
              <p className="text-sm font-bold text-slate-900">
                {parsing
                  ? "এক্সেল শিট বিশ্লেষণ করা হচ্ছে…"
                  : fileName
                  ? `নির্বাচিত ফাইল: ${fileName}`
                  : "এখানে ক্লিক করে .xlsx মাস্টার শিট নির্বাচন করুন"}
              </p>
              <p className="text-xs text-slate-500">
                ৭টি শিটসহ SPARC_Book_Upload_Template.xlsx ফরম্যাট সাপোর্ট করে
              </p>
            </div>
            <input
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(e) => handleExcelFile(e.target.files?.[0] ?? null)}
              className="hidden"
            />
          </label>

          {/* Optional Book PDF Attachment */}
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
            <p className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
              <FileUp className="w-4 h-4 text-[#0F5132]" /> ঐচ্ছিক: বইয়ের মূল PDF সংযুক্ত করুন (একসাথেই আপলোড হবে)
            </p>
            <input
              type="file"
              accept="application/pdf,.pdf"
              onChange={(e) => setPdfFile(e.target.files?.[0] ?? null)}
              className="text-xs text-slate-700 file:mr-3 file:px-3 file:py-1.5 file:rounded-lg file:border-0 file:bg-[#0F5132] file:text-white file:font-semibold file:cursor-pointer"
            />
            <input
              value={pdfUrlOverride}
              onChange={(e) => setPdfUrlOverride(e.target.value)}
              placeholder="অথবা ক্লাউড PDF লিংক দিন (https://...)"
              className={inputCls}
            />
            <p className="text-[11px] text-slate-500">
              PDF পরে অধ্যায়ভিত্তিক স্টুডিও থেকেও আলাদাভাবে যোগ বা পরিবর্তন করা যাবে।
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

      {/* Step 2: Live 7-Sheet Validation & Preview */}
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

          {/* Preview Sub-tabs */}
          <div className="flex flex-wrap gap-1.5 bg-slate-100 p-1.5 rounded-xl text-xs font-semibold">
            {(
              [
                { k: "chapters", l: `অধ্যায় তালিকা (${parsed.chapters.length})` },
                { k: "config", l: "১. বই ও সার্কেল কনফিগ" },
                { k: "matrix", l: `৩. রিডিং ম্যাট্রিক্স ও স্লাইড (${parsed.stats.readingMatrixRows + parsed.stats.slidePlanRows})` },
                { k: "terms", l: `৪. পরিভাষা ও LO (${parsed.stats.keyTermsCount + parsed.stats.learningObjectivesCount})` },
                { k: "questions", l: `৫. প্রশ্নোত্তর প্রিভিউ (${parsed.stats.totalQuestions})` },
                { k: "practical", l: `৬. প্র্যাকটিক্যাল ও ড্রাইভ (${parsed.stats.practicalTasksCount})` },
              ] as const
            ).map((t) => (
              <button
                key={t.k}
                type="button"
                onClick={() => setPreviewTab(t.k)}
                className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                  previewTab === t.k ? "bg-white text-[#0F5132] font-bold shadow-xs" : "text-slate-600"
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
                  <strong>প্রকাশক ও ISBN:</strong> {parsed.book.publisher_info || "—"} • {parsed.book.isbn_doi || "—"}
                </div>
                <div className="p-2.5 bg-white rounded-lg border border-slate-200">
                  <strong>মালিকানা ও ফি:</strong> {parsed.book.ownership_type} • ভর্তি ফি: ৳{parsed.book.registration_fee_bdt} • কমিশন: {parsed.book.commission_rate_percent}%
                </div>
                <div className="p-2.5 bg-white rounded-lg border border-slate-200">
                  <strong>সার্কেল সেটিংস:</strong> {parsed.book.circle_access} (ন্যূনতম {parsed.book.min_members_to_start}, সর্বোচ্চ {parsed.book.max_members_limit} জন)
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
                        ধরন: {ch.type.toUpperCase()} • পৃষ্ঠা: {ch.printed_pages || ch.total_pages} (PDF: {ch.pdf_pages || "—"}) • পাঠ: {ch.default_reading_minutes} মি. • চেকবক্স সেকশন: {ch.sections.length}টি
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Pill tone={ch.questions.length > 0 ? "emerald" : "slate"}>
                        প্রশ্ন: {ch.questions.length}টি ({ch.computed_total_marks} নম্বর)
                      </Pill>
                      {"title_bn" in ch.practical_task && (
                        <Pill tone="amber">প্র্যাকটিক্যাল যুক্ত</Pill>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {previewTab === "matrix" && (
              <div className="space-y-2">
                {parsed.chapters.flatMap((ch) => [
                  ...ch.reading_matrix.map((m, i) => (
                    <div key={`rm-${ch.chapter_no}-${i}`} className="p-2.5 bg-white rounded-lg border border-slate-200">
                      <Pill tone="emerald">অধ্যায় {ch.chapter_no} • Reading Matrix #{m.seq_no}</Pill>{" "}
                      <strong className="ml-1">{m.title}</strong> ({m.printed_pages} ⇄ {m.pdf_pages}, {m.duration_min} মি.)
                      <p className="text-[11px] text-slate-600 mt-1">{m.focus_bn || m.focus_en}</p>
                    </div>
                  )),
                  ...ch.slide_plan.map((s, i) => (
                    <div key={`sl-${ch.chapter_no}-${i}`} className="p-2.5 bg-white rounded-lg border border-slate-200">
                      <Pill tone="blue">অধ্যায় {ch.chapter_no} • Slide #{s.seq_no}</Pill>{" "}
                      <strong className="ml-1">{s.title}</strong> ({s.duration_min} মি.) — {s.focus_bn || s.focus_en}
                    </div>
                  )),
                ])}
              </div>
            )}

            {previewTab === "terms" && (
              <div className="space-y-2">
                {parsed.chapters.flatMap((ch) => [
                  ...ch.key_terms.map((kt, i) => (
                    <div key={`kt-${ch.chapter_no}-${i}`} className="p-2.5 bg-white rounded-lg border border-slate-200">
                      <Pill tone="amber">পরিভাষা (অধ্যায় {ch.chapter_no})</Pill>{" "}
                      <strong className="ml-1">{kt.term}</strong> ({kt.book_page}): {kt.meaning_bn} — {kt.meaning_en}
                    </div>
                  )),
                  ...ch.learning_outcomes.map((lo, i) => (
                    <div key={`lo-${ch.chapter_no}-${i}`} className="p-2.5 bg-white rounded-lg border border-slate-200">
                      <Pill tone="emerald">শিখনফল (অধ্যায় {ch.chapter_no})</Pill> <span className="ml-1">{lo}</span>
                    </div>
                  )),
                ])}
              </div>
            )}

            {previewTab === "questions" && (
              <div className="space-y-2">
                {parsed.chapters.flatMap((ch) =>
                  ch.questions.map((q) => (
                    <div key={`q-${ch.chapter_no}-${q.question_no}`} className="p-2.5 bg-white rounded-lg border border-slate-200 space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-900">
                          অধ্যায় {ch.chapter_no} • প্রশ্ন {q.question_no} (অংশ {q.section_code} — {q.question_type_label})
                        </span>
                        <Pill tone={q.is_auto_scored ? "emerald" : "blue"}>
                          {q.is_auto_scored ? `Auto (${q.max_marks} নম্বর)` : `Mentor (${q.max_marks} নম্বর)`}
                        </Pill>
                      </div>
                      <p className="text-slate-700 whitespace-pre-line">{q.prompt_bn}</p>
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
                      <div key={`pt-${ch.chapter_no}`} className="p-3 bg-white rounded-lg border border-slate-200 space-y-1">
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

          {/* Target Book Mode & Import Options */}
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
                    ➕ নতুন বই হিসেবে প্রকাশ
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
                      🔄 বিদ্যমান বই আপডেট (Upsert)
                    </button>
                  )}
                </div>
              </div>

              {targetMode === "existing" && existingBooks.length > 0 && (
                <div className="space-y-1">
                  <label className="font-bold text-slate-800 block">কোন বইটি আপডেট করবেন?</label>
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
                  শিটের নিয়ম অনুযায়ী প্রথম স্টাডি সার্কেলও স্বয়ংক্রিয়ভাবে তৈরি করুন
                </label>
                <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={replaceQuestions}
                    onChange={(e) => setReplaceQuestions(e.target.checked)}
                  />
                  প্রশ্নযুক্ত অধ্যায়ের পুরনো প্রশ্ন প্রতিস্থাপন করুন
                </label>
              </div>

              <Btn
                busy={importing}
                onClick={handlePublishWorkbook}
                className="px-5 py-2.5 text-sm shadow"
              >
                <Rocket className="w-4 h-4 mr-1.5" /> পুরো বই ও সব অধ্যায় সার্ভারে প্রকাশ করুন
              </Btn>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
