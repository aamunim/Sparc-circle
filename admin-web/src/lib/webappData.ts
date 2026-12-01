"use client";

import { getServer, server } from "@/lib/server";
import type { WordCue } from "@/lib/wordSync";

export type AppLang = "bn" | "en";
export type ReaderPaper = "white" | "sepia" | "mint" | "night";

export interface WebCustomization {
  appTitle: string;
  taglineBn: string;
  taglineEn: string;
  announcementBn: string;
  announcementEn: string;
  showAnnouncement: boolean;
  bkashNumber: string;
  nagadNumber: string;
  rocketNumber: string;
  minTopupBdt: number;
  borrowDepositBdt: number;
  paymentInstructionsBn: string;
  customJitsiUrl: string;
  aiCoachEnabled: boolean;
}

export interface WebQuestion {
  id: string;
  chapterId: string;
  questionNo: number;
  sectionCode: string;
  category: string;
  isAutoScored: boolean;
  isGenuinenessCheck: boolean;
  maxMarks: number;
  promptBn: string;
  options: string[];
  correctAnswer: string | null;
  explanationBn: string;
  modelPoints: string[];
}

export interface WebSection {
  id: string;
  title: string;
}

export interface WebReadingMatrixRow {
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

export interface WebKeyTerm {
  term: string;
  meaning_en: string;
  meaning_bn: string;
  book_page: string;
}

export interface WebPracticalTask {
  title_en?: string;
  title_bn?: string;
  category?: string;
  submission_type?: string;
  connected_output?: string;
  instructions_en?: string;
  instructions_bn?: string;
  target_length?: string;
  deadline_days?: number;
  max_marks?: number;
  grading_rubric?: string;
  private_to_mentor?: boolean;
  carries_forward_to?: string;
}

export interface WebChapter {
  id: string;
  bookId: string;
  chapterNo: number;
  title: string;
  titleEn?: string;
  type: "standard" | "long" | "short";
  printedPages?: string;
  pdfPages?: string;
  totalPages: number;
  defaultReadingMinutes: number;
  audioSummaryUrl: string;
  audioDurationSeconds: number;
  totalMarks: number;
  passMarks: number;
  flashNotes: string[];
  sections: WebSection[];
  learningOutcomes: string[];
  questions: WebQuestion[];
  writingTaskPrompt: string;
  minWords: number;
  maxWords: number;
  contentMode: "pdf" | "text" | "hybrid";
  fullTextContent: string;
  chapterPdfUrl: string;
  wordTimestamps: WordCue[];
  readingMatrix?: WebReadingMatrixRow[];
  slidePlan?: WebReadingMatrixRow[];
  keyTerms?: WebKeyTerm[];
  practicalTask?: WebPracticalTask;
}

export interface WebBook {
  id: string;
  title: string;
  subtitle: string;
  author: string;
  category: string;
  pdfUrl: string;
  physicalPriceBdt: number;
  totalChapters: number;
  isFirstChapterFree: boolean;
  minMembersRequired: number;
  sourceAttribution: string;
  chapters: WebChapter[];
}

export interface WebProfile {
  id: string;
  name: string;
  email: string;
  department: string;
  institution: string;
  bio: string;
  dailyGoalMinutes: number;
  researchInterests: string[];
  skills: string[];
  role: string;
  baseRole: string;
  rating: number;
  points: number;
  streakDays: number;
  referralCode: string;
  walletBalance: number;
  earnedBadges: string[];
}

export interface WebCircle {
  id: string;
  name: string;
  bookId: string;
  bookTitle: string;
  minMembersRequired: number;
  maxMembers: number;
  status: "forming" | "active" | "completed";
  memberIds: string[];
  createdBy: string | null;
  supervisorId: string | null;
  circleLeadId: string | null;
  circleLeadVotes: Record<string, string>;
  currentGroupChapter: number;
  isPrivate: boolean;
  inviteCode: string;
  scheduleLabel: string;
  defaultMeetingUrl: string;
  circleRules: string;
}

export type ProgressStage =
  | "Not Started"
  | "Reading Started"
  | "Reading in Progress"
  | "Reading Completed"
  | "Exercises Submitted"
  | "Learning Verified";

export const PROGRESS_STAGES: { key: ProgressStage; bn: string; en: string; step: number }[] = [
  { key: "Not Started", bn: "শুরু হয়নি", en: "Not Started", step: 1 },
  { key: "Reading Started", bn: "পাঠ শুরু", en: "Reading Started", step: 2 },
  { key: "Reading in Progress", bn: "পাঠ চলমান", en: "In Progress", step: 3 },
  { key: "Reading Completed", bn: "পড়া সম্পন্ন", en: "Reading Done", step: 4 },
  { key: "Exercises Submitted", bn: "অনুশীলনী জমা", en: "Submitted", step: 5 },
  { key: "Learning Verified", bn: "যাচাইকৃত (Verified)", en: "Verified", step: 6 },
];

export interface WebProgress {
  id: string;
  circleId: string;
  userId: string;
  chapterId: string;
  chapterNo: number;
  status: ProgressStage;
  targetDays: number;
  dailyTargetPages: number;
  completedSections: string[];
  submittedAnswers: Record<string, string>;
  autoScore: number;
  firstAutoScore: number | null;
  reattemptUsed: boolean;
  supervisorScore: number | null;
  selfRatings: number[];
  writingSubmitted: boolean;
  writingContent: string;
  writingApproved: boolean;
  submissionUrl?: string;
}

export interface WebHighlight {
  id: string;
  userId: string;
  userName: string;
  bookId: string;
  chapterId: string;
  pageNo: number;
  highlightedText: string;
  noteText: string;
  isUnderline: boolean;
  visibility: "private" | "supervisor" | "group";
  createdAt: string;
}

export interface WebPoll {
  id: string;
  circleId: string;
  chapterNo: number;
  question: string;
  options: string[];
  votesByUser: Record<string, number>;
}

export interface WebDebateThread {
  id: string;
  circleId: string;
  chapterNo: number;
  title: string;
}

export interface WebDebateComment {
  id: string;
  threadId: string;
  authorId: string;
  authorName: string;
  stance: "support" | "counter" | "synthesis";
  body: string;
  createdAt: string;
}

export interface WebPoke {
  id: string;
  circleId: string;
  chapterNo: number;
  senderId: string;
  senderName: string;
  receiverId: string;
  receiverName: string;
  presetMessage: string;
  quickReply: string | null;
  createdAt: string;
}

export interface WebSession {
  id: string;
  circleId: string;
  chapterNo: number;
  partNo: number;
  title: string;
  presenterUserId: string | null;
  presenterName: string;
  scheduledAt: string;
  durationMinutes: number;
  videoProvider: string;
  meetingUrl: string;
  slideUploadUrl: string;
}

export interface WebMessage {
  id: string;
  senderId: string;
  senderName: string;
  receiverId: string;
  receiverName: string;
  body: string;
  createdAt: string;
}

export interface WebWalletTx {
  id: string;
  txType: string;
  amountBdt: number;
  status: string;
  ref: string;
  notes: string;
  createdAt: string;
}

export interface WebBookOrder {
  id: string;
  bookId: string;
  bookTitle: string;
  orderMode: string;
  address: string;
  phone: string;
  amountBdt: number;
  status: string;
  createdAt: string;
}

export interface AiCoachResponse {
  wordCount: number;
  academicToneScore: number;
  toneFeedback: string;
  grammarSuggestions: string[];
  structureSuggestions: string[];
}

export interface WebWorkspaceSnapshot {
  customization: WebCustomization;
  meProfile: WebProfile;
  profiles: WebProfile[];
  books: WebBook[];
  circles: WebCircle[];
  publicMemberStages: Record<string, Record<string, ProgressStage>>; // circleId -> userId -> stage
  myProgress: WebProgress[];
  highlights: WebHighlight[];
  polls: WebPoll[];
  debateThreads: WebDebateThread[];
  debateComments: WebDebateComment[];
  pokes: WebPoke[];
  sessions: WebSession[];
  messages: WebMessage[];
  walletTxs: WebWalletTx[];
  bookOrders: WebBookOrder[];
}

export const DEFAULT_CUSTOMIZATION: WebCustomization = {
  appTitle: "SPARC Study Circle",
  taglineBn: "বই পড়তে পড়তে লেখা শেখা — দলগত একাডেমিক পাঠ ও গবেষণা প্ল্যাটফর্ম",
  taglineEn: "Learn Scholarly Writing While Reading Together",
  announcementBn: "নতুন কোহর্টে স্বাগতম! অধ্যায় ১ সবার জন্য ফ্রি — স্টাডি সার্কেলে যুক্ত হয়ে সহপাঠীদের সাথে পাঠ শুরু করুন।",
  announcementEn: "Welcome to SPARC Study Circle! Chapter 1 is free for everyone.",
  showAnnouncement: true,
  bkashNumber: "01700-000000",
  nagadNumber: "01800-000000",
  rocketNumber: "",
  minTopupBdt: 100,
  borrowDepositBdt: 200,
  paymentInstructionsBn: "Send Money / Payment শেষে আপনার ১১ সংখ্যার মোবাইল নম্বর এবং সঠিক TrxID ফর্মে জমা দিন।",
  customJitsiUrl: "https://meet.jit.si",
  aiCoachEnabled: true,
};

const FALLBACK_GUEST_BOOK: WebBook = {
  id: "guest-preview-book-1",
  title: "সমাজ-গবেষণার প্রবেশদ্বার: প্রশ্ন থেকে প্রবন্ধ",
  subtitle: "বই পড়তে পড়তে একাডেমিক গবেষণা ও প্রবন্ধ লেখার ব্যবহারিক গাইড",
  author: "SPARC Academic Collective",
  category: "গবেষণা পদ্ধতি (Research Methodology)",
  pdfUrl: "",
  physicalPriceBdt: 320,
  totalChapters: 6,
  isFirstChapterFree: true,
  minMembersRequired: 5,
  sourceAttribution: "SPARC Open Educational Preview",
  chapters: [
    {
      id: "guest-preview-ch-1",
      bookId: "guest-preview-book-1",
      chapterNo: 1,
      title: "অধ্যায় ১: সাধারণ কৌতূহলকে কীভাবে গবেষণা প্রশ্নে রূপ দেবেন?",
      type: "standard",
      totalPages: 24,
      defaultReadingMinutes: 45,
      audioSummaryUrl: "",
      audioDurationSeconds: 240,
      totalMarks: 20,
      passMarks: 12,
      flashNotes: [
        "ভালো গবেষণা প্রশ্ন সবসময় সুনির্দিষ্ট, যাচাইযোগ্য এবং প্রেক্ষাপট-নির্ভর হয়।",
        "বই পড়ার সময় প্যাসিভ পাঠক না হয়ে লেখকের যুক্তির প্রমাণ ও সীমাবদ্ধতা চিহ্নিত করুন।",
        "প্রতিটি অধ্যায় শেষে নিজের ভাষায় ৩টি মূল যুক্তি ও ১টি পাল্টা প্রশ্ন লিখে রাখলে গবেষণা প্রবন্ধের ভিত্তি তৈরি হয়।",
      ],
      sections: [
        { id: "s-1", title: "১.১ দৈনন্দিন পর্যবেক্ষণ বনাম একাডেমিক অনুসন্ধান" },
        { id: "s-2", title: "১.২ একটি শক্তিশালী গবেষণা প্রশ্নের ৪টি বৈশিষ্ট্য" },
        { id: "s-3", title: "১.৩ সাহিত্য পর্যালোচনা (Literature Review) পড়ার কৌশল" },
      ],
      learningOutcomes: [
        "বিস্তৃত বিষয় থেকে সুনির্দিষ্ট গবেষণা প্রশ্ন আলাদা করতে পারবেন।",
        "অধ্যায়ের মূল যুক্তি বিশ্লেষণ করে ৫০০ শব্দের একাডেমিক প্রতিক্রিয়া লিখতে পারবেন।",
      ],
      questions: [],
      writingTaskPrompt:
        "আপনার চারপাশের যেকোনো একটি সামাজিক বা শিক্ষাবিষয়ক সমস্যা বেছে নিন এবং সেটিকে একটি সুনির্দিষ্ট গবেষণা প্রশ্নে রূপান্তর করে ৫০০–৭০০ শব্দে সংক্ষিপ্ত একাডেমিক খসড়া লিখুন।",
      minWords: 500,
      maxWords: 700,
      contentMode: "text",
      fullTextContent:
        "গবেষণা শুরু হয় বিস্ময় এবং প্রশ্ন থেকে। আমরা প্রতিদিন আমাদের চারপাশে অসংখ্য সামাজিক, অর্থনৈতিক ও সাংস্কৃতিক পরিবর্তন দেখি — কিন্তু সব পর্যবেক্ষণই গবেষণা নয়। যখন আমরা কোনো ঘটনাকে কেবল বর্ণনা না করে 'কেন ঘটছে', 'কীভাবে ঘটছে' এবং 'কার ওপর কেমন প্রভাব ফেলছে' তা পদ্ধতিগত তথ্য-প্রমাণের আলোকে বোঝার চেষ্টা করি, তখনই একাডেমিক অনুসন্ধানের জন্ম হয়।\n\nঅনেক নবীন গবেষক শুরুতেই খুব বিশাল বিষয় বেছে নেন, যেমন 'বাংলাদেশের শিক্ষা ব্যবস্থা'। কিন্তু এত বড় বিষয়ে একটি প্রবন্ধে গভীর বিশ্লেষণ অসম্ভব। এর বদলে যদি প্রশ্নটি এমন হয় — 'বিশ্ববিদ্যালয় পর্যায়ে পিয়ার স্টাডি সার্কেল শিক্ষার্থীদের একাডেমিক লেখার জড়তা কমাতে কীভাবে ভূমিকা রাখে?' — তবে সেটি হয়ে ওঠে সুনির্দিষ্ট, পরিমাপযোগ্য এবং বাস্তবসম্মত।\n\nSPARC Study Circle-এর মূল দর্শন হলো 'বই পড়তে পড়তে লেখা শেখা'। আপনি যখন সহপাঠীদের সাথে একটি অধ্যায় পড়েন, গুরুত্বপূর্ণ অংশ হাইলাইট করেন, বিতর্কে অংশ নেন এবং প্রতিটি অধ্যায় শেষে ছোট একটি বিশ্লেষণী খসড়া লেখেন, তখন বই শেষ হওয়ার সাথে সাথেই আপনার নিজস্ব একটি পূর্ণাঙ্গ গবেষণাপত্রের ভিত্তি দাঁড়িয়ে যায়।",
      chapterPdfUrl: "",
      wordTimestamps: [],
    },
  ],
};

function asStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val.map((x) => (typeof x === "string" ? x : String(x ?? ""))).filter(Boolean);
}

