// TypeScript port of the Android ExerciseTemplateParser (same .txt/.md, JSON and CSV formats).

export interface ParsedQuestion {
  is_auto_scored: boolean;
  section_code: string;
  prompt_bn: string;
  prompt_en?: string;
  book_page_ref?: string;
  options: string[];
  correct_answer: string;
  explanation_bn: string;
  model_points: string[];
}

export interface ParsedTemplate {
  chapterNo: number;
  chapterTitle: string;
  chapterType: "standard" | "long";
  totalPages: number;
  flashNotes: string[];
  learningOutcomes: string[];
  writingPrompt: string;
  minWords: number;
  maxWords: number;
  questions: ParsedQuestion[];
}

const empty = (): ParsedTemplate => ({
  chapterNo: 1,
  chapterTitle: "",
  chapterType: "standard",
  totalPages: 24,
  flashNotes: [],
  learningOutcomes: [],
  writingPrompt: "",
  minWords: 400,
  maxWords: 600,
  questions: [],
});

export const SAMPLE_TEMPLATE_BN = `# SPARC নির্ধারিত ১০-ধরনের অনুশীলনী টেমপ্লেট (.txt / .md)
CHAPTER_NO: 1
CHAPTER_TITLE: অধ্যায় ১: গবেষণা প্রবন্ধের মূল কাঠামো ও সমস্যা নির্ণয়
CHAPTER_TYPE: STANDARD
TOTAL_PAGES: 22
FLASH_NOTE: গবেষণা প্রশ্ন সবসময় সুনির্দিষ্ট, প্রাসঙ্গিক ও বাস্তবসম্মত হতে হবে।
OUTCOME: গবেষণা সমস্যা ও উদ্দেশ্য সুস্পষ্টভাবে আলাদা করতে পারা
WRITING_PROMPT: এই প্রবন্ধের আলোকে ৪০০–৬০০ শব্দে আপনার নির্বাচিত বিষয়ের Research Gap লিখুন।
WORD_LIMIT: 400-600

[FILL_BLANK | A]
Q: সহজভাবে, থিসিস হলো একটি বর্ধিত __________।
PAGE: p. 1
ANS: যুক্তি|argument
EXP: থিসিস হলো প্রমাণভিত্তিক একটি বর্ধিত যুক্তি (Extended argument)।

[ONE_WORD | B]
Q: স্পষ্ট ধারাবাহিকতাহীন এলোমেলো অনুচ্ছেদ বোঝাতে লেখক কোন শব্দ ব্যবহার করেন?
PAGE: p. 155
ANS: Microgarbling
EXP: ধারাবাহিকতাহীন এলোমেলো লেখাকে Microgarbling বলা হয়।

[MCQ | C]
Q: একাডেমিক লিটারেচার রিভিউয়ের প্রধান উদ্দেশ্য কোনটি?
PAGE: pp. 2–3
OPT: শুধু বই ও প্রবন্ধের লম্বা তালিকা তৈরি করা
OPT*: পূর্ববর্তী গবেষণার বিতর্ক বিশ্লেষণ করে Research Gap চিহ্নিত করা
OPT: লেখকদের ব্যক্তিগত জীবনী আলোচনা করা
OPT: কেবল সংজ্ঞা মুখস্থ করা
EXP: Research Gap চিহ্নিত করাই নতুন গবেষণার যৌক্তিক ভিত্তি তৈরি করে।

[TRUE_FALSE | D]
Q: সব থিসিস অনুসরণ করে এমন একটিই অভিন্ন ছক বা কাঠামো আছে।
PAGE: p. 1
ANS: False
EXP: মিথ্যা — বিষয় ও পদ্ধতি ভেদে প্রতিটি থিসিসের কাঠামো আলাদা হতে পারে।

[MATCHING | E]
Q: বাম ও ডান কলাম মেলান: (1) সাহিত্য পর্যালোচনা (2) পদ্ধতি নির্বাচন (3) লেখার মান (4) মৌলিক অবদান
PAGE: pp. 2–4
OPT: (a) আন্তর্জাতিক পাঠকসমাজের উপযোগী ভাষা
OPT: (b) সামগ্রিক গবেষণার নতুন সংযোজন
OPT: (c) পূর্ববর্তী কাজের সমালোচনামূলক মূল্যায়ন
OPT: (d) গবেষণার পরিধির সাথে সামঞ্জস্যপূর্ণ পদ্ধতি
ANS: 1-c, 2-d, 3-a, 4-b
EXP: প্রতিটি সঠিক জোড়ার জন্য ১ নম্বর (মোট ৪ নম্বর)।

[SHORT_ANSWER | F]
Q: থিসিসের সংজ্ঞা এবং কেন এর মূল উদ্দেশ্য পরীক্ষায় উত্তীর্ণ হওয়া তা ব্যাখ্যা করুন।
PAGE: pp. 1–2
POINT: বর্ধিত যুক্তি ও যাচাইযোগ্য প্রমাণের উল্লেখ
POINT: মৌলিক অবদানের ধারণা ব্যাখ্যা
POINT: পণ্ডিত সমাজে প্রবেশের যোগ্যতা যাচাই
EXP: মানব মেন্টর উপরের ৩টি পয়েন্টের ভিত্তিতে ০–৩ নম্বর দেবেন।`;

