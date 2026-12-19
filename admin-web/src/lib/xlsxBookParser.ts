/**
 * Zero-dependency OOXML (.xlsx) 7/8-Sheet Master Book Workbook Parser, Merger & Validator (v5.3.0)
 * Works in all modern browsers (Chrome, Edge, Firefox, Safari) and Node 22+
 * using standard Web Streams `DecompressionStream("deflate-raw")`.
 */

export interface ReadingMatrixEntry {
  seq_no: number;
  session_no: number;
  printed_pages: string;
  pdf_pages: string;
  duration_min: number;
  title: string;
  focus_en: string;
  focus_bn: string;
  activity: string;
}

export interface KeyTermEntry {
  term: string;
  meaning_en: string;
  meaning_bn: string;
  book_page: string;
}

export interface PracticalTaskMeta {
  title_en: string;
  title_bn: string;
  category: string;
  submission_type: string;
  connected_output: string;
  instructions_en: string;
  instructions_bn: string;
  target_length: string;
  deadline_days: number;
  max_marks: number;
  grading_rubric: string;
  private_to_mentor: boolean;
  carries_forward_to: string;
}

export interface ParsedWorkbookQuestion {
  question_no: number;
  section_code: string;
  category: string;
  question_type_label: string;
  is_auto_scored: boolean;
  is_genuineness_check: boolean;
  max_marks: number;
  domain: string;
  difficulty: string;
  book_page_ref: string;
  prompt_en: string;
  prompt_bn: string;
  options: string[];
  correct_answer: string;
  explanation_bn: string;
  explanation_en: string;
  model_points: string[];
}

export interface ParsedWorkbookChapter {
  chapter_no: number;
  title: string;
  title_en: string;
  type: "standard" | "long" | "short";
  printed_pages: string;
  pdf_pages: string;
  total_pages: number;
  default_reading_minutes: number;
  sessions_req: number;
  sections: { id: string; title: string }[];
  genuineness_q_nos: number[];
  unlock_condition: string;
  summary_bilingual: string;
  reading_matrix: ReadingMatrixEntry[];
  slide_plan: ReadingMatrixEntry[];
  key_terms: KeyTermEntry[];
  flash_notes: string[];
  learning_outcomes: string[];
  questions: ParsedWorkbookQuestion[];
  practical_task: PracticalTaskMeta | Record<string, never>;
  writing_task_prompt: string;
  min_words: number;
  max_words: number;
  content_mode?: "pdf" | "text" | "hybrid";
  full_text_content?: string;
  audio_summary_url?: string;
  computed_total_marks: number;
  computed_pass_marks: number;
}

export interface WorkbookQualityChecks {
  totalQuestions: number;
  questionsWithPageRef: number;
  questionsBilingual: number;
  autoQuestionsTotal: number;
  autoQuestionsWithAnswer: number;
  matchingQuestionsTotal: number;
  matchingThreeColValid: number;
  directTextChapters: number;
}

export interface ParsedMasterBookWorkbook {
  sheetNames: string[];
  book: {
    title: string;
    subtitle: string;
    author: string;
    publisher_info: string;
    isbn_doi: string;
    category: string;
    pdf_url: string;
    cover_url: string;
    total_chapters: number;
    suggested_pace: string;
    ownership_type: string;
    mentor_name: string;
    registration_fee_bdt: number;
    batch_fee_bdt: number;
    is_free_batch_eligible: boolean;
    commission_rate_percent: number;
    is_first_chapter_free: boolean;
    circle_access: "closed" | "open";
    min_members_to_start: number;
    max_members_limit: number;
    promo_badge_bn: string;
    promo_badge_en: string;
    promo_headline_bn: string;
    promo_headline_en: string;
    quiz_mode: "instant_per_question" | "instant_on_submit" | "delayed_publish";
    arcade_enabled: boolean;
    rules_config: Record<string, unknown>;
  };
  chapters: ParsedWorkbookChapter[];
  warnings: string[];
  skippedExampleRows: number;
  stats: {
    totalChapters: number;
    totalQuestions: number;
    autoQuestions: number;
    manualQuestions: number;
    readingMatrixRows: number;
    slidePlanRows: number;
    keyTermsCount: number;
    learningObjectivesCount: number;
    practicalTasksCount: number;
  };
  qualityChecks: WorkbookQualityChecks;
}