function asNumberArray(val: unknown): number[] {
  if (!Array.isArray(val)) return [];
  return val.map((x) => Number(x)).filter((n) => !Number.isNaN(n));
}

function parseStage(raw: unknown): ProgressStage {
  const s = typeof raw === "string" ? raw : "";
  const found = PROGRESS_STAGES.find((p) => p.key === s);
  return found ? found.key : "Not Started";
}

function mapCustomization(row: Record<string, unknown> | null | undefined): WebCustomization {
  if (!row) return DEFAULT_CUSTOMIZATION;
  return {
    appTitle: String(row.app_title || DEFAULT_CUSTOMIZATION.appTitle),
    taglineBn: String(row.app_tagline_bn || DEFAULT_CUSTOMIZATION.taglineBn),
    taglineEn: String(row.app_tagline_en || DEFAULT_CUSTOMIZATION.taglineEn),
    announcementBn: String(row.announcement_banner_bn || DEFAULT_CUSTOMIZATION.announcementBn),
    announcementEn: String(row.announcement_banner_en || DEFAULT_CUSTOMIZATION.announcementEn),
    showAnnouncement: row.show_announcement_banner !== false,
    bkashNumber: String(row.bkash_merchant_number || DEFAULT_CUSTOMIZATION.bkashNumber),
    nagadNumber: String(row.nagad_merchant_number || DEFAULT_CUSTOMIZATION.nagadNumber),
    rocketNumber: String(row.rocket_merchant_number || ""),
    minTopupBdt: Number(row.min_topup_bdt ?? 100),
    borrowDepositBdt: Number(row.borrow_deposit_bdt ?? 200),
    paymentInstructionsBn: String(row.payment_instructions_bn || DEFAULT_CUSTOMIZATION.paymentInstructionsBn),
    customJitsiUrl: String(row.custom_jitsi_server_url || "https://meet.jit.si").replace(/\/+$/, ""),
    aiCoachEnabled: row.ai_coach_enabled !== false,
  };
}