export const AI_GENERATOR_PROMPT_BN = `তুমি একজন বিশ্ববিদ্যালয়ের গবেষণা শিক্ষক। সংযুক্ত বই/প্রবন্ধের অধ্যায়টি পড়ে হুবহু নিচের SPARC Standard 10-Type Exercise Template (.txt) ছকে বাংলায় ফ্ল্যাশ নোট, লার্নিং আউটকাম, রাইটিং প্রম্পট, শূন্যস্থান পূরণ [FILL_BLANK | A], এক কথায় উত্তর [ONE_WORD | B], বহুনির্বাচনী [MCQ | C], সত্য/মিথ্যা [TRUE_FALSE | D], মিলকরণ [MATCHING | E] এবং বিশ্লেষণী প্রশ্ন [SHORT_ANSWER | F] / [COMPARE | G] / [SCENARIO | H] / [CRITICAL_THINKING | J] তৈরি করে দাও। প্রতিটি প্রশ্নে বইয়ের সংশ্লিষ্ট পৃষ্ঠা নম্বর PAGE: ট্যাগে উল্লেখ করো। অতিরিক্ত কোনো ভূমিকা না লিখে শুধু নিচের ছকটি দাও:

CHAPTER_NO: 1
CHAPTER_TITLE: অধ্যায় ১: [অধ্যায়ের শিরোনাম]
CHAPTER_TYPE: STANDARD
TOTAL_PAGES: 24
FLASH_NOTE: [মূল ধারণা ১]
OUTCOME: [শিখনফল ১]
OUTCOME: [শিখনফল ২]
WRITING_PROMPT: [৪০০-৬০০ শব্দের একাডেমিক রাইটিং টাস্ক]
WORD_LIMIT: 400-600

[FILL_BLANK | A]
Q: [শূন্যস্থানে __________ রেখে বাক্য লিখুন]
PAGE: [বইয়ের পৃষ্ঠা, যেমন p. 5 বা pp. 12-14]
ANS: [সঠিক শব্দ|সমার্থক শব্দ]
EXP: [সংক্ষিপ্ত ব্যাখ্যা]

[ONE_WORD | B]
Q: [এক কথায় উত্তর দেওয়ার প্রশ্ন]
PAGE: [বইয়ের পৃষ্ঠা]
ANS: [সঠিক শব্দ]
EXP: [সংক্ষিপ্ত ব্যাখ্যা]

[MCQ | C]
Q: [বহুনির্বাচনী প্রশ্ন]
PAGE: [বইয়ের পৃষ্ঠা]
OPT: [ভুল অপশন]
OPT*: [সঠিক অপশন]
OPT: [ভুল অপশন]
OPT: [ভুল অপশন]
EXP: [সংক্ষিপ্ত ব্যাখ্যা]

[TRUE_FALSE | D]
Q: [সত্য/মিথ্যা বিবৃতি]
PAGE: [বইয়ের পৃষ্ঠা]
ANS: True
EXP: [সংক্ষিপ্ত ব্যাখ্যা]

[MATCHING | E]
Q: মেলান: (1) [আইটেম ১] (2) [আইটেম ২] (3) [আইটেম ৩] (4) [আইটেম ৪]
PAGE: [বইয়ের পৃষ্ঠা]
OPT: (a) [বিকল্প a]
OPT: (b) [বিকল্প b]
OPT: (c) [বিকল্প c]
OPT: (d) [বিকল্প d]
ANS: 1-c, 2-d, 3-a, 4-b
EXP: প্রতিটি সঠিক জোড়ার জন্য ১ নম্বর।

[SCENARIO | H]
Q: [বিশ্লেষণধর্মী কেস বা উন্মুক্ত প্রশ্ন]
PAGE: [বইয়ের পৃষ্ঠা]
POINT: [মূল্যায়ন পয়েন্ট ১]
POINT: [মূল্যায়ন পয়েন্ট ২]
POINT: [মূল্যায়ন পয়েন্ট ৩]
EXP: মেন্টর উপরের পয়েন্টের ভিত্তিতে ০–৩ নম্বর দেবেন।`;