// ---------------------------------------------------------------------------
// 0. Official SPARC Master Book (.xlsx) AI Prompt Builder
// ---------------------------------------------------------------------------
export function buildMasterXlsxAiPrompt(opts?: {
  bookTitle?: string;
  author?: string;
  totalChapters?: number;
}): string {
  const customHeader =
    opts?.bookTitle || opts?.totalChapters
      ? `\nTARGET BOOK CONTEXT:\n- Book Title: ${opts.bookTitle || "(Read from attached PDF)"}\n${
          opts?.author ? `- Author(s): ${opts.author}\n` : ""
        }${opts?.totalChapters ? `- Expected Total Chapters: ${opts.totalChapters}\n` : ""}\n`
      : "";

  return `You are an expert University Research Pedagogy Designer and Python (\`openpyxl\`) Workbook Architect for the **SPARC Study Circle** platform.

I am attaching a book PDF (and optionally \`SPARC_Book_Upload_Template.xlsx\`). Your task is to read the book chapter-by-chapter and generate a **complete, production-ready 7-Sheet Excel Workbook (\`.xlsx\`)** following the exact assessment pedagogy used in SPARC's flagship books (*How to Write a Better Thesis* and *Doctoral Proposal Writing*).${customHeader}
====================================================================
PART 1: EXACT 7-SHEET \`.XLSX\` WORKBOOK STRUCTURE (DO NOT RENAME SHEETS OR COLUMNS)
====================================================================
Use Python \`openpyxl\` to generate a valid \`.xlsx\` file containing these exact sheet names in order. Row 4 MUST be the column header row, and data rows MUST start from Row 5:

1) Sheet \`0_Summary_&_Guide\`
   - Brief overview table of the book title, total chapters, total questions, and total marks generated.

2) Sheet \`1_Book_&_Circle_Config\`
   - Row 4 Headers: \`A: Section\` | \`B: Field Name\` | \`C: App DB Key (For Dev)\` | \`D: Value\` | \`E: Allowed Options\`
   - IMPORTANT: The SPARC parser reads **Column C (\`App DB Key (For Dev)\`)** and **Column D (\`Value\`)**. Include these exact keys in Column C (Row 5 onwards) and fill Column D accurately:
     \`book_title\`, \`authors\`, \`publisher_info\`, \`isbn_doi\`, \`category\` (\`Research Methods\` / \`Academic Writing\` / \`Mathematics\` / \`Technical/Vocational\` / \`Language\`), \`pdf_url\`, \`cover_url\`, \`total_chapters\`, \`suggested_pace\`, \`ownership_type\` (\`sparc_inhouse\` or \`independent_mentor\`), \`mentor_name\`, \`registration_fee_bdt\`, \`batch_fee_bdt\` (default \`250\`), \`commission_rate_percent\` (\`0\`), \`is_first_chapter_free\` (\`Yes\`), \`circle_access\` (\`open\` or \`closed\`), \`min_members_to_start\` (\`10\`), \`max_members_limit\` (\`25\`), \`progress_mode\` (\`collective\`), \`rules_source\` (\`sparc_default\`), \`pass_mark_percent\` (\`60\`), \`red_flag_percent\` (\`50\`), \`reattempt_wait_hours\` (\`48\`), \`group_threshold_percent\` (\`80\`), \`max_session_interval_days\` (\`10\`), \`poke_sender_limit_daily\` (\`10\`), \`quiet_hours\` (\`22:00 - 07:00\`), \`practical_submission_mode\` (\`In-App Text / PDF\`), \`quiz_mode\` (\`instant_per_question\`), \`arcade_enabled\` (\`Yes\`), \`promo_badge_bn\`, \`promo_badge_en\`, \`promo_headline_bn\`, \`promo_headline_en\`.

3) Sheet \`2_Chapters_&_Settings\`
   - Row 4 Headers (\`A\` to \`Q\`):
     \`A: Chapter_No\` | \`B: Chapter_Title_EN\` | \`C: Chapter_Title_BN\` | \`D: Chapter_Type\` (\`Standard\`, \`Long\`, or \`Short\`) | \`E: Printed_Pages\` (e.g. \`17-37\`) | \`F: PDF_Pages\` (e.g. \`29-49\`) | \`G: Total_Pages\` (integer) | \`H: Default_Reading_Min\` (\`60\`, \`90\`, \`120\`) | \`I: Sessions_Req\` (\`1\` or \`2\`) | \`J: Sections_to_Tick\` (headings separated by \` | \`) | \`K: Reading_Genuineness_Q_Nos\` (e.g. \`3, 8, 12, 15, 19\`) | \`L: Unlock_Condition\` | \`M: Total_Items\` | \`N: Total_Marks\` | \`O: Pass_Marks\` | \`P: Red_Flag\` | \`Q: Summary_Bilingual\` (2-3 sentence summary in EN + BN).

4) Sheet \`3_Reading_Matrix_&_Slides\`
   - Row 4 Headers (\`A\` to \`K\`):
     \`A: Chapter_No\` | \`B: Row_Type\` (\`Reading_Matrix\` or \`Slide_Plan\`) | \`C: Seq_No\` | \`D: Session_No\` | \`E: Printed_Pages\` | \`F: PDF_Pages\` | \`G: Duration_Min\` | \`H: Section_or_Slide_Title\` | \`I: Focus_Points_EN\` | \`J: Focus_Points_BN\` | \`K: Activity_or_Linked_Qs\`
   - For EVERY chapter, provide 4–6 \`Reading_Matrix\` rows AND 4–6 \`Slide_Plan\` rows (40-min live session outline).

5) Sheet \`4_Key_Terms_&_Objectives\`
   - Row 4 Headers (\`A\` to \`J\`):
     \`A: Chapter_No\` | \`B: Entry_Type\` (\`Key_Term\` or \`Learning_Objective\`) | \`C: Code_or_Term\` | \`D: Bloom_Level\` | \`E: Meaning_or_Objective_EN\` | \`F: Meaning_or_Objective_BN\` | \`G: Self_Rating_Statement_EN\` | \`H: Self_Rating_Statement_BN\` | \`I: Linked_Question_Nos\` | \`J: Book_Page\` (e.g. \`pp. 18–19 (PDF 30–31)\`)
   - For EVERY chapter, include 5–8 \`Key_Term\` rows (powers Gamified Flashcards!) and 4–6 \`Learning_Objective\` rows (powers Self-Rating Calibration!).

6) Sheet \`5_Exercises_&_Answer_Key\`  [CRITICAL SHEET]
   - Row 4 Headers (\`A\` to \`R\`):
     \`A: Chapter_No\` | \`B: Q_No\` (\`1..30\` restarting at \`1\` per chapter) | \`C: Section_Code\` (\`A\`..\`J\`) | \`D: Question_Type\` (\`Fill in the Blank\`, \`One Word\`, \`MCQ\`, \`True/False\`, \`Matching\`, \`Short Answer\`, \`Compare\`, \`Scenario\`, \`Application\`, \`Critical Thinking\`) | \`E: Scoring_Mode\` (\`Auto\` for A–E, \`Manual\` for F–J) | \`F: Domain\` (\`Theoretical\` / \`Practical\`) | \`G: Difficulty\` (\`Easy\` / \`Moderate\` / \`Challenging\`) | \`H: Max_Marks\` | \`I: Book_Page\` (**MANDATORY** exact page reference like \`p. 18 (PDF 30)\` or \`pp. 21–24 (PDF 33–36)\`) | \`J: Genuineness_Check\` (\`Yes\` / \`No\`) | \`K: Question_EN\` (**PURE ENGLISH ONLY** — shown FIRST in bold dark text) | \`L: Question_BN\` (**PURE NATURAL BENGALI TRANSLATION ONLY** — shown SECOND in soft muted text; do NOT repeat English or page numbers inside \`Question_BN\`) | \`M: Option_A\` | \`N: Option_B\` | \`O: Option_C\` | \`P: Option_D\` | \`Q: Correct_Answer_or_Model_Points_EN\` | \`R: Explanation_or_Model_Points_BN\`.

7) Sheet \`6_Practical_&_Writing_Tasks\`
   - Row 4 Headers (\`A\` to \`N\`):
     \`A: Chapter_No\` | \`B: Task_Title_EN\` | \`C: Task_Title_BN\` | \`D: Practical_Category\` | \`E: Submission_Type\` | \`F: Connected_Output\` | \`G: Instructions_EN\` | \`H: Instructions_BN\` | \`I: Target_Length_or_Duration\` | \`J: Deadline_Days\` | \`K: Max_Marks\` | \`L: Grading_Rubric\` | \`M: Private_to_Mentor?\` | \`N: Carries_Forward_To\`.

====================================================================
PART 2: CHAPTER QUESTION & MARKS BLUEPRINT + STRICT FORMATTING RULES
====================================================================
• **Standard Chapter (30 Questions = 52 Marks, <=18 pages):**
  - \`A\` (\`Fill in the Blank\`, \`Auto\`, \`1\`m): Q1–Q5 (5m). Use \`__________\` in \`Question_EN\` & \`Question_BN\`. Col \`Q\` = exact answer(s) separated by \`|\`.
  - \`B\` (\`One Word\`, \`Auto\`, \`1\`m): Q6–Q10 (5m). 1–2 word exact answer in Col \`Q\`.
  - \`C\` (\`MCQ\`, \`Auto\`, \`1\`m): Q11–Q15 (5m). \`Option_A..D\` in bilingual format \`"English option — বাংলা অনুবাদ"\`. Col \`Q\` = \`A\`, \`B\`, \`C\`, or \`D\`.
  - \`D\` (\`True/False\`, \`Auto\`, \`1\`m): Q16–Q20 (5m). \`Option_A = True\`, \`Option_B = False\`, Col \`Q\` = \`True\` or \`False\`.
  - \`E\` (\`Matching\`, \`Auto\`, \`4\`m): Q21–Q22 (8m). **STRICT 3-COLUMN CROSS-MATCHING FORMAT:**
    - \`Question_EN\`: \`Match each concept with its role: (1) Item 1; (2) Item 2; (3) Item 3; (4) Item 4.\`
    - \`Question_BN\`: \`প্রতিটি ধারণাকে তার ভূমিকার সাথে মেলান: (1) বিষয় ১; (2) বিষয় ২; (3) বিষয় ৩; (4) বিষয় ৪।\`
    - \`Option_A..D\`: \`(a) English choice — বাংলা অর্থ\` .. \`(d) English choice — বাংলা অর্থ\`
    - Col \`Q\`: \`1-c, 2-d, 3-a, 4-b\` (shuffled mapping).
  - \`F\`–\`J\` (Analytical, \`Manual\`, \`3\`m each): Q23–Q30 (8 Qs = 24m) covering \`F: Short Answer\`, \`G: Compare\`, \`H: Scenario\`, \`I: Application\`, \`J: Critical Thinking\`. Put semicolon-separated English grading points in Col \`Q\` and Bengali rubric in Col \`R\`.

• **Long Chapter (36 Questions = 61 Marks, >18 pages):**
  - \`A\`: 6 Qs (6m), \`B\`: 6 Qs (6m), \`C\`: 6 Qs (6m), \`D\`: 7 Qs (7m), \`E\`: 2 Qs × 4m (8m) [27 Auto = 33m] + \`F–J\`: 8 Qs × 3m + 1 Capstone \`J\` × 4m [9 Manual = 28m] = **36 Qs, 61 Marks**.

====================================================================
PART 3: ANTI-TRUNCATION EXECUTION WORKFLOW
====================================================================
NEVER output placeholders like \`"Question 4..."\` or skip chapters!
1. Inspect the PDF's Table of Contents and page offset (\`PDF Page = Printed Page + Offset\`), then run Python \`openpyxl\` to create \`<Book_Slug>_SPARC_Master.xlsx\` and populate **Sheets 0, 1, 2, 3, 4, and 6** for ALL chapters.
2. Populate **Sheet \`5_Exercises_&_Answer_Key\`** in Python batches of **2–3 chapters at a time**, appending into the SAME \`.xlsx\` file so zero questions get cut off.
3. Run a Python verification check confirming: zero blank \`Book_Page\` (\`Col I\`), zero blank \`Question_EN\`/\`Question_BN\`, non-empty \`Correct_Answer\` (\`Col Q\`) on all \`Auto\` questions, and valid \`(1)..(4)\` + \`(a)..(d)\` 3-column syntax on all \`Matching\` (\`E\`) questions.
4. Provide the completed \`<Book_Slug>_SPARC_Master.xlsx\` download link.`;
}