function mapBooksAndChapters(
  booksRaw: Record<string, unknown>[],
  chaptersRaw: Record<string, unknown>[],
  questionsByChId: Record<string, WebQuestion[]> = {}
): WebBook[] {
  const chaptersByBook: Record<string, WebChapter[]> = {};
  for (const ch of chaptersRaw) {
    const id = String(ch.id ?? "");
    const bookId = String(ch.book_id ?? "");
    if (!id || !bookId) continue;
    const chapterNo = Number(ch.chapter_no ?? 1);
    const rawSections = Array.isArray(ch.sections) ? ch.sections : [];
    const sections: WebSection[] = rawSections.map((s, idx) => {
      if (s && typeof s === "object") {
        const so = s as Record<string, unknown>;
        return {
          id: String(so.id ?? `s-${idx + 1}`),
          title: String(so.title ?? `পরিচ্ছেদ ${idx + 1}`),
        };
      }
      return { id: `s-${idx + 1}`, title: String(s) };
    });

    const rawCues = Array.isArray(ch.word_timestamps) ? ch.word_timestamps : [];
    const wordTimestamps: WordCue[] = rawCues
      .map((c) => {
        if (!c || typeof c !== "object") return null;
        const co = c as Record<string, unknown>;
        if (typeof co.w !== "string" || typeof co.s !== "number") return null;
        return {
          w: co.w,
          s: co.s,
          e: typeof co.e === "number" ? co.e : co.s + 260,
          p: typeof co.p === "number" ? co.p : 0,
        };
      })
      .filter((x): x is WordCue => x !== null);

    const fullText = String(ch.full_text_content ?? "");
    const rawMode = String(ch.content_mode ?? "");
    const contentMode: "pdf" | "text" | "hybrid" =
      rawMode === "text" || rawMode === "hybrid" || rawMode === "pdf"
        ? rawMode
        : fullText.trim()
        ? "text"
        : "pdf";

    (chaptersByBook[bookId] ??= []).push({
      id,
      bookId,
      chapterNo,
      title: String(ch.title || `অধ্যায় ${chapterNo}`),
      titleEn: String(ch.title_en ?? ""),
      type: ch.type === "long" ? "long" : ch.type === "short" ? "short" : "standard",
      printedPages: String(ch.printed_pages ?? ""),
      pdfPages: String(ch.pdf_pages ?? ""),
      totalPages: Number(ch.total_pages ?? 25),
      defaultReadingMinutes: Number(ch.default_reading_minutes ?? 60),
      audioSummaryUrl: String(ch.audio_summary_url ?? ""),
      audioDurationSeconds: Number(ch.audio_duration_seconds ?? 300),
      totalMarks: Number(ch.total_marks ?? 20),
      passMarks: Number(ch.pass_marks ?? 12),
      flashNotes: asStringArray(ch.flash_notes),
      sections,
      learningOutcomes: asStringArray(ch.learning_outcomes),
      questions: (questionsByChId[id] ?? []).sort((a, b) => a.questionNo - b.questionNo),
      writingTaskPrompt: String(
        ch.writing_task_prompt ||
          "এই অধ্যায়ের মূল তাত্ত্বিক যুক্তি ও বাংলাদেশের প্রেক্ষাপটে এর প্রাসঙ্গিকতা বিশ্লেষণ করে ৫০০–৭০০ শব্দে একটি একাডেমিক খসড়া লিখুন।"
      ),
      minWords: Number(ch.writing_min_words ?? 500),
      maxWords: Number(ch.writing_max_words ?? 700),
      contentMode,
      fullTextContent: fullText,
      chapterPdfUrl: String(ch.chapter_pdf_url ?? ""),
      wordTimestamps,
      readingMatrix: Array.isArray(ch.reading_matrix) ? (ch.reading_matrix as WebReadingMatrixRow[]) : [],
      slidePlan: Array.isArray(ch.slide_plan) ? (ch.slide_plan as WebReadingMatrixRow[]) : [],
      keyTerms: Array.isArray(ch.key_terms) ? (ch.key_terms as WebKeyTerm[]) : [],
      practicalTask:
        ch.practical_task && typeof ch.practical_task === "object"
          ? (ch.practical_task as WebPracticalTask)
          : {},
    });
  }

  Object.values(chaptersByBook).forEach((arr) => arr.sort((a, b) => a.chapterNo - b.chapterNo));

  return booksRaw.map((b) => {
    const id = String(b.id ?? "");
    const chs = chaptersByBook[id] ?? [];
    return {
      id,
      title: String(b.title || "SPARC Book"),
      subtitle: String(b.subtitle ?? ""),
      author: String(b.author ?? "SPARC Author"),
      category: String(b.category ?? "একাডেমিক পাঠ"),
      pdfUrl: String(b.pdf_url ?? ""),
      physicalPriceBdt: Number(b.physical_price_bdt ?? 0),
      totalChapters: Math.max(Number(b.total_chapters ?? chs.length), chs.length, 1),
      isFirstChapterFree: b.is_first_chapter_free !== false,
      minMembersRequired: Number(b.min_members_default ?? 5),
      sourceAttribution: String(b.source_attribution ?? ""),
      chapters: chs,
    };
  });
}