export function parseTemplate(raw: string): ParsedTemplate {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("টেমপ্লেট খালি।");
  if (trimmed.startsWith("{")) return parseJson(trimmed);
  if (isLikelyCsv(trimmed)) return parseCsv(trimmed);
  return parseText(trimmed);
}

function isLikelyCsv(text: string) {
  const first = text.split("\n").find((l) => l.trim() && !l.trim().startsWith("#")) ?? "";
  const up = first.toUpperCase();
  return first.includes(",") && (up.startsWith("TYPE,") || up.startsWith("MCQ,") || up.startsWith("OPEN,"));
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function parseJson(raw: string): ParsedTemplate {
  const o: any = JSON.parse(raw);
  const strs = (a: any): string[] => (Array.isArray(a) ? a.filter((x) => typeof x === "string") : []);
  const questions: ParsedQuestion[] = (Array.isArray(o.questions) ? o.questions : [])
    .map((q: any) => {
      const prompt = q.prompt ?? q.prompt_bn ?? q.prompt_en;
      if (!prompt) return null;
      const isAuto = typeof q.is_auto_scored === "boolean" ? q.is_auto_scored : String(q.type ?? "MCQ").toUpperCase() !== "OPEN";
      const opts = strs(q.options);
      const pageRef = String(q.book_page_ref ?? q.page_ref ?? q.page ?? "").trim();
      const promptEn = String(q.prompt_en ?? "").trim();
      return {
        is_auto_scored: isAuto,
        section_code: String(q.section ?? q.section_code ?? (isAuto ? "C" : "H")).toUpperCase().slice(0, 1),
        prompt_bn: String(prompt),
        ...(promptEn ? { prompt_en: promptEn } : {}),
        ...(pageRef ? { book_page_ref: pageRef } : {}),
        options: isAuto ? opts : [],
        correct_answer: isAuto ? String(q.correct_answer ?? opts[0] ?? "") : "",
        explanation_bn: String(q.explanation ?? q.explanation_bn ?? ""),
        model_points: isAuto ? [] : strs(q.model_points),
      } as ParsedQuestion;
    })
    .filter(Boolean) as ParsedQuestion[];
  return {
    chapterNo: Math.max(1, Number(o.chapter_no) || 1),
    chapterTitle: String(o.chapter_title ?? o.title ?? ""),
    chapterType: String(o.chapter_type ?? "STANDARD").toUpperCase() === "LONG" ? "long" : "standard",
    totalPages: Math.max(1, Number(o.total_pages) || 24),
    flashNotes: strs(o.flash_notes),
    learningOutcomes: strs(o.learning_outcomes),
    writingPrompt: String(o.writing_prompt ?? ""),
    minWords: Number(o.min_words) || 400,
    maxWords: Number(o.max_words) || 600,
    questions,
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

function parseCsv(raw: string): ParsedTemplate {
  const t = empty();
  raw
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .forEach((line, idx) => {
      const cols = line.split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
      if (idx === 0 && cols[0]?.toUpperCase() === "TYPE") return;
      if (cols.length < 3) return;
      const type = cols[0].toUpperCase();
      const sec = cols[1] || (type === "OPEN" ? "H" : "C");
      if (type === "OPEN") {
        t.questions.push({
          is_auto_scored: false,
          section_code: sec.toUpperCase().slice(0, 1),
          prompt_bn: cols[2],
          ...(cols[7] ? { book_page_ref: cols[7] } : {}),
          options: [],
          correct_answer: "",
          explanation_bn: cols[6] ?? "",
          model_points: cols.slice(3, 6).filter(Boolean),
        });
      } else {
        const opts = cols.slice(3, 6).filter(Boolean);
        t.questions.push({
          is_auto_scored: true,
          section_code: sec.toUpperCase().slice(0, 1),
          prompt_bn: cols[2],
          ...(cols[8] ? { book_page_ref: cols[8] } : {}),
          options: opts,
          correct_answer: cols[6] || opts[0] || "",
          explanation_bn: cols[7] ?? "",
          model_points: [],
        });
      }
    });
  if (!t.questions.length) throw new Error("CSV-তে কোনো বৈধ প্রশ্ন পাওয়া যায়নি।");
  return t;
}

function parseText(raw: string): ParsedTemplate {
  const t = empty();
  let auto: boolean | null = null;
  let sec = "C";
  let prompt = "";
  let promptEn = "";
  let pageRef = "";
  let opts: string[] = [];
  let correct = "";
  let exp = "";
  let points: string[] = [];

  const flush = () => {
    if (auto === null) return;
    if (prompt.trim() || promptEn.trim()) {
      const finalPrompt = (prompt || promptEn).trim();
      let resolvedPage = pageRef.trim();
      if (!resolvedPage) {
        const m = finalPrompt.match(/\[((?:pp?\.?|পৃষ্ঠা|পৃ\.?|PDF)\s*[^\[\]]+)\]\s*$/i);
        if (m) resolvedPage = m[1].trim();
      }
      t.questions.push({
        is_auto_scored: auto,
        section_code: sec,
        prompt_bn: finalPrompt,
        ...(promptEn.trim() ? { prompt_en: promptEn.trim() } : {}),
        ...(resolvedPage ? { book_page_ref: resolvedPage } : {}),
        options: auto ? [...opts] : [],
        correct_answer: auto ? correct || opts[0] || "" : "",
        explanation_bn: exp.trim(),
        model_points: auto ? [] : [...points],
      });
    }
    auto = null;
    prompt = "";
    promptEn = "";
    pageRef = "";
    opts = [];
    correct = "";
    exp = "";
    points = [];
  };

  for (const rawLine of raw.split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("[") && line.endsWith("]")) {
      flush();
      const parts = line.slice(1, -1).split("|").map((p) => p.trim());
      const kind = (parts[0] ?? "MCQ").toUpperCase();
      const explicitSec = (parts[1] ?? "").toUpperCase().slice(0, 1);
      if (parts[2]) pageRef = parts[2];
      auto =
        !["OPEN", "CREATIVE", "SHORT_ANSWER", "SHORT", "COMPARE", "SCENARIO", "APPLICATION", "CRITICAL_THINKING", "CRITICAL"].includes(kind) &&
        !(explicitSec >= "F" && explicitSec <= "J");
      const defaultSec =
        kind.includes("FILL")
          ? "A"
          : kind.includes("ONE")
          ? "B"
          : kind.includes("TRUE") || kind.includes("FALSE")
          ? "D"
          : kind.includes("MATCH")
          ? "E"
          : kind.includes("SHORT")
          ? "F"
          : kind.includes("COMPARE")
          ? "G"
          : kind.includes("APPLIC")
          ? "I"
          : kind.includes("CRITICAL")
          ? "J"
          : auto
          ? "C"
          : "H";
      sec = /^[A-J]$/.test(explicitSec) ? explicitSec : defaultSec;
      continue;
    }
    const ci = line.indexOf(":");
    if (ci <= 0) continue;
    const key = line.slice(0, ci).trim().toUpperCase();
    const val = line.slice(ci + 1).trim();
    if (!val) continue;
    if (auto !== null) {
      if (["Q", "QUESTION", "PROMPT", "PROMPT_BN"].includes(key)) prompt = val;
      else if (["EN", "Q_EN", "PROMPT_EN"].includes(key)) promptEn = val;
      else if (["PAGE", "PAGE_REF", "BOOK_PAGE", "BOOK_PAGE_REF"].includes(key)) pageRef = val;
      else if (key === "OPT*") {
        opts.push(val);
        correct = val;
      } else if (["OPT", "OPTION"].includes(key)) opts.push(val);
      else if (["ANS", "CORRECT"].includes(key)) correct = val;
      else if (["EXP", "EXPLANATION"].includes(key)) exp = val;
      else if (["POINT", "MODEL_POINT"].includes(key)) points.push(val);
    } else {
      if (key === "CHAPTER_NO") t.chapterNo = Math.max(1, parseInt(val, 10) || 1);
      else if (key === "CHAPTER_TITLE" || key === "TITLE") t.chapterTitle = val;
      else if (key === "CHAPTER_TYPE" || key === "TYPE") t.chapterType = val.toUpperCase() === "LONG" ? "long" : "standard";
      else if (key === "TOTAL_PAGES" || key === "PAGES") t.totalPages = Math.max(1, parseInt(val, 10) || 24);
      else if (key === "FLASH_NOTE" || key === "NOTE") t.flashNotes.push(val);
      else if (key === "OUTCOME" || key === "LEARNING_OUTCOME") t.learningOutcomes.push(val);
      else if (key === "WRITING_PROMPT") t.writingPrompt = val;
      else if (key === "WORD_LIMIT") {
        const nums = val.split(/[-–\s]+/).map((n) => parseInt(n, 10)).filter((n) => !isNaN(n));
        if (nums.length >= 2) {
          t.minWords = nums[0];
          t.maxWords = nums[1];
        }
      }
    }
  }
  flush();
  if (!t.chapterTitle && !t.flashNotes.length && !t.questions.length && !t.writingPrompt) {
    throw new Error("টেমপ্লেটে কোনো অধ্যায় তথ্য বা প্রশ্ন পাওয়া যায়নি।");
  }
  return t;
}