export const MASTER_XLSX_AI_PROMPT = buildMasterXlsxAiPrompt();

// ---------------------------------------------------------------------------
// 1. Minimal ZIP Extractor (Store + Deflate-Raw via Web DecompressionStream)
// ---------------------------------------------------------------------------
async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  await writer.write(copy);
  await writer.close();

  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const ch of chunks) {
    out.set(ch, offset);
    offset += ch.byteLength;
  }
  return out;
}

async function unzipXlsxEntries(buffer: ArrayBuffer): Promise<Record<string, string>> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // Locate End of Central Directory (EOCD: 0x06054b50)
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error("ফাইলটি বৈধ .xlsx (ZIP) ফরম্যাটে নেই। অনুগ্রহ করে Excel থেকে .xlsx হিসেবে সেভ করুন।");
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder("utf-8");
  const textEntries: Record<string, string> = {};

  let ptr = cdOffset;
  for (let idx = 0; idx < totalEntries; idx++) {
    if (ptr + 46 > bytes.length || view.getUint32(ptr, true) !== 0x02014b50) break;
    const method = view.getUint16(ptr + 10, true);
    const compSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);

    const fileName = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    if (!fileName.endsWith(".xml") && !fileName.endsWith(".rels")) continue;

    if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) continue;
    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const slice = bytes.subarray(dataStart, dataStart + compSize);

    let rawBytes: Uint8Array;
    if (method === 0) {
      rawBytes = slice;
    } else if (method === 8) {
      rawBytes = await inflateRawBytes(slice);
    } else {
      continue;
    }
    textEntries[fileName] = decoder.decode(rawBytes);
  }
  return textEntries;
}

// ---------------------------------------------------------------------------
// 2. Clean OOXML Spreadsheet Reader (SharedStrings + Workbook + Worksheets)
// ---------------------------------------------------------------------------
function decodeXmlEntities(str: string): string {
  return str
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function getAttr(tagAttrs: string, attrName: string): string {
  const m = tagAttrs.match(new RegExp(`(?:^|\\s)${attrName}="([^"]*)"`));
  return m ? decodeXmlEntities(m[1]) : "";
}

function colLettersToIndex(colLetters: string): number {
  let idx = 0;
  for (let i = 0; i < colLetters.length; i++) {
    idx = idx * 26 + (colLetters.charCodeAt(i) - 64);
  }
  return idx - 1; // 0-based (A=0, B=1, ..., R=17)
}

function parseSharedStrings(xml: string | undefined): string[] {
  if (!xml) return [];
  const out: string[] = [];
  const siRegex = /<(?:[a-zA-Z0-9_]+:)?si\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_]+:)?si>/g;
  let siMatch: RegExpExecArray | null;
  while ((siMatch = siRegex.exec(xml)) !== null) {
    const inner = siMatch[1];
    const tRegex = /<(?:[a-zA-Z0-9_]+:)?t\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_]+:)?t>/g;
    let tMatch: RegExpExecArray | null;
    let combined = "";
    while ((tMatch = tRegex.exec(inner)) !== null) {
      combined += decodeXmlEntities(tMatch[1]);
    }
    out.push(combined);
  }
  return out;
}

function parseSheetRows(sheetXml: string, shared: string[]): { rowNo: number; cells: string[] }[] {
  const rows: { rowNo: number; cells: string[] }[] = [];
  const rowRegex = /<(?:[a-zA-Z0-9_]+:)?row\b([^>]*)>([\s\S]*?)<\/(?:[a-zA-Z0-9_]+:)?row>/g;
  let rMatch: RegExpExecArray | null;

  while ((rMatch = rowRegex.exec(sheetXml)) !== null) {
    const rowNo = Number(getAttr(rMatch[1], "r") || rows.length + 1);
    const rowBody = rMatch[2];
    const cells: string[] = [];

    const cellRegex = /<(?:[a-zA-Z0-9_]+:)?c\b([^>/]*)(?:\/>|>([\s\S]*?)<\/(?:[a-zA-Z0-9_]+:)?c>)/g;
    let cMatch: RegExpExecArray | null;
    while ((cMatch = cellRegex.exec(rowBody)) !== null) {
      const attrs = cMatch[1];
      const body = cMatch[2] ?? "";
      const ref = getAttr(attrs, "r");
      const colMatch = ref.match(/^[A-Z]+/);
      const colIdx = colMatch ? colLettersToIndex(colMatch[0]) : cells.length;
      const cType = getAttr(attrs, "t");

      let val = "";
      if (cType === "inlineStr") {
        const tRegex = /<(?:[a-zA-Z0-9_]+:)?t\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_]+:)?t>/g;
        let tm: RegExpExecArray | null;
        while ((tm = tRegex.exec(body)) !== null) {
          val += decodeXmlEntities(tm[1]);
        }
      } else {
        const vMatch = body.match(/<(?:[a-zA-Z0-9_]+:)?v\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_]+:)?v>/);
        const rawV = vMatch ? decodeXmlEntities(vMatch[1]) : "";
        if (cType === "s" && rawV !== "") {
          val = shared[Number(rawV)] ?? "";
        } else if (cType === "b") {
          val = rawV === "1" ? "Yes" : "No";
        } else {
          val = rawV;
        }
      }
      cells[colIdx] = val.trim();
    }

    if (cells.some((c) => c && c.length > 0)) {
      rows.push({ rowNo, cells });
    }
  }
  return rows;
}