/** Loads published books + free Chapter 1 for unauthenticated Guest Preview mode. */
export async function loadGuestCatalog(): Promise<{ customization: WebCustomization; books: WebBook[] }> {
  const sb = getServer();
  if (!sb) {
    return { customization: DEFAULT_CUSTOMIZATION, books: [FALLBACK_GUEST_BOOK] };
  }
  try {
    const [cfgRes, booksRes, chRes] = await Promise.all([
      sb.from("app_customization").select("*").eq("id", "global").maybeSingle(),
      sb.from("books").select("*").eq("is_published", true).order("created_at", { ascending: true }),
      sb.from("chapters").select("*").eq("chapter_no", 1).order("chapter_no", { ascending: true }),
    ]);
    const customization = mapCustomization((cfgRes.data ?? null) as Record<string, unknown> | null);
    const mapped = mapBooksAndChapters(
      (booksRes.data ?? []) as Record<string, unknown>[],
      (chRes.data ?? []) as Record<string, unknown>[]
    );
    return {
      customization,
      books: mapped.length > 0 ? mapped : [FALLBACK_GUEST_BOOK],
    };
  } catch {
    return { customization: DEFAULT_CUSTOMIZATION, books: [FALLBACK_GUEST_BOOK] };
  }
}

function extractAnswerString(payload: unknown): string {
  if (payload == null) return "";
  if (typeof payload === "string") return payload;
  if (typeof payload === "object") {
    const o = payload as Record<string, unknown>;
    for (const k of ["answer", "text", "value", "response"]) {
      if (typeof o[k] === "string") return o[k] as string;
    }
  }
  return String(payload);
}