// ---------------------------------------------------------------------------
// 3. Domain Mapping Helpers for SPARC_Book_Upload_Template.xlsx
// ---------------------------------------------------------------------------
function parsePositiveInt(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.trim();
  if (!/^\d+(\.0+)?$/.test(cleaned)) return null;
  const n = Math.round(Number(cleaned));
  return n >= 1 ? n : null;
}

function parseWordRange(targetLength: string): { min: number; max: number } {
  const nums = (targetLength.replace(/,/g, "").match(/\d+/g) ?? []).map(Number).filter((n) => n >= 20);
  if (nums.length >= 2) {
    return { min: Math.min(nums[0], nums[1]), max: Math.max(nums[0], nums[1]) };
  }
  if (nums.length === 1) {
    return { min: Math.max(50, Math.round(nums[0] * 0.8)), max: nums[0] };
  }
  return { min: 500, max: 700 };
}

function normalizeQuestionCategory(rawType: string, isAuto: boolean): { category: string; defaultSection: string } {
  const t = rawType.trim().toLowerCase();
  if (t.includes("fill")) return { category: "fill_blank", defaultSection: "A" };
  if (t.includes("one word") || t.includes("one_word")) return { category: "one_word", defaultSection: "B" };
  if (t.includes("mcq") || t.includes("multiple")) return { category: "mcq", defaultSection: "C" };
  if (t.includes("true") || t.includes("false")) return { category: "true_false", defaultSection: "D" };
  if (t.includes("match")) return { category: "matching", defaultSection: "E" };
  if (t.includes("short")) return { category: "short_answer", defaultSection: "F" };
  if (t.includes("compare")) return { category: "compare", defaultSection: "G" };
  if (t.includes("scenario") || t.includes("case")) return { category: "scenario", defaultSection: "H" };
  if (t.includes("application") || t.includes("apply")) return { category: "application", defaultSection: "I" };
  if (t.includes("critical")) return { category: "critical_thinking", defaultSection: "J" };
  return isAuto
    ? { category: "mcq", defaultSection: "C" }
    : { category: "short_answer", defaultSection: "F" };
}

function stripTrailingPageBracket(text: string): { cleaned: string; extractedPage: string } {
  const trimmed = text.trim();
  const m = trimmed.match(/^(.*?)\s*\[((?:pp?\.?|পৃষ্ঠা|পৃ\.?|page)\s*[^[\]]+)\]$/i);
  if (m) {
    return { cleaned: m[1].trim(), extractedPage: m[2].trim() };
  }
  return { cleaned: trimmed, extractedPage: "" };
}

function buildChapterFallbackPageRef(ch: ParsedWorkbookChapter): string {
  const p = ch.printed_pages.trim();
  const pdf = ch.pdf_pages.trim().replace(/^pdf\s*/i, "");
  if (p && pdf) {
    const prefix = /^pp?\./i.test(p) ? "" : p.includes("-") || p.includes("–") || p.includes(",") ? "pp. " : "p. ";
    return `${prefix}${p} (PDF ${pdf})`;
  }
  if (p) {
    const prefix = /^pp?\./i.test(p) ? "" : p.includes("-") || p.includes("–") || p.includes(",") ? "pp. " : "p. ";
    return `${prefix}${p}`;
  }
  if (pdf) return `PDF ${pdf}`;
  if (ch.total_pages > 0) return `pp. 1–${ch.total_pages}`;
  return "";
}

function isValidThreeColMatchingQuestion(q: ParsedWorkbookQuestion): boolean {
  const hasLeftNumbered =
    /\(1\)\s*\S+/.test(q.prompt_en) ||
    /\(1\)\s*\S+/.test(q.prompt_bn);
  const hasTwoLeft =
    /\(2\)\s*\S+/.test(q.prompt_en) ||
    /\(2\)\s*\S+/.test(q.prompt_bn);
  const hasRightOpts = q.options.length >= 2;
  const hasAnswerPairs = /(\d+)\s*[-:=–>.)]+\s*([a-zA-Z])/.test(q.correct_answer);
  return hasLeftNumbered && hasTwoLeft && hasRightOpts && hasAnswerPairs;
}

function computeQualityChecks(chapters: ParsedWorkbookChapter[]): WorkbookQualityChecks {
  let totalQuestions = 0;
  let questionsWithPageRef = 0;
  let questionsBilingual = 0;
  let autoQuestionsTotal = 0;
  let autoQuestionsWithAnswer = 0;
  let matchingQuestionsTotal = 0;
  let matchingThreeColValid = 0;
  let directTextChapters = 0;

  for (const ch of chapters) {
    if ((ch.full_text_content ?? "").trim().length > 0) {
      directTextChapters++;
    }
    for (const q of ch.questions) {
      totalQuestions++;
      if (q.book_page_ref.trim().length > 0) questionsWithPageRef++;
      if (q.prompt_en.trim().length > 0 && q.prompt_bn.trim().length > 0) questionsBilingual++;
      if (q.is_auto_scored) {
        autoQuestionsTotal++;
        if (q.correct_answer.trim().length > 0) autoQuestionsWithAnswer++;
      }
      if (q.category === "matching" || q.section_code === "E") {
        matchingQuestionsTotal++;
        if (isValidThreeColMatchingQuestion(q)) matchingThreeColValid++;
      }
    }
  }

  return {
    totalQuestions,
    questionsWithPageRef,
    questionsBilingual,
    autoQuestionsTotal,
    autoQuestionsWithAnswer,
    matchingQuestionsTotal,
    matchingThreeColValid,
    directTextChapters,
  };
}

// ---------------------------------------------------------------------------
// 4. Main Entry: Parse 7/8-Sheet SPARC_Book_Upload_Template.xlsx Buffer
// ---------------------------------------------------------------------------
export async function parseSparcBookXlsx(buffer: ArrayBuffer): Promise<ParsedMasterBookWorkbook> {
  const entries = await unzipXlsxEntries(buffer);
  const workbookXml = entries["xl/workbook.xml"];
  const relsXml = entries["xl/_rels/workbook.xml.rels"];
  if (!workbookXml || !relsXml) {
    throw new Error("এক্সেল ওয়ার্কবুকের শিট কাঠামো পাওয়া যায়নি।");
  }

  const shared = parseSharedStrings(entries["xl/sharedStrings.xml"]);

  const relMap: Record<string, string> = {};
  const relRegex = /<(?:[a-zA-Z0-9_]+:)?Relationship\b([^>]*)\/?>/g;
  let rm: RegExpExecArray | null;
  while ((rm = relRegex.exec(relsXml)) !== null) {
    const id = getAttr(rm[1], "Id");
    const target = getAttr(rm[1], "Target").replace(/^\/+/, "");
    if (id && target) {
      relMap[id] = target.startsWith("xl/") ? target : `xl/${target}`;
    }
  }

  const sheets: { name: string; rows: { rowNo: number; cells: string[] }[] }[] = [];
  const shRegex = /<(?:[a-zA-Z0-9_]+:)?sheet\b([^>]*)\/?>/g;
  let sm: RegExpExecArray | null;
  while ((sm = shRegex.exec(workbookXml)) !== null) {
    const name = getAttr(sm[1], "name");
    const rId = getAttr(sm[1], "r:id") || getAttr(sm[1], "id");
    const path = relMap[rId];
    const xml = path ? entries[path] : undefined;
    if (name && xml) {
      sheets.push({ name, rows: parseSheetRows(xml, shared) });
    }
  }

  const findSheet = (pattern: RegExp) => sheets.find((s) => pattern.test(s.name));

  let s1 = findSheet(/^1[._\s-]|book.*config|config|metadata/i);
  let s2 = findSheet(/^2[._\s-]|chapter.*setting|^chapters$/i);
  const s3 = findSheet(/^3[._\s-]|reading[\s_-]*matrix|slide/i);
  const s4 = findSheet(/^4[._\s-]|key[\s_-]*term|objective/i);
  let s5 = findSheet(/^5[._\s-]|exercise|answer[\s_-]*key|questions?|quiz/i);
  const s6 = findSheet(/^6[._\s-]|practical|writing[\s_-]*task/i);
  const s7 = findSheet(/^7[._\s-]|reading[\s_-]*text|chapter[\s_-]*text/i);

  // Fallback for single-sheet / custom-named workbooks (e.g., "Sheet1")
  if (!s1 && !s2 && !s5 && sheets.length > 0) {
    for (const candidate of sheets) {
      const topText = candidate.rows
        .slice(0, 6)
        .map((r) => r.cells.join(" ").toLowerCase())
        .join(" ");
      if (!s5 && (topText.includes("question_en") || topText.includes("section_code") || topText.includes("q_no"))) {
        s5 = candidate;
      } else if (!s2 && (topText.includes("chapter_title") || topText.includes("printed_pages"))) {
        s2 = candidate;
      } else if (!s1 && (topText.includes("book_title") || topText.includes("app db key"))) {
        s1 = candidate;
      }
    }
  }

  if (!s1 && !s2 && !s5) {
    throw new Error(
      "SPARC স্ট্যান্ডার্ড শিটের নাম (যেমন: 1_Book_&_Circle_Config, 2_Chapters_&_Settings, 5_Exercises_&_Answer_Key) খুঁজে পাওয়া যায়নি।"
    );
  }

  const warnings: string[] = [];

  // --- Sheet 1: Book & Circle Config (Supports 4-col standard & 2-col Key|Value AI layouts) ---
  const cfg: Record<string, string> = {};
  for (const r of s1?.rows ?? []) {
    const c2 = (r.cells[2] ?? "").trim();
    const c3 = (r.cells[3] ?? "").trim();
    const c0 = (r.cells[0] ?? "").trim();
    const c1 = (r.cells[1] ?? "").trim();
    if (c2 && c2 !== "App DB Key (For Dev)" && /^[a-z][a-z0-9_]+$/i.test(c2)) {
      cfg[c2.toLowerCase()] = c3;
    } else if (c0 && /^[a-z]+_[a-z0-9_]+$/i.test(c0)) {
      cfg[c0.toLowerCase()] = c1;
    } else if (c1 && /^[a-z]+_[a-z0-9_]+$/i.test(c1)) {
      cfg[c1.toLowerCase()] = c2;
    }
  }

  const passPct = Math.max(1, Number(cfg.pass_mark_percent ?? 60) || 60);
  const bookTitle = cfg.book_title || "Untitled SPARC Book";
  if (s1 && !cfg.book_title) {
    warnings.push("শিট ১-এ book_title ফাঁকা রয়েছে।");
  }

  const rawQuizMode = (cfg.quiz_mode ?? "instant_per_question").trim().toLowerCase();
  const quizMode: "instant_per_question" | "instant_on_submit" | "delayed_publish" =
    rawQuizMode === "instant_on_submit" || rawQuizMode === "delayed_publish"
      ? rawQuizMode
      : "instant_per_question";
  const arcadeEnabled = !/^(no|false|0|না)$/i.test(cfg.arcade_enabled ?? "Yes");

  const rulesConfig: Record<string, unknown> = {
    progress_mode: cfg.progress_mode || "collective",
    rules_source: cfg.rules_source || "sparc_default",
    pass_mark_percent: passPct,
    red_flag_percent: Number(cfg.red_flag_percent ?? 50) || 50,
    reattempt_wait_hours: Number(cfg.reattempt_wait_hours ?? 48) || 48,
    group_threshold_percent: Number(cfg.group_threshold_percent ?? 80) || 80,
    max_session_interval_days: Number(cfg.max_session_interval_days ?? 10) || 10,
    poke_sender_limit_daily: Number(cfg.poke_sender_limit_daily ?? 10) || 10,
    quiet_hours: cfg.quiet_hours || "22:00 - 07:00",
    practical_submission_mode: cfg.practical_submission_mode || "In-App Text / PDF",
    mentor_name: cfg.mentor_name || "",
    quiz_mode: quizMode,
    arcade_enabled: arcadeEnabled,
  };

  // --- Sheet 2: Chapters Overview ---
  const chapterMap = new Map<number, ParsedWorkbookChapter>();

  const ensureChapter = (chNo: number): ParsedWorkbookChapter => {
    const existing = chapterMap.get(chNo);
    if (existing) return existing;
    const created: ParsedWorkbookChapter = {
      chapter_no: chNo,
      title: `অধ্যায় ${chNo}`,
      title_en: `Chapter ${chNo}`,
      type: "standard",
      printed_pages: "",
      pdf_pages: "",
      total_pages: 12,
      default_reading_minutes: 60,
      sessions_req: 1,
      sections: [],
      genuineness_q_nos: [],
      unlock_condition: "",
      summary_bilingual: "",
      reading_matrix: [],
      slide_plan: [],
      key_terms: [],
      flash_notes: [],
      learning_outcomes: [],
      questions: [],
      practical_task: {},
      writing_task_prompt: "",
      min_words: 500,
      max_words: 700,
      computed_total_marks: 0,
      computed_pass_marks: 0,
    };
    chapterMap.set(chNo, created);
    return created;
  };

  for (const r of s2?.rows ?? []) {
    const chNo = parsePositiveInt(r.cells[0]);
    if (!chNo) continue;
    const ch = ensureChapter(chNo);
    const titleEn = r.cells[1] ?? "";
    const titleBn = r.cells[2] ?? "";
    ch.title_en = titleEn;
    ch.title = titleBn || titleEn || `অধ্যায় ${chNo}`;

    const rawType = (r.cells[3] ?? "standard").toLowerCase();
    ch.type = rawType === "long" ? "long" : rawType === "short" ? "short" : "standard";
    ch.printed_pages = r.cells[4] ?? "";
    ch.pdf_pages = r.cells[5] ?? "";
    ch.total_pages = Math.max(1, Number(r.cells[6] ?? 12) || 12);
    ch.default_reading_minutes = Math.max(5, Number(r.cells[7] ?? 60) || 60);
    ch.sessions_req = Math.max(1, Number(r.cells[8] ?? 1) || 1);

    const secPipe = r.cells[9] ?? "";
    if (secPipe) {
      ch.sections = secPipe
        .split("|")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((title, i) => ({ id: `s-${chNo}-${i + 1}`, title }));
    }

    const genRaw = r.cells[10] ?? "";
    ch.genuineness_q_nos = (genRaw.match(/\d+/g) ?? []).map(Number);
    ch.unlock_condition = r.cells[11] ?? "";
    ch.summary_bilingual = r.cells[16] ?? "";
    if (ch.summary_bilingual) {
      ch.flash_notes.push(`📖 সারসংক্ষেপ: ${ch.summary_bilingual}`);
    }
  }

  // --- Sheet 3: Reading Matrix & Slide Plan ---
  let readingMatrixRows = 0;
  let slidePlanRows = 0;
  for (const r of s3?.rows ?? []) {
    const chNo = parsePositiveInt(r.cells[0]);
    if (!chNo) continue;
    const ch = ensureChapter(chNo);
    const rowType = (r.cells[1] ?? "").toLowerCase();
    const item: ReadingMatrixEntry = {
      seq_no: Number(r.cells[2] ?? 1) || 1,
      session_no: Number(r.cells[3] ?? 1) || 1,
      printed_pages: r.cells[4] ?? "",
      pdf_pages: r.cells[5] ?? "",
      duration_min: Number(r.cells[6] ?? 10) || 10,
      title: r.cells[7] ?? "",
      focus_en: r.cells[8] ?? "",
      focus_bn: r.cells[9] ?? "",
      activity: r.cells[10] ?? "",
    };
    if (rowType.includes("slide")) {
      ch.slide_plan.push(item);
      slidePlanRows++;
    } else {
      ch.reading_matrix.push(item);
      readingMatrixRows++;
    }
  }

  // --- Sheet 4: Key Terms & Learning Objectives ---
  let keyTermsCount = 0;
  let learningObjectivesCount = 0;
  for (const r of s4?.rows ?? []) {
    const chNo = parsePositiveInt(r.cells[0]);
    if (!chNo) continue;
    const ch = ensureChapter(chNo);
    const entryType = (r.cells[1] ?? "").toLowerCase();
    const codeOrTerm = r.cells[2] ?? "";
    const bloom = r.cells[3] ?? "";
    const meaningEn = r.cells[4] ?? "";
    const meaningBn = r.cells[5] ?? "";
    const selfEn = r.cells[6] ?? "";
    const selfBn = r.cells[7] ?? "";
    const page = r.cells[9] ?? "";

    if (entryType.includes("term")) {
      ch.key_terms.push({
        term: codeOrTerm,
        meaning_en: meaningEn,
        meaning_bn: meaningBn,
        book_page: page,
      });
      ch.flash_notes.push(
        `🔑 ${codeOrTerm}${page && page !== "-" ? ` (${page})` : ""}: ${meaningBn || meaningEn}${
          meaningBn && meaningEn ? ` — ${meaningEn}` : ""
        }`
      );
      keyTermsCount++;
    } else {
      const statementBn = selfBn && selfBn !== "-" ? selfBn : meaningBn;
      const statementEn = selfEn && selfEn !== "-" ? selfEn : meaningEn;
      const prefix = codeOrTerm ? `${codeOrTerm}${bloom && bloom !== "-" ? ` [${bloom}]` : ""}: ` : "";
      const combined =
        statementBn && statementEn && statementBn !== statementEn
          ? `${prefix}${statementBn} (${statementEn})`
          : `${prefix}${statementBn || statementEn}`;
      if (combined.trim()) {
        ch.learning_outcomes.push(combined.trim());
        learningObjectivesCount++;
      }
    }
  }

  // --- Sheet 5: Exercises & Locked Answer Key (v5.3.0 Clean Bilingual + Guaranteed Page Ref) ---
  let autoQuestions = 0;
  let manualQuestions = 0;
  let fallbackPageRefUsed = 0;

  for (const r of s5?.rows ?? []) {
    const chNo = parsePositiveInt(r.cells[0]);
    if (!chNo) continue;
    const rawEn = r.cells[10] ?? "";
    const rawBn = r.cells[11] ?? "";
    if (!rawEn && !rawBn) continue;

    const ch = ensureChapter(chNo);
    const qNo = parsePositiveInt(r.cells[1]) ?? ch.questions.length + 1;
    const rawSec = (r.cells[2] ?? "").trim().toUpperCase();
    const qTypeLabel = r.cells[3] ?? "MCQ";
    const scoringMode = (r.cells[4] ?? "Auto").toLowerCase();
    const isAuto = !scoringMode.includes("manual");

    const { category, defaultSection } = normalizeQuestionCategory(qTypeLabel, isAuto);
    const sectionCode =
      rawSec.length === 1 && /^[A-J]$/.test(rawSec) ? rawSec : defaultSection;

    const maxMarks = Math.max(
      1,
      Number(r.cells[7] ?? (category === "matching" ? 4 : isAuto ? 1 : 3)) ||
        (category === "matching" ? 4 : isAuto ? 1 : 3)
    );

    const strippedEn = stripTrailingPageBracket(rawEn);
    const strippedBn = stripTrailingPageBracket(rawBn);
    const cleanEn = strippedEn.cleaned;
    // Strip accidental trailing "(English duplicate)" if someone pasted combined text into Question_BN
    let cleanBn = strippedBn.cleaned;
    if (cleanEn && cleanBn.endsWith(`(${cleanEn})`)) {
      cleanBn = cleanBn.slice(0, cleanBn.length - (`(${cleanEn})`).length).trim();
    }

    let pageRef = (r.cells[8] ?? "").trim() || strippedEn.extractedPage || strippedBn.extractedPage;
    if (!pageRef) {
      pageRef = buildChapterFallbackPageRef(ch);
      if (pageRef) fallbackPageRefUsed++;
    }

    const genFlag =
      /^(yes|true|1|হ্যাঁ)$/i.test(r.cells[9] ?? "") || ch.genuineness_q_nos.includes(qNo);

    const options = [r.cells[12], r.cells[13], r.cells[14], r.cells[15]]
      .map((o) => (o ?? "").trim())
      .filter((o) => o !== "" && o !== "-");

    let rawAnswer = (r.cells[16] ?? "").trim();
    const rawExplainBn = (r.cells[17] ?? "").trim();

    // If MCQ has letter 'A'|'B'|'C'|'D' and corresponding option text exists, resolve to exact option text
    if (category === "mcq" && /^[A-D]$/i.test(rawAnswer)) {
      const idx = rawAnswer.toUpperCase().charCodeAt(0) - 65;
      if (options[idx]) {
        rawAnswer = options[idx];
      }
    }

    const modelPoints = !isAuto
      ? [
          ...rawAnswer
            .split(";")
            .map((x) => x.trim())
            .filter(Boolean),
          ...(rawExplainBn ? [rawExplainBn] : []),
        ]
      : [];

    ch.questions.push({
      question_no: qNo,
      section_code: sectionCode,
      category,
      question_type_label: qTypeLabel,
      is_auto_scored: isAuto,
      is_genuineness_check: genFlag,
      max_marks: maxMarks,
      domain: r.cells[5] || "Theoretical",
      difficulty: r.cells[6] || "Moderate",
      book_page_ref: pageRef,
      prompt_en: cleanEn,
      prompt_bn: cleanBn || cleanEn,
      options,
      correct_answer: isAuto ? rawAnswer : "",
      explanation_bn: rawExplainBn,
      explanation_en: !isAuto ? rawAnswer : "",
      model_points: modelPoints,
    });

    if (isAuto) autoQuestions++;
    else manualQuestions++;
  }

  if (fallbackPageRefUsed > 0) {
    warnings.push(
      `${fallbackPageRefUsed}টি প্রশ্নে সরাসরি Book_Page ফাঁকা থাকায় অধ্যায়ের পৃষ্ঠা-পরিসর স্বয়ংক্রিয়ভাবে বসানো হয়েছে।`
    );
  }

  // --- Sheet 6: Practical & Research Writing Tasks ---
  let skippedExampleRows = 0;
  let practicalTasksCount = 0;
  for (const r of s6?.rows ?? []) {
    const rawColA = (r.cells[0] ?? "").trim();
    if (!rawColA || rawColA === "Chapter_No" || rawColA.startsWith("6.")) continue;
    if (rawColA.startsWith("[")) {
      skippedExampleRows++;
      continue;
    }
    const chNo = parsePositiveInt(rawColA);
    if (!chNo) continue;

    const ch = ensureChapter(chNo);
    const titleEn = r.cells[1] ?? "";
    const titleBn = r.cells[2] ?? "";
    const pracCat = r.cells[3] ?? "Research Writing";
    const subType = r.cells[4] ?? "In-App Text / PDF";
    const connectedOut = r.cells[5] ?? "";
    const instEn = r.cells[6] ?? "";
    const instBn = r.cells[7] ?? "";
    const targetLen = r.cells[8] ?? "500-700 words";
    const deadlineDays = Math.max(1, Number(r.cells[9] ?? 7) || 7);
    const maxMarks = Math.max(1, Number(r.cells[10] ?? 5) || 5);
    const rubric = r.cells[11] ?? "";
    const privMentor = /^(yes|true|1|হ্যাঁ)$/i.test(r.cells[12] ?? "");
    const carriesTo = r.cells[13] ?? "";

    const { min, max } = parseWordRange(targetLen);
    ch.min_words = min;
    ch.max_words = max;
    ch.practical_task = {
      title_en: titleEn,
      title_bn: titleBn,
      category: pracCat,
      submission_type: subType,
      connected_output: connectedOut,
      instructions_en: instEn,
      instructions_bn: instBn,
      target_length: targetLen,
      deadline_days: deadlineDays,
      max_marks: maxMarks,
      grading_rubric: rubric,
      private_to_mentor: privMentor,
      carries_forward_to: carriesTo,
    };

    const headerPart = [titleBn, titleEn].filter(Boolean).join(" / ");
    const bodyPart = [instBn, instEn].filter(Boolean).join("\n\n");
    ch.writing_task_prompt = `${headerPart ? `${headerPart} (${targetLen}):\n` : ""}${bodyPart}`.trim();
    practicalTasksCount++;
  }

  // --- Sheet 7 (Optional): Direct Chapter Read-Along Full Text & Audio ---
  for (const r of s7?.rows ?? []) {
    const rawColA = (r.cells[0] ?? "").trim();
    if (!rawColA || rawColA === "Chapter_No" || rawColA.startsWith("7.")) continue;
    if (rawColA.startsWith("[")) {
      skippedExampleRows++;
      continue;
    }
    const chNo = parsePositiveInt(rawColA);
    if (!chNo) continue;

    const ch = ensureChapter(chNo);
    const rawMode = (r.cells[1] ?? "").trim().toLowerCase();
    const audioUrl = (r.cells[2] ?? "").trim();
    const fullText = (r.cells[3] ?? "").trim();
    if (rawMode === "pdf" || rawMode === "text" || rawMode === "hybrid") {
      ch.content_mode = rawMode;
    } else if (fullText) {
      ch.content_mode = "hybrid";
    }
    if (audioUrl && /^https?:\/\//i.test(audioUrl)) {
      ch.audio_summary_url = audioUrl;
    }
    if (fullText) {
      ch.full_text_content = fullText;
    }
  }

  // If workbook has Sheet 1 metadata without explicit Sheet 2/5 rows yet, seed starter chapter(s)
  if (chapterMap.size === 0 && (s1 || cfg.book_title)) {
    const starterCount = Math.min(Math.max(Number(cfg.total_chapters ?? 1) || 1, 1), 30);
    for (let i = 1; i <= starterCount; i++) {
      ensureChapter(i);
    }
    warnings.push(`অধ্যায় তালিকা না থাকায় শিট ১ অনুযায়ী ${starterCount}টি প্রাথমিক অধ্যায় তৈরি করা হয়েছে।`);
  }

  // Finalize chapters sorted by chapter_no
  const chapters = Array.from(chapterMap.values()).sort((a, b) => a.chapter_no - b.chapter_no);
  for (const ch of chapters) {
    const chFallbackRef = buildChapterFallbackPageRef(ch);
    ch.questions.sort((a, b) => a.question_no - b.question_no);
    ch.questions.forEach((q, idx) => {
      const seqNo = idx + 1;
      if (!q.book_page_ref && chFallbackRef) {
        q.book_page_ref = chFallbackRef;
      }
      if (q.question_no !== seqNo) {
        q.book_page_ref = q.book_page_ref
          ? `${q.book_page_ref} • Ref Q${q.question_no}`
          : `Ref Q${q.question_no}`;
        q.question_no = seqNo;
      }
    });
    const qSum = ch.questions.reduce((acc, q) => acc + q.max_marks, 0);
    ch.computed_total_marks = qSum > 0 ? qSum : ch.type === "long" ? 61 : ch.type === "short" ? 30 : 52;
    ch.computed_pass_marks = Math.ceil(ch.computed_total_marks * (passPct / 100));

    for (const q of ch.questions) {
      if (q.is_auto_scored && !q.correct_answer.trim()) {
        warnings.push(`অধ্যায় ${ch.chapter_no}, প্রশ্ন ${q.question_no}-এ সঠিক উত্তর (Correct Answer) ফাঁকা রয়েছে।`);
      }
      if ((q.category === "matching" || q.section_code === "E") && !isValidThreeColMatchingQuestion(q)) {
        warnings.push(
          `অধ্যায় ${ch.chapter_no}, প্রশ্ন ${q.question_no} (Matching E): ৩-কলাম বোর্ডের জন্য প্রশ্নে (1)..(4) এবং অপশনে (a)..(d) ও উত্তরে 1-c, 2-d ফরম্যাট ব্যবহার করুন।`
        );
      }
    }
  }

  if (chapters.length === 0) {
    throw new Error("এক্সেল শিটে কোনো অধ্যায় (Chapter 1..N) পাওয়া যায়নি।");
  }

  const declaredTotalChapters = Math.max(
    Number(cfg.total_chapters ?? chapters.length) || chapters.length,
    chapters.length
  );

  const qualityChecks = computeQualityChecks(chapters);

  return {
    sheetNames: sheets.map((s) => s.name),
    book: {
      title: bookTitle,
      subtitle: cfg.suggested_pace || cfg.publisher_info || "",
      author: cfg.authors || "SPARC Author",
      publisher_info: cfg.publisher_info || "",
      isbn_doi: cfg.isbn_doi || "",
      category: cfg.category || "Research Methods",
      pdf_url: /^https?:\/\//i.test(cfg.pdf_url ?? "") ? cfg.pdf_url : "",
      cover_url: /^(https?:\/\/|data:image\/)/i.test(cfg.cover_url ?? "") ? cfg.cover_url : "",
      total_chapters: declaredTotalChapters,
      suggested_pace: cfg.suggested_pace || "",
      ownership_type: cfg.ownership_type || "sparc_inhouse",
      mentor_name: cfg.mentor_name || "",
      registration_fee_bdt: Math.max(0, Number(cfg.registration_fee_bdt ?? 0) || 0),
      batch_fee_bdt: Math.max(0, Number(cfg.batch_fee_bdt ?? 250) || 250),
      is_free_batch_eligible: !/^(no|false|0|না)$/i.test(cfg.is_free_batch_eligible ?? "Yes"),
      commission_rate_percent: Math.max(0, Number(cfg.commission_rate_percent ?? 0) || 0),
      is_first_chapter_free: !/^(no|false|0|না)$/i.test(cfg.is_first_chapter_free ?? "Yes"),
      circle_access: /^closed$/i.test(cfg.circle_access ?? "open") ? "closed" : "open",
      min_members_to_start: Math.max(2, Number(cfg.min_members_to_start ?? 10) || 10),
      max_members_limit: Math.max(5, Number(cfg.max_members_limit ?? 25) || 25),
      promo_badge_bn: cfg.promo_badge_bn || "",
      promo_badge_en: cfg.promo_badge_en || "",
      promo_headline_bn: cfg.promo_headline_bn || "",
      promo_headline_en: cfg.promo_headline_en || "",
      quiz_mode: quizMode,
      arcade_enabled: arcadeEnabled,
      rules_config: rulesConfig,
    },
    chapters,
    warnings,
    skippedExampleRows,
    stats: {
      totalChapters: chapters.length,
      totalQuestions: autoQuestions + manualQuestions,
      autoQuestions,
      manualQuestions,
      readingMatrixRows,
      slidePlanRows,
      keyTermsCount,
      learningObjectivesCount,
      practicalTasksCount,
    },
    qualityChecks,
  };
}