/** Full authenticated Student Web App live loader (100% synced with Android). */
export async function loadFullWebWorkspace(myUid: string): Promise<WebWorkspaceSnapshot> {
  const sb = server();

  // Ensure student is in default cohort (best-effort, non-blocking if already joined)
  await sb.rpc("ensure_user_in_default_cohort", { p_user_id: myUid }).then(
    () => null,
    () => null
  );

  const [
    cfgRes,
    profilesRes,
    booksRes,
    chaptersRes,
    questionsRes,
    keysRes,
    circlesRes,
    membersRes,
    leadVotesRes,
  ] = await Promise.all([
    sb.from("app_customization").select("*").eq("id", "global").maybeSingle(),
    sb.from("profiles").select("*").order("gamification_points", { ascending: false }),
    sb.from("books").select("*").eq("is_published", true).order("created_at", { ascending: true }),
    sb.from("chapters").select("*").order("chapter_no", { ascending: true }),
    sb.from("chapter_questions").select("*").order("question_no", { ascending: true }),
    sb.from("chapter_answer_keys").select("*"),
    sb.from("study_circles").select("*").order("created_at", { ascending: true }),
    sb.from("study_circle_members").select("*").eq("invite_status", "joined"),
    sb.from("circle_lead_votes").select("*"),
  ]);

  const customization = mapCustomization((cfgRes.data ?? null) as Record<string, unknown> | null);

  const profiles: WebProfile[] = ((profilesRes.data ?? []) as Record<string, unknown>[]).map((p) => ({
    id: String(p.id ?? ""),
    name: String(p.name || "Researcher"),
    email: String(p.email ?? ""),
    department: String(p.department || "একাডেমিক গবেষণা"),
    institution: String(p.institution ?? ""),
    bio: String(p.bio ?? ""),
    dailyGoalMinutes: Number(p.daily_reading_goal_minutes ?? 30),
    researchInterests: asStringArray(p.research_interests),
    skills: asStringArray(p.skills),
    role: String(p.role || "member"),
    baseRole: String(p.base_role || p.role || "member"),
    rating: Number(p.rating ?? 4.8),
    points: Number(p.gamification_points ?? 0),
    streakDays: Number(p.reading_streak_days ?? 0),
    referralCode: String(p.referral_code ?? ""),
    walletBalance: Number(p.wallet_balance ?? 0),
    earnedBadges: asStringArray(p.earned_badges),
  }));

  const nameById: Record<string, string> = {};
  profiles.forEach((p) => {
    nameById[p.id] = p.name;
  });

  const meProfile: WebProfile =
    profiles.find((p) => p.id === myUid) ?? {
      id: myUid,
      name: "গবেষক",
      email: "",
      department: "একাডেমিক গবেষণা",
      institution: "",
      bio: "",
      dailyGoalMinutes: 30,
      researchInterests: [],
      skills: [],
      role: "member",
      baseRole: "member",
      rating: 5,
      points: 0,
      streakDays: 0,
      referralCode: "",
      walletBalance: 0,
      earnedBadges: [],
    };

  const keysByQId: Record<string, Record<string, unknown>> = {};
  ((keysRes.data ?? []) as Record<string, unknown>[]).forEach((k) => {
    const qid = String(k.question_id ?? "");
    if (qid) keysByQId[qid] = k;
  });

  const questionsByChId: Record<string, WebQuestion[]> = {};
  ((questionsRes.data ?? []) as Record<string, unknown>[]).forEach((q) => {
    const id = String(q.id ?? "");
    const chapterId = String(q.chapter_id ?? "");
    if (!id || !chapterId) return;
    const keyRow = keysByQId[id];
    (questionsByChId[chapterId] ??= []).push({
      id,
      chapterId,
      questionNo: Number(q.question_no ?? 1),
      sectionCode: String(q.section_code ?? "A"),
      category: String(q.category ?? "mcq").toUpperCase(),
      isAutoScored: q.is_auto_scored !== false,
      isGenuinenessCheck: Boolean(q.is_genuineness_check),
      maxMarks: Number(q.max_marks ?? 1),
      promptBn: String(q.prompt_bn ?? ""),
      options: asStringArray(q.options),
      correctAnswer: keyRow && keyRow.correct_answer != null ? String(keyRow.correct_answer) : null,
      explanationBn: keyRow ? String(keyRow.explanation_bn ?? "") : "",
      modelPoints: keyRow ? asStringArray(keyRow.supervisor_model_points) : [],
    });
  });

  const books = mapBooksAndChapters(
    (booksRes.data ?? []) as Record<string, unknown>[],
    (chaptersRes.data ?? []) as Record<string, unknown>[],
    questionsByChId
  );
  const bookTitleById: Record<string, string> = {};
  books.forEach((b) => {
    bookTitleById[b.id] = b.title;
  });

  const membersByCircle: Record<string, string[]> = {};
  ((membersRes.data ?? []) as Record<string, unknown>[]).forEach((m) => {
    const cid = String(m.circle_id ?? "");
    const uid = String(m.user_id ?? "");
    if (cid && uid) (membersByCircle[cid] ??= []).push(uid);
  });

  const leadVotesByCircle: Record<string, Record<string, string>> = {};
  ((leadVotesRes.data ?? []) as Record<string, unknown>[]).forEach((v) => {
    const cid = String(v.circle_id ?? "");
    const voter = String(v.voter_id ?? "");
    const cand = String(v.candidate_id ?? "");
    if (cid && voter && cand) {
      (leadVotesByCircle[cid] ??= {})[voter] = cand;
    }
  });

  const circles: WebCircle[] = ((circlesRes.data ?? []) as Record<string, unknown>[]).map((c) => {
    const id = String(c.id ?? "");
    const bookId = String(c.book_id ?? books[0]?.id ?? "");
    const st = String(c.status ?? "active");
    return {
      id,
      name: String(c.name || "SPARC Study Circle"),
      bookId,
      bookTitle: bookTitleById[bookId] ?? books[0]?.title ?? "SPARC Book",
      minMembersRequired: Number(c.min_members_required ?? 5),
      maxMembers: Number(c.max_members ?? 25),
      status: st === "forming" ? "forming" : st === "completed" ? "completed" : "active",
      memberIds: membersByCircle[id] ?? [],
      createdBy: c.created_by ? String(c.created_by) : null,
      supervisorId: c.supervisor_id ? String(c.supervisor_id) : null,
      circleLeadId: c.circle_lead_id ? String(c.circle_lead_id) : c.created_by ? String(c.created_by) : null,
      circleLeadVotes: leadVotesByCircle[id] ?? {},
      currentGroupChapter: Number(c.current_group_chapter ?? 1),
      isPrivate: Boolean(c.is_private),
      inviteCode: String(c.invite_code ?? ""),
      scheduleLabel: String(c.session_schedule_label || "শুক্রবার রাত ৮:৩০"),
      defaultMeetingUrl: String(c.default_meeting_url || "https://meet.jit.si/SPARC_Circle_Live"),
      circleRules: String(
        c.circle_rules || "নিয়মিত অধ্যায় পড়া ও সহপাঠীদের প্রতি শ্রদ্ধাশীল থেকে আলোচনায় অংশ নেওয়া।"
      ),
    };
  });

  // Second batch: progress, collaborative items, sessions, wallet, orders
  const [
    pubProgRes,
    progRes,
    writingRes,
    subRes,
    hlRes,
    pollsRes,
    pollVotesRes,
    threadsRes,
    commentsRes,
    pokesRes,
    sessionsRes,
    msgsRes,
    walletRes,
    ordersRes,
  ] = await Promise.all([
    sb.from("group_chapter_progress_public").select("*"),
    sb.from("chapter_progress").select("*").eq("user_id", myUid),
    sb.from("writing_submissions").select("*"),
    sb.from("exercise_submissions").select("*"),
    sb.from("reading_highlights").select("*").order("created_at", { ascending: false }).limit(80),
    sb.from("chapter_polls").select("*").order("created_at", { ascending: true }),
    sb.from("chapter_poll_votes").select("*"),
    sb.from("debate_threads").select("*").order("created_at", { ascending: true }),
    sb.from("debate_comments").select("*").order("created_at", { ascending: false }).limit(80),
    sb.from("pokes").select("*").order("created_at", { ascending: false }).limit(50),
    sb.from("online_sessions").select("*").order("scheduled_at", { ascending: true }),
    sb
      .from("member_messages")
      .select("*")
      .or(`sender_id.eq.${myUid},receiver_id.eq.${myUid}`)
      .order("created_at", { ascending: false })
      .limit(80),
    sb.from("wallet_transactions").select("*").eq("user_id", myUid).order("created_at", { ascending: false }).limit(40),
    sb.from("physical_book_orders").select("*").eq("user_id", myUid).order("created_at", { ascending: false }).limit(30),
  ]);

  const publicMemberStages: Record<string, Record<string, ProgressStage>> = {};
  ((pubProgRes.data ?? []) as Record<string, unknown>[]).forEach((r) => {
    const cid = String(r.circle_id ?? "");
    const uid = String(r.user_id ?? "");
    if (cid && uid) {
      (publicMemberStages[cid] ??= {})[uid] = parseStage(r.status);
    }
  });

  const writingByProg: Record<string, { content: string; approved: boolean; url: string }> = {};
  ((writingRes.data ?? []) as Record<string, unknown>[]).forEach((w) => {
    const pid = String(w.progress_id ?? "");
    if (pid) {
      writingByProg[pid] = {
        content: String(w.content ?? ""),
        approved: Boolean(w.supervisor_approved),
        url: String(w.submission_url ?? ""),
      };
    }
  });

  const answersByProg: Record<string, Record<string, string>> = {};
  ((subRes.data ?? []) as Record<string, unknown>[]).forEach((s) => {
    const pid = String(s.progress_id ?? "");
    const qid = String(s.question_id ?? "");
    if (pid && qid) {
      (answersByProg[pid] ??= {})[qid] = extractAnswerString(s.answer_payload);
    }
  });

  const myProgress: WebProgress[] = ((progRes.data ?? []) as Record<string, unknown>[]).map((p) => {
    const id = String(p.id ?? "");
    const wr = writingByProg[id];
    return {
      id,
      circleId: String(p.circle_id ?? ""),
      userId: String(p.user_id ?? myUid),
      chapterId: String(p.chapter_id ?? ""),
      chapterNo: Number(p.chapter_no ?? 1),
      status: parseStage(p.status),
      targetDays: Number(p.target_days ?? 7),
      dailyTargetPages: Number(p.daily_target_pages ?? 4),
      completedSections: asStringArray(p.completed_sections),
      submittedAnswers: answersByProg[id] ?? {},
      autoScore: Number(p.auto_score ?? 0),
      firstAutoScore: p.first_auto_score != null ? Number(p.first_auto_score) : null,
      reattemptUsed: Boolean(p.reattempt_used),
      supervisorScore: p.supervisor_score != null ? Number(p.supervisor_score) : null,
      selfRatings: asNumberArray(p.self_ratings),
      writingSubmitted: Boolean(p.writing_task_submitted),
      writingContent: wr?.content ?? "",
      writingApproved: wr?.approved ?? false,
      submissionUrl: wr?.url ?? "",
    };
  });

  const highlights: WebHighlight[] = ((hlRes.data ?? []) as Record<string, unknown>[]).map((h) => {
    const uid = String(h.user_id ?? "");
    const vis = String(h.visibility ?? "private");
    return {
      id: String(h.id ?? ""),
      userId: uid,
      userName: nameById[uid] ?? "Researcher",
      bookId: String(h.book_id ?? ""),
      chapterId: String(h.chapter_id ?? ""),
      pageNo: Number(h.page_no ?? 1),
      highlightedText: String(h.highlighted_text ?? ""),
      noteText: String(h.note_text ?? ""),
      isUnderline: h.style === "underline",
      visibility: vis === "group" ? "group" : vis === "supervisor" ? "supervisor" : "private",
      createdAt: String(h.created_at ?? ""),
    };
  });

  const votesByPoll: Record<string, Record<string, number>> = {};
  ((pollVotesRes.data ?? []) as Record<string, unknown>[]).forEach((v) => {
    const pid = String(v.poll_id ?? "");
    const uid = String(v.user_id ?? "");
    if (pid && uid) (votesByPoll[pid] ??= {})[uid] = Number(v.option_index ?? 0);
  });

  const polls: WebPoll[] = ((pollsRes.data ?? []) as Record<string, unknown>[]).map((p) => {
    const id = String(p.id ?? "");
    return {
      id,
      circleId: String(p.circle_id ?? ""),
      chapterNo: Number(p.chapter_no ?? 1),
      question: String(p.question ?? ""),
      options: asStringArray(p.options),
      votesByUser: votesByPoll[id] ?? {},
    };
  });

  const debateThreads: WebDebateThread[] = ((threadsRes.data ?? []) as Record<string, unknown>[]).map((t) => ({
    id: String(t.id ?? ""),
    circleId: String(t.circle_id ?? ""),
    chapterNo: Number(t.chapter_no ?? 1),
    title: String(t.title || "অধ্যায়ভিত্তিক একাডেমিক বিতর্ক"),
  }));

  const debateComments: WebDebateComment[] = ((commentsRes.data ?? []) as Record<string, unknown>[]).map((c) => {
    const aid = String(c.author_id ?? "");
    const st = String(c.stance ?? "support");
    return {
      id: String(c.id ?? ""),
      threadId: String(c.thread_id ?? ""),
      authorId: aid,
      authorName: nameById[aid] ?? "Researcher",
      stance: st === "counter" ? "counter" : st === "synthesis" ? "synthesis" : "support",
      body: String(c.body ?? ""),
      createdAt: String(c.created_at ?? ""),
    };
  });

  const pokes: WebPoke[] = ((pokesRes.data ?? []) as Record<string, unknown>[]).map((p) => {
    const sid = String(p.sender_id ?? "");
    const rid = String(p.receiver_id ?? "");
    return {
      id: String(p.id ?? ""),
      circleId: String(p.circle_id ?? ""),
      chapterNo: Number(p.chapter_no ?? 1),
      senderId: sid,
      senderName: nameById[sid] ?? "সহপাঠী",
      receiverId: rid,
      receiverName: nameById[rid] ?? "সহপাঠী",
      presetMessage: String(p.preset_message ?? ""),
      quickReply: p.quick_reply ? String(p.quick_reply) : null,
      createdAt: String(p.created_at ?? ""),
    };
  });

  const sessions: WebSession[] = ((sessionsRes.data ?? []) as Record<string, unknown>[]).map((s) => {
    const pid = s.presenter_user_id ? String(s.presenter_user_id) : null;
    return {
      id: String(s.id ?? ""),
      circleId: String(s.circle_id ?? ""),
      chapterNo: Number(s.chapter_no ?? 1),
      partNo: Number(s.part_no ?? 1),
      title: String(s.title || "সাপ্তাহিক লাইভ পাঠ-আলোচনা"),
      presenterUserId: pid,
      presenterName: pid ? nameById[pid] ?? "উপস্থাপক" : "নির্ধারিত হয়নি",
      scheduledAt: String(s.scheduled_at ?? ""),
      durationMinutes: Number(s.duration_minutes ?? 60),
      videoProvider: String(s.video_provider ?? "jitsi"),
      meetingUrl: String(s.meeting_url ?? ""),
      slideUploadUrl: String(s.slide_upload_url ?? ""),
    };
  });

  const messages: WebMessage[] = ((msgsRes.data ?? []) as Record<string, unknown>[]).map((m) => {
    const sid = String(m.sender_id ?? "");
    const rid = String(m.receiver_id ?? "");
    return {
      id: String(m.id ?? ""),
      senderId: sid,
      senderName: nameById[sid] ?? "গবেষক",
      receiverId: rid,
      receiverName: nameById[rid] ?? "গবেষক",
      body: String(m.body ?? ""),
      createdAt: String(m.created_at ?? ""),
    };
  });

  const walletTxs: WebWalletTx[] = ((walletRes.data ?? []) as Record<string, unknown>[]).map((w) => ({
    id: String(w.id ?? ""),
    txType: String(w.tx_type ?? "topup"),
    amountBdt: Number(w.amount_bdt ?? 0),
    status: String(w.status ?? "pending"),
    ref: String(w.manual_trx_id || w.gateway_ref || "SPARC-TX"),
    notes: String(w.notes ?? ""),
    createdAt: String(w.created_at ?? ""),
  }));

  const bookOrders: WebBookOrder[] = ((ordersRes.data ?? []) as Record<string, unknown>[]).map((o) => {
    const bid = String(o.book_id ?? "");
    return {
      id: String(o.id ?? ""),
      bookId: bid,
      bookTitle: bookTitleById[bid] ?? "SPARC Book",
      orderMode: String(o.order_mode ?? "purchase"),
      address: String(o.delivery_address ?? ""),
      phone: String(o.contact_phone ?? ""),
      amountBdt: Number(o.amount_bdt ?? 0),
      status: String(o.status ?? "pending"),
      createdAt: String(o.created_at ?? ""),
    };
  });

  return {
    customization,
    meProfile,
    profiles,
    books,
    circles,
    publicMemberStages,
    myProgress,
    highlights,
    polls,
    debateThreads,
    debateComments,
    pokes,
    sessions,
    messages,
    walletTxs,
    bookOrders,
  };
}