// ---------------------------------------------------------------------------
// 5. Multi-File Batch Workbook Merger (Combine Ch 1-4.xlsx + Ch 5-8.xlsx + ...)
// ---------------------------------------------------------------------------
export function mergeParsedMasterWorkbooks(
  workbooks: ParsedMasterBookWorkbook[]
): ParsedMasterBookWorkbook {
  if (workbooks.length === 0) {
    throw new Error("মার্জ করার জন্য অন্তত একটি বৈধ .xlsx ফাইল প্রয়োজন।");
  }
  if (workbooks.length === 1) return workbooks[0];

  // Pick the richest base book config (first workbook with a real book title)
  const primary =
    workbooks.find((w) => w.book.title && w.book.title !== "Untitled SPARC Book") ?? workbooks[0];

  const mergedChapterMap = new Map<number, ParsedWorkbookChapter>();
  const sheetSet = new Set<string>();
  const warningSet = new Set<string>();
  let skippedExampleRows = 0;

  for (const wb of workbooks) {
    wb.sheetNames.forEach((s) => sheetSet.add(s));
    wb.warnings.forEach((w) => warningSet.add(w));
    skippedExampleRows += wb.skippedExampleRows;

    for (const incoming of wb.chapters) {
      const prev = mergedChapterMap.get(incoming.chapter_no);
      if (!prev) {
        mergedChapterMap.set(incoming.chapter_no, { ...incoming });
      } else {
        mergedChapterMap.set(incoming.chapter_no, {
          ...prev,
          title:
            incoming.title && incoming.title !== `অধ্যায় ${incoming.chapter_no}`
              ? incoming.title
              : prev.title,
          title_en:
            incoming.title_en && incoming.title_en !== `Chapter ${incoming.chapter_no}`
              ? incoming.title_en
              : prev.title_en,
          type: incoming.type !== "standard" ? incoming.type : prev.type,
          printed_pages: incoming.printed_pages || prev.printed_pages,
          pdf_pages: incoming.pdf_pages || prev.pdf_pages,
          total_pages: incoming.total_pages !== 12 ? incoming.total_pages : prev.total_pages,
          default_reading_minutes:
            incoming.default_reading_minutes !== 60
              ? incoming.default_reading_minutes
              : prev.default_reading_minutes,
          sessions_req: incoming.sessions_req > 1 ? incoming.sessions_req : prev.sessions_req,
          sections: incoming.sections.length > 0 ? incoming.sections : prev.sections,
          genuineness_q_nos:
            incoming.genuineness_q_nos.length > 0 ? incoming.genuineness_q_nos : prev.genuineness_q_nos,
          unlock_condition: incoming.unlock_condition || prev.unlock_condition,
          summary_bilingual: incoming.summary_bilingual || prev.summary_bilingual,
          reading_matrix:
            incoming.reading_matrix.length > 0 ? incoming.reading_matrix : prev.reading_matrix,
          slide_plan: incoming.slide_plan.length > 0 ? incoming.slide_plan : prev.slide_plan,
          key_terms: incoming.key_terms.length > 0 ? incoming.key_terms : prev.key_terms,
          flash_notes: incoming.flash_notes.length > 0 ? incoming.flash_notes : prev.flash_notes,
          learning_outcomes:
            incoming.learning_outcomes.length > 0 ? incoming.learning_outcomes : prev.learning_outcomes,
          questions: incoming.questions.length > 0 ? incoming.questions : prev.questions,
          practical_task:
            "title_bn" in incoming.practical_task ? incoming.practical_task : prev.practical_task,
          writing_task_prompt: incoming.writing_task_prompt || prev.writing_task_prompt,
          min_words: incoming.writing_task_prompt ? incoming.min_words : prev.min_words,
          max_words: incoming.writing_task_prompt ? incoming.max_words : prev.max_words,
          content_mode: incoming.content_mode ?? prev.content_mode,
          full_text_content: incoming.full_text_content || prev.full_text_content,
          audio_summary_url: incoming.audio_summary_url || prev.audio_summary_url,
          computed_total_marks:
            incoming.questions.length > 0 ? incoming.computed_total_marks : prev.computed_total_marks,
          computed_pass_marks:
            incoming.questions.length > 0 ? incoming.computed_pass_marks : prev.computed_pass_marks,
        });
      }
    }
  }

  const chapters = Array.from(mergedChapterMap.values()).sort((a, b) => a.chapter_no - b.chapter_no);

  let autoQuestions = 0;
  let manualQuestions = 0;
  let readingMatrixRows = 0;
  let slidePlanRows = 0;
  let keyTermsCount = 0;
  let learningObjectivesCount = 0;
  let practicalTasksCount = 0;

  for (const ch of chapters) {
    readingMatrixRows += ch.reading_matrix.length;
    slidePlanRows += ch.slide_plan.length;
    keyTermsCount += ch.key_terms.length;
    learningObjectivesCount += ch.learning_outcomes.length;
    if ("title_bn" in ch.practical_task) practicalTasksCount++;
    for (const q of ch.questions) {
      if (q.is_auto_scored) autoQuestions++;
      else manualQuestions++;
    }
  }

  const maxChapterNo = chapters.reduce((m, c) => Math.max(m, c.chapter_no), chapters.length);
  const qualityChecks = computeQualityChecks(chapters);

  return {
    sheetNames: Array.from(sheetSet),
    book: {
      ...primary.book,
      total_chapters: Math.max(primary.book.total_chapters, chapters.length, maxChapterNo),
    },
    chapters,
    warnings: Array.from(warningSet),
    skippedExampleRows,
    stats: {
      totalChapters: chapters.length,
      totalQuestions: autoQuestions + manualQuestions,
      autoQuestions,
      manualQuestions,
      readingMatrixRows,
      slidePlanRows,
      keyTermsCount,
      learningObjectivesCount,
      practicalTasksCount,
    },
    qualityChecks,
  };
}
