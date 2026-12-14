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
  promptEn?: string;
  domain?: string;
  difficulty?: string;
  bookPageRef?: string;
  options: string[];
  correctAnswer: string | null;
  explanationBn: string;
  explanationEn?: string;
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

export type QuizReleaseMode = "instant_per_question" | "instant_on_submit" | "delayed_publish";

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
  quizMode?: QuizReleaseMode;
  answerKeyPublished?: boolean;
  answerPublishAt?: string | null;
  quizTimeLimitMinutes?: number;
  shuffleOptions?: boolean;
  isAnswerReleased?: boolean;
  arcadeEnabled?: boolean;
}

export interface WebBook {
  id: string;
  title: string;
  subtitle: string;
  author: string;
  category: string;
  coverUrl: string;
  pdfUrl: string;
  physicalPriceBdt: number;
  batchFeeBdt: number;
  isFreeBatchEligible: boolean;
  promoBadgeBn: string;
  promoBadgeEn: string;
  promoHeadlineBn: string;
  promoHeadlineEn: string;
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
  awardedMarksByQId?: Record<string, number | null>;
  openQuestionScores?: Record<string, number>;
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

export interface WebGamifiedRun {
  id: string;
  userId: string;
  userName: string;
  circleId: string;
  chapterId: string;
  mode: string;
  correctCount: number;
  totalQuestions: number;
  maxCombo: number;
  heartsLeft: number;
  durationSeconds: number;
  xpAwarded: number;
  createdAt: string;
}

export interface WebQuizDuel {
  id: string;
  circleId: string;
  chapterId: string;
  challengerId: string;
  challengerName: string;
  opponentId: string;
  opponentName: string;
  questionIds: string[];
  challengerScore: number;
  challengerTimeSec: number;
  opponentScore: number | null;
  opponentTimeSec: number | null;
  totalQuestions: number;
  status: "pending" | "completed";
  winnerId: string | null;
  createdAt: string;
}

export interface WebDiscussionPost {
  id: string;
  circleId: string;
  chapterNo: number;
  parentId: string | null;
  authorId: string;
  authorName: string;
  authorRole: string;
  category: "general" | "question" | "takeaway" | "announcement";
  pageRef: number | null;
  body: string;
  upvotedBy: string[];
  isPinned: boolean;
  createdAt: string;
}

export interface WebCohortGateStatus {
  circleId: string | null;
  currentGroupChapter: number;
  maxUnlockedChapterNo: number;
  totalMembers: number;
  completedMembers: number;
  percent: number;
  thresholdPercent: number;
  gateMet: boolean;
  isManagerBypass: boolean;
  completedUserIds: string[];
  pendingUserIds: string[];
}

export interface WebFacilitatorAlarm {
  id: string;
  circleId: string | null;
  senderId: string;
  senderName: string;
  title: string;
  message: string;
  isAlarm: boolean;
  scheduledFor: string | null;
  actionUrl: string;
  createdAt: string;
}

export interface WebLiveSessionFile {
  id: string;
  circleId: string;
  chapterNo: number;
  sessionId: string | null;
  uploaderId: string | null;
  uploaderName: string;
  title: string;
  fileName: string;
  fileUrl: string;
  fileSizeBytes: number;
  createdAt: string;
}

export function buildFallbackBookCoverDataUri(title: string, author = "SPARC Edition", idx = 0): string {
  const palettes = [
    ["#0F3460", "#0A1C3A", "#F5B731"],
    ["#0F5132", "#092E1E", "#6EE7B7"],
    ["#312E81", "#181844", "#FBBF24"],
  ];
  const [top, bot, acc] = palettes[Math.abs(idx) % palettes.length];
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const words = (title || "SPARC Book").trim().split(/\s+/);
  const l1 = esc(words.slice(0, 3).join(" ").slice(0, 22));
  const l2 = esc(words.slice(3, 6).join(" ").slice(0, 22));
  const l3 = esc(words.slice(6, 10).join(" ").slice(0, 22));
  const auth = esc((author || "SPARC Academic").slice(0, 30));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 260 372"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${top}"/><stop offset="100%" stop-color="${bot}"/></linearGradient></defs><rect width="260" height="372" fill="url(#g)"/><rect width="14" height="372" fill="#060c18" opacity="0.45"/><line x1="15" y1="0" x2="15" y2="372" stroke="#ffffff" stroke-opacity="0.35"/><rect x="16" y="0" width="244" height="8" fill="${acc}"/><rect x="28" y="24" width="132" height="18" rx="5" fill="${acc}"/><text x="35" y="37" font-family="sans-serif" font-size="9.5" font-weight="800" fill="#0f172a">STUDY BATCH EDITION</text><text x="28" y="76" font-family="Georgia,serif" font-size="19" font-weight="700" fill="#ffffff">${l1}</text><text x="28" y="102" font-family="Georgia,serif" font-size="19" font-weight="700" fill="#ffffff">${l2}</text><text x="28" y="128" font-family="Georgia,serif" font-size="19" font-weight="700" fill="#ffffff">${l3}</text><line x1="28" y1="146" x2="112" y2="146" stroke="${acc}" stroke-width="2"/><circle cx="136" cy="230" r="46" fill="none" stroke="${acc}" stroke-width="2" opacity="0.85"/><circle cx="136" cy="230" r="30" fill="none" stroke="#ffffff" stroke-width="1.5" opacity="0.65"/><rect x="16" y="312" width="244" height="60" fill="#0b1120"/><line x1="16" y1="312" x2="260" y2="312" stroke="${acc}" stroke-width="2"/><text x="28" y="335" font-family="sans-serif" font-size="11" font-weight="700" fill="#ffffff">${auth}</text><text x="28" y="354" font-family="sans-serif" font-size="9" font-weight="700" fill="${acc}">SPARC STUDY CIRCLE</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export interface WebWorkspaceSnapshot {
  customization: WebCustomization;
  meProfile: WebProfile;
  profiles: WebProfile[];
  books: WebBook[];
  circles: WebCircle[];
  publicMemberStages: Record<string, Record<string, ProgressStage>>; // circleId -> userId -> stage
  publicMemberChapterStages: Record<string, Record<number, Record<string, ProgressStage>>>; // circleId -> chapterNo -> userId -> stage
  peerBuddyByKey: Record<string, string>; // circleId_chapterNo_userId -> buddyUserId
  myProgress: WebProgress[];
  highlights: WebHighlight[];
  polls: WebPoll[];
  debateThreads: WebDebateThread[];
  debateComments: WebDebateComment[];
  circleDiscussions: WebDiscussionPost[];
  pokes: WebPoke[];
  sessions: WebSession[];
  messages: WebMessage[];
  walletTxs: WebWalletTx[];
  bookOrders: WebBookOrder[];
  gamifiedRuns: WebGamifiedRun[];
  quizDuels: WebQuizDuel[];
  facilitatorAlarms?: WebFacilitatorAlarm[];
  liveSessionFiles?: WebLiveSessionFile[];
  unlockedBookIds?: string[];
}

export function computeCircleChapterGate(
  circle: WebCircle | null | undefined,
  book: WebBook | null | undefined,
  publicMemberChapterStages: Record<string, Record<number, Record<string, ProgressStage>>> | undefined,
  myProgress: WebProgress[],
  myRole: string,
  myUid: string | null
): WebCohortGateStatus {
  const roleNorm = myRole.toLowerCase();
  const isManagerBypass =
    roleNorm === "admin" ||
    roleNorm === "supervisor" ||
    roleNorm === "mentor" ||
    Boolean(myUid && circle && circle.supervisorId === myUid);

  const totalChapters = Math.max(1, book?.totalChapters || book?.chapters.length || 1);

  if (!circle) {
    // No circle joined yet: signed-in user unlocks chapter N+1 after submitting chapter N Reading Practice
    const bookChapterIds = new Set(book?.chapters.map((c) => c.id) ?? []);
    let highestCompleted = 0;
    myProgress
      .filter((p) => !book || bookChapterIds.has(p.chapterId))
      .forEach((p) => {
        if (p.status === "Exercises Submitted" || p.status === "Learning Verified") {
          highestCompleted = Math.max(highestCompleted, p.chapterNo);
        }
      });
    const maxUnlocked = myUid
      ? isManagerBypass
        ? totalChapters
        : Math.min(totalChapters, Math.max(1, highestCompleted + 1))
      : 1;
    return {
      circleId: null,
      currentGroupChapter: Math.min(totalChapters, Math.max(1, highestCompleted + 1)),
      maxUnlockedChapterNo: maxUnlocked,
      totalMembers: myUid ? 1 : 0,
      completedMembers: highestCompleted > 0 ? 1 : 0,
      percent: highestCompleted > 0 ? 100 : 0,
      thresholdPercent: 80,
      gateMet: true,
      isManagerBypass,
      completedUserIds: [],
      pendingUserIds: [],
    };
  }

  const currentGroupChapter = Math.max(1, Math.min(totalChapters, circle.currentGroupChapter || 1));
  const memberIds =
    circle.memberIds.length > 0 ? Array.from(new Set(circle.memberIds)) : myUid ? [myUid] : [];
  const chapterStageMap: Record<string, ProgressStage> = {
    ...(publicMemberChapterStages?.[circle.id]?.[currentGroupChapter] ?? {}),
  };

  if (myUid) {
    const mine = myProgress.find(
      (p) => p.circleId === circle.id && p.chapterNo === currentGroupChapter
    );
    if (mine) {
      chapterStageMap[myUid] = mine.status;
    }
  }

  const completedUserIds: string[] = [];
  const pendingUserIds: string[] = [];
  memberIds.forEach((uid) => {
    const st = chapterStageMap[uid] ?? "Not Started";
    if (st === "Exercises Submitted" || st === "Learning Verified") {
      completedUserIds.push(uid);
    } else {
      pendingUserIds.push(uid);
    }
  });

  const totalMembers = memberIds.length;
  const completedMembers = completedUserIds.length;
  const percent = totalMembers > 0 ? Math.round((completedMembers / totalMembers) * 100) : 0;
  const gateMet = totalMembers > 0 && completedMembers * 100 >= totalMembers * 80;

  const unlockedByCohort = Math.min(
    totalChapters,
    gateMet ? currentGroupChapter + 1 : currentGroupChapter
  );

  return {
    circleId: circle.id,
    currentGroupChapter,
    maxUnlockedChapterNo: isManagerBypass ? totalChapters : unlockedByCohort,
    totalMembers,
    completedMembers,
    percent,
    thresholdPercent: 80,
    gateMet,
    isManagerBypass,
    completedUserIds,
    pendingUserIds,
  };
}

export const DEFAULT_CUSTOMIZATION: WebCustomization = {
  appTitle: "SPARC Study Circle",
  taglineBn: "বই পড়তে পড়তে লেখা শেখা — দলগত একাডেমিক পাঠ ও গবেষণা প্ল্যাটফর্ম",
  taglineEn: "Learn Scholarly Writing While Reading Together",
  announcementBn: "নতুন ব্যাচে স্বাগতম! অধ্যায় ১ সবার জন্য ফ্রি — স্টাডি সার্কেলে যুক্ত হয়ে সহপাঠীদের সাথে পাঠ শুরু করুন।",
  announcementEn: "Welcome to SPARC Study Circle! Your 1st book batch is free.",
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
  coverUrl: buildFallbackBookCoverDataUri("Research Methods Guide", "SPARC Academic Collective", 1),
  pdfUrl: "",
  physicalPriceBdt: 320,
  batchFeeBdt: 250,
  isFreeBatchEligible: true,
  promoBadgeBn: "নতুন ব্যাচে ভর্তি চলছে",
  promoBadgeEn: "New Batch Enrolling",
  promoHeadlineBn: "সহপাঠী ও মেন্টরের সাথে নতুন বইয়ের স্টাডি ব্যাচে যুক্ত হোন।",
  promoHeadlineEn: "Join this guided peer study batch with live mentor feedback.",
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

    const rawQuizMode = String(ch.quiz_mode ?? "instant_on_submit").toLowerCase();
    const quizMode: QuizReleaseMode =
      rawQuizMode === "delayed_publish"
        ? "delayed_publish"
        : rawQuizMode === "instant_per_question"
        ? "instant_per_question"
        : "instant_on_submit";
    const answerKeyPublished = Boolean(ch.answer_key_published);
    const answerPublishAt = ch.answer_publish_at ? String(ch.answer_publish_at) : null;
    const isAnswerReleased =
      quizMode !== "delayed_publish" ||
      answerKeyPublished ||
      (Boolean(answerPublishAt) && new Date(answerPublishAt!).getTime() <= Date.now());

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
      quizMode,
      answerKeyPublished,
      answerPublishAt,
      quizTimeLimitMinutes: Math.max(0, Number(ch.quiz_time_limit_minutes ?? 0) || 0),
      shuffleOptions: Boolean(ch.shuffle_options),
      isAnswerReleased,
      arcadeEnabled: ch.arcade_enabled !== false,
    });
  }

  Object.values(chaptersByBook).forEach((arr) => arr.sort((a, b) => a.chapterNo - b.chapterNo));

  return booksRaw.map((b, idx) => {
    const id = String(b.id ?? "");
    const chs = chaptersByBook[id] ?? [];
    const title = String(b.title || "SPARC Book");
    const author = String(b.author ?? "SPARC Author");
    const rawCover = String(b.cover_url ?? "").trim();
    const validCover =
      rawCover && !rawCover.includes("storage.sparc.org.bd")
        ? rawCover
        : buildFallbackBookCoverDataUri(title, author, idx);
    return {
      id,
      title,
      subtitle: String(b.subtitle ?? ""),
      author,
      category: String(b.category ?? "একাডেমিক পাঠ"),
      coverUrl: validCover,
      pdfUrl: String(b.pdf_url ?? ""),
      physicalPriceBdt: Number(b.physical_price_bdt ?? 0),
      batchFeeBdt: Number(b.batch_fee_bdt ?? 250),
      isFreeBatchEligible: b.is_free_batch_eligible !== false,
      promoBadgeBn: String(b.promo_badge_bn || "নতুন ব্যাচে ভর্তি চলছে"),
      promoBadgeEn: String(b.promo_badge_en || "New Batch Enrolling"),
      promoHeadlineBn: String(
        b.promo_headline_bn ||
          "নতুন বইয়ের স্টাডি সার্কেল ব্যাচে যুক্ত হয়ে সহপাঠী ও মেন্টরের সাথে গবেষণা এগিয়ে নিন।"
      ),
      promoHeadlineEn: String(
        b.promo_headline_en ||
          "Join this guided book study batch to advance your research with peers and mentors."
      ),
      totalChapters: Math.max(Number(b.total_chapters ?? chs.length), chs.length, 1),
      isFirstChapterFree: b.is_first_chapter_free !== false,
      minMembersRequired: Number(b.min_members_default ?? 5),
      sourceAttribution: String(b.source_attribution ?? ""),
      chapters: chs,
    };
  });
}

const WEB_CACHE_PREFIX = "sparc.web.cache.v2.";

export function readCachedWebWorkspace(myUid: string): WebWorkspaceSnapshot | null {
  if (typeof window === "undefined" || !myUid) return null;
  try {
    const raw = window.localStorage.getItem(`${WEB_CACHE_PREFIX}${myUid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WebWorkspaceSnapshot;
    return {
      ...parsed,
      books: Array.isArray(parsed.books)
        ? parsed.books.map((bk, idx) => ({
            ...bk,
            coverUrl: bk.coverUrl || buildFallbackBookCoverDataUri(bk.title, bk.author, idx),
            batchFeeBdt: typeof bk.batchFeeBdt === "number" ? bk.batchFeeBdt : 250,
            isFreeBatchEligible: bk.isFreeBatchEligible !== false,
            promoBadgeBn: bk.promoBadgeBn || "নতুন ব্যাচে ভর্তি চলছে",
            promoBadgeEn: bk.promoBadgeEn || "New Batch Enrolling",
            promoHeadlineBn: bk.promoHeadlineBn || "",
            promoHeadlineEn: bk.promoHeadlineEn || "",
          }))
        : [],
      publicMemberChapterStages:
        parsed.publicMemberChapterStages && typeof parsed.publicMemberChapterStages === "object"
          ? parsed.publicMemberChapterStages
          : {},
      peerBuddyByKey:
        parsed.peerBuddyByKey && typeof parsed.peerBuddyByKey === "object"
          ? parsed.peerBuddyByKey
          : {},
      circleDiscussions: Array.isArray(parsed.circleDiscussions) ? parsed.circleDiscussions : [],
      gamifiedRuns: Array.isArray(parsed.gamifiedRuns) ? parsed.gamifiedRuns : [],
      quizDuels: Array.isArray(parsed.quizDuels) ? parsed.quizDuels : [],
      facilitatorAlarms: Array.isArray(parsed.facilitatorAlarms) ? parsed.facilitatorAlarms : [],
      liveSessionFiles: Array.isArray(parsed.liveSessionFiles) ? parsed.liveSessionFiles : [],
      unlockedBookIds: Array.isArray(parsed.unlockedBookIds) ? parsed.unlockedBookIds : [],
    };
  } catch {
    return null;
  }
}

function writeCachedWebWorkspace(myUid: string, snap: WebWorkspaceSnapshot): void {
  if (typeof window === "undefined" || !myUid) return;
  try {
    window.localStorage.setItem(`${WEB_CACHE_PREFIX}${myUid}`, JSON.stringify(snap));
  } catch {
    // Ignore storage quota errors
  }
}

/** Loads published books + free Chapter 1 for unauthenticated Guest Preview mode in 1 RPC call. */
export async function loadGuestCatalog(): Promise<{ customization: WebCustomization; books: WebBook[] }> {
  const sb = getServer();
  if (!sb) {
    return { customization: DEFAULT_CUSTOMIZATION, books: [FALLBACK_GUEST_BOOK] };
  }
  try {
    const rpcRes = await sb.rpc("get_guest_catalog_bootstrap_rpc");
    if (!rpcRes.error && rpcRes.data && typeof rpcRes.data === "object") {
      const d = rpcRes.data as Record<string, unknown>;
      const customization = mapCustomization((d.app_customization ?? null) as Record<string, unknown> | null);
      const guestQuestionsByCh: Record<string, WebQuestion[]> = {};
      if (Array.isArray(d.chapter_questions)) {
        (d.chapter_questions as Record<string, unknown>[]).forEach((q) => {
          const id = String(q.id ?? "");
          const chapterId = String(q.chapter_id ?? "");
          if (!id || !chapterId) return;
          const rawCat = String(q.category ?? "mcq").toLowerCase();
          const rawOpts = asStringArray(q.options);
          (guestQuestionsByCh[chapterId] ??= []).push({
            id,
            chapterId,
            questionNo: Number(q.question_no ?? 1),
            sectionCode: String(q.section_code ?? "A"),
            category: rawCat,
            isAutoScored: q.is_auto_scored !== false,
            isGenuinenessCheck: Boolean(q.is_genuineness_check),
            maxMarks: Number(q.max_marks ?? 1),
            promptBn: String(q.prompt_bn ?? ""),
            promptEn: String(q.prompt_en ?? ""),
            domain: String(q.domain ?? "Theoretical"),
            difficulty: String(q.difficulty ?? "Moderate"),
            bookPageRef: String(q.book_page_ref ?? ""),
            options: rawCat === "true_false" && rawOpts.length === 0 ? ["True", "False"] : rawOpts,
            correctAnswer: null,
            explanationBn: "",
            modelPoints: [],
          });
        });
      }
      const mapped = mapBooksAndChapters(
        (Array.isArray(d.books) ? d.books : []) as Record<string, unknown>[],
        (Array.isArray(d.chapters) ? d.chapters : []) as Record<string, unknown>[],
        guestQuestionsByCh
      );
      return {
        customization,
        books: mapped.length > 0 ? mapped : [FALLBACK_GUEST_BOOK],
      };
    }

    // Fallback if Migration 021 is not yet applied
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

interface RawBootstrapTables {
  app_customization: Record<string, unknown> | null;
  profiles: Record<string, unknown>[];
  books: Record<string, unknown>[];
  chapters: Record<string, unknown>[];
  chapter_questions: Record<string, unknown>[];
  chapter_answer_keys: Record<string, unknown>[];
  study_circles: Record<string, unknown>[];
  study_circle_members: Record<string, unknown>[];
  circle_lead_votes: Record<string, unknown>[];
  group_chapter_progress_public: Record<string, unknown>[];
  chapter_progress: Record<string, unknown>[];
  writing_submissions: Record<string, unknown>[];
  exercise_submissions: Record<string, unknown>[];
  reading_highlights: Record<string, unknown>[];
  chapter_polls: Record<string, unknown>[];
  chapter_poll_votes: Record<string, unknown>[];
  debate_threads: Record<string, unknown>[];
  debate_comments: Record<string, unknown>[];
  circle_discussions?: Record<string, unknown>[];
  pokes: Record<string, unknown>[];
  online_sessions: Record<string, unknown>[];
  member_messages: Record<string, unknown>[];
  wallet_transactions: Record<string, unknown>[];
  physical_book_orders: Record<string, unknown>[];
  gamified_practice_runs?: Record<string, unknown>[];
  quiz_duels?: Record<string, unknown>[];
  facilitator_alarms?: Record<string, unknown>[];
  live_session_files?: Record<string, unknown>[];
  user_book_batch_unlocks?: Record<string, unknown>[];
}

function buildSnapshotFromRawTables(raw: RawBootstrapTables, myUid: string): WebWorkspaceSnapshot {
  const customization = mapCustomization(raw.app_customization);

  const profiles: WebProfile[] = raw.profiles.map((p) => ({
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
  const roleById: Record<string, string> = {};
  profiles.forEach((p) => {
    nameById[p.id] = p.name;
    roleById[p.id] = p.role || p.baseRole || "member";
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
  raw.chapter_answer_keys.forEach((k) => {
    const qid = String(k.question_id ?? "");
    if (qid) keysByQId[qid] = k;
  });

  const questionsByChId: Record<string, WebQuestion[]> = {};
  raw.chapter_questions.forEach((q) => {
    const id = String(q.id ?? "");
    const chapterId = String(q.chapter_id ?? "");
    if (!id || !chapterId) return;
    const keyRow = keysByQId[id];
    const rawCat = String(q.category ?? "mcq").toLowerCase();
    const rawOpts = asStringArray(q.options);
    const effectiveOpts =
      rawCat === "true_false" && rawOpts.length === 0 ? ["True", "False"] : rawOpts;
    (questionsByChId[chapterId] ??= []).push({
      id,
      chapterId,
      questionNo: Number(q.question_no ?? 1),
      sectionCode: String(q.section_code ?? "A"),
      category: rawCat,
      isAutoScored: q.is_auto_scored !== false,
      isGenuinenessCheck: Boolean(q.is_genuineness_check),
      maxMarks: Number(q.max_marks ?? 1),
      promptBn: String(q.prompt_bn ?? ""),
      promptEn: String(q.prompt_en ?? ""),
      domain: String(q.domain ?? "Theoretical"),
      difficulty: String(q.difficulty ?? "Moderate"),
      bookPageRef: String(q.book_page_ref ?? ""),
      options: effectiveOpts,
      correctAnswer: keyRow && keyRow.correct_answer != null ? String(keyRow.correct_answer) : null,
      explanationBn: keyRow ? String(keyRow.explanation_bn ?? "") : "",
      explanationEn: keyRow ? String(keyRow.explanation_en ?? "") : "",
      modelPoints: keyRow ? asStringArray(keyRow.supervisor_model_points) : [],
    });
  });

  const books = mapBooksAndChapters(raw.books, raw.chapters, questionsByChId);
  const bookTitleById: Record<string, string> = {};
  books.forEach((b) => {
    bookTitleById[b.id] = b.title;
  });

  const membersByCircle: Record<string, string[]> = {};
  raw.study_circle_members.forEach((m) => {
    const cid = String(m.circle_id ?? "");
    const uid = String(m.user_id ?? "");
    if (cid && uid) (membersByCircle[cid] ??= []).push(uid);
  });

  const leadVotesByCircle: Record<string, Record<string, string>> = {};
  raw.circle_lead_votes.forEach((v) => {
    const cid = String(v.circle_id ?? "");
    const voter = String(v.voter_id ?? "");
    const cand = String(v.candidate_id ?? "");
    if (cid && voter && cand) {
      (leadVotesByCircle[cid] ??= {})[voter] = cand;
    }
  });

  const circles: WebCircle[] = raw.study_circles.map((c) => {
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

  const currentGroupChapterByCircle: Record<string, number> = {};
  circles.forEach((c) => {
    currentGroupChapterByCircle[c.id] = c.currentGroupChapter || 1;
  });

  const publicMemberStages: Record<string, Record<string, ProgressStage>> = {};
  const publicMemberChapterStages: Record<string, Record<number, Record<string, ProgressStage>>> = {};
  raw.group_chapter_progress_public.forEach((r) => {
    const cid = String(r.circle_id ?? "");
    const uid = String(r.user_id ?? "");
    const chNo = Math.max(1, Number(r.chapter_no ?? 1));
    const st = parseStage(r.status);
    if (cid && uid) {
      ((publicMemberChapterStages[cid] ??= {})[chNo] ??= {})[uid] = st;
      const targetCh = currentGroupChapterByCircle[cid] ?? 1;
      if (chNo === targetCh || !(publicMemberStages[cid]?.[uid])) {
        (publicMemberStages[cid] ??= {})[uid] = st;
      }
    }
  });

  const peerBuddyByKey: Record<string, string> = {};
  raw.chapter_progress.forEach((cp) => {
    const cid = String(cp.circle_id ?? "");
    const uid = String(cp.user_id ?? "");
    const chNo = Math.max(1, Number(cp.chapter_no ?? 1));
    const bid = cp.peer_buddy_id ? String(cp.peer_buddy_id) : "";
    if (cid && uid && bid) {
      peerBuddyByKey[`${cid}_${chNo}_${uid}`] = bid;
    }
  });

  const writingByProg: Record<string, { content: string; approved: boolean; url: string }> = {};
  raw.writing_submissions.forEach((w) => {
    const pid = String(w.progress_id ?? "");
    if (pid) {
      writingByProg[pid] = {
        content: String(w.content ?? ""),
        approved: Boolean(w.supervisor_approved),
        url: String(w.submission_url ?? ""),
      };
    }
  });

  const latestSubByProgQ: Record<string, { attempt: number; answer: string; awarded: number | null }> = {};
  raw.exercise_submissions.forEach((s) => {
    const pid = String(s.progress_id ?? "");
    const qid = String(s.question_id ?? "");
    if (!pid || !qid) return;
    const att = Number(s.attempt_no ?? 1);
    const key = `${pid}:${qid}`;
    if (!latestSubByProgQ[key] || latestSubByProgQ[key].attempt <= att) {
      latestSubByProgQ[key] = {
        attempt: att,
        answer: extractAnswerString(s.answer_payload),
        awarded: s.awarded_marks != null ? Number(s.awarded_marks) : null,
      };
    }
  });

  const answersByProg: Record<string, Record<string, string>> = {};
  const awardedByProg: Record<string, Record<string, number | null>> = {};
  Object.entries(latestSubByProgQ).forEach(([key, val]) => {
    const sep = key.indexOf(":");
    const pid = key.slice(0, sep);
    const qid = key.slice(sep + 1);
    (answersByProg[pid] ??= {})[qid] = val.answer;
    (awardedByProg[pid] ??= {})[qid] = val.awarded;
  });

  const myProgress: WebProgress[] = raw.chapter_progress
    .filter((p) => String(p.user_id ?? "") === myUid)
    .map((p) => {
      const id = String(p.id ?? "");
      const wr = writingByProg[id];
      const openScores: Record<string, number> = {};
      if (p.open_question_scores && typeof p.open_question_scores === "object") {
        Object.entries(p.open_question_scores as Record<string, unknown>).forEach(([k, v]) => {
          const n = Number(v);
          if (!Number.isNaN(n)) openScores[k] = n;
        });
      }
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
        awardedMarksByQId: awardedByProg[id] ?? {},
        openQuestionScores: openScores,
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

  const highlights: WebHighlight[] = raw.reading_highlights.map((h) => {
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
  raw.chapter_poll_votes.forEach((v) => {
    const pid = String(v.poll_id ?? "");
    const uid = String(v.user_id ?? "");
    if (pid && uid) (votesByPoll[pid] ??= {})[uid] = Number(v.option_index ?? 0);
  });

  const polls: WebPoll[] = raw.chapter_polls.map((p) => {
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

  const debateThreads: WebDebateThread[] = raw.debate_threads.map((t) => ({
    id: String(t.id ?? ""),
    circleId: String(t.circle_id ?? ""),
    chapterNo: Number(t.chapter_no ?? 1),
    title: String(t.title || "অধ্যায়ভিত্তিক একাডেমিক বিতর্ক"),
  }));

  const debateComments: WebDebateComment[] = raw.debate_comments.map((c) => {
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

  const pokes: WebPoke[] = raw.pokes.map((p) => {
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

  const sessions: WebSession[] = raw.online_sessions.map((s) => {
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
      meetingUrl: String(s.meeting_url ?? s.external_meeting_url ?? ""),
      slideUploadUrl: String(s.slide_upload_url ?? ""),
    };
  });

  const messages: WebMessage[] = raw.member_messages.map((m) => {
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

  const walletTxs: WebWalletTx[] = raw.wallet_transactions.map((w) => ({
    id: String(w.id ?? ""),
    txType: String(w.tx_type ?? "topup"),
    amountBdt: Number(w.amount_bdt ?? 0),
    status: String(w.status ?? "pending"),
    ref: String(w.manual_trx_id || w.gateway_ref || "SPARC-TX"),
    notes: String(w.notes ?? ""),
    createdAt: String(w.created_at ?? ""),
  }));

  const bookOrders: WebBookOrder[] = raw.physical_book_orders.map((o) => {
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

  const gamifiedRuns: WebGamifiedRun[] = (raw.gamified_practice_runs ?? []).map((r) => {
    const uid = String(r.user_id ?? "");
    return {
      id: String(r.id ?? ""),
      userId: uid,
      userName: nameById[uid] ?? "গবেষক",
      circleId: String(r.circle_id ?? ""),
      chapterId: String(r.chapter_id ?? ""),
      mode: String(r.mode ?? "blitz"),
      correctCount: Number(r.correct_count ?? 0),
      totalQuestions: Number(r.total_questions ?? 0),
      maxCombo: Number(r.max_combo ?? 1),
      heartsLeft: Number(r.hearts_left ?? 3),
      durationSeconds: Number(r.duration_seconds ?? 0),
      xpAwarded: Number(r.xp_awarded ?? 0),
      createdAt: String(r.created_at ?? ""),
    };
  });

  const quizDuels: WebQuizDuel[] = (raw.quiz_duels ?? []).map((d) => {
    const cid = String(d.challenger_id ?? "");
    const oid = String(d.opponent_id ?? "");
    return {
      id: String(d.id ?? ""),
      circleId: String(d.circle_id ?? ""),
      chapterId: String(d.chapter_id ?? ""),
      challengerId: cid,
      challengerName: nameById[cid] ?? "সহপাঠী",
      opponentId: oid,
      opponentName: nameById[oid] ?? "সহপাঠী",
      questionIds: asStringArray(d.question_ids),
      challengerScore: Number(d.challenger_score ?? 0),
      challengerTimeSec: Number(d.challenger_time_sec ?? 0),
      opponentScore: d.opponent_score != null ? Number(d.opponent_score) : null,
      opponentTimeSec: d.opponent_time_sec != null ? Number(d.opponent_time_sec) : null,
      totalQuestions: Number(d.total_questions ?? 5),
      status: d.status === "completed" ? "completed" : "pending",
      winnerId: d.winner_id ? String(d.winner_id) : null,
      createdAt: String(d.created_at ?? ""),
    };
  });

  const circleDiscussions: WebDiscussionPost[] = (raw.circle_discussions ?? []).map((p) => {
    const uid = String(p.author_id ?? "");
    const rawCat = String(p.category ?? "general");
    const category: WebDiscussionPost["category"] =
      rawCat === "question" || rawCat === "takeaway" || rawCat === "announcement"
        ? rawCat
        : "general";
    return {
      id: String(p.id ?? ""),
      circleId: String(p.circle_id ?? ""),
      chapterNo: Math.max(1, Number(p.chapter_no ?? 1)),
      parentId: p.parent_id ? String(p.parent_id) : null,
      authorId: uid,
      authorName: nameById[uid] ?? "গবেষক",
      authorRole: roleById[uid] ?? "member",
      category,
      pageRef: p.page_ref != null ? Number(p.page_ref) : null,
      body: String(p.body ?? ""),
      upvotedBy: asStringArray(p.upvoted_by),
      isPinned: Boolean(p.is_pinned),
      createdAt: String(p.created_at ?? ""),
    };
  });

  const facilitatorAlarms: WebFacilitatorAlarm[] = (raw.facilitator_alarms ?? []).map((fa) => ({
    id: String(fa.id ?? ""),
    circleId: fa.circle_id ? String(fa.circle_id) : null,
    senderId: String(fa.sender_id ?? ""),
    senderName: String(fa.sender_name || nameById[String(fa.sender_id ?? "")] || "Facilitator"),
    title: String(fa.title || "Batch Alert"),
    message: String(fa.message ?? ""),
    isAlarm: Boolean(fa.is_alarm),
    scheduledFor: fa.scheduled_for ? String(fa.scheduled_for) : null,
    actionUrl: String(fa.action_url ?? ""),
    createdAt: String(fa.created_at ?? ""),
  }));

  const liveSessionFiles: WebLiveSessionFile[] = (raw.live_session_files ?? []).map((f) => ({
    id: String(f.id ?? ""),
    circleId: String(f.circle_id ?? ""),
    chapterNo: Math.max(1, Number(f.chapter_no ?? 1)),
    sessionId: f.session_id ? String(f.session_id) : null,
    uploaderId: f.uploader_id ? String(f.uploader_id) : null,
    uploaderName: String(f.uploader_name || (f.uploader_id ? nameById[String(f.uploader_id)] : "") || "Presenter"),
    title: String(f.title || f.file_name || "Session_Slide.pdf"),
    fileName: String(f.file_name || "Session_Slide.pdf"),
    fileUrl: String(f.file_url ?? ""),
    fileSizeBytes: Number(f.file_size_bytes ?? 0),
    createdAt: String(f.created_at ?? ""),
  }));

  const unlockedBookIds: string[] = Array.from(
    new Set(
      (raw.user_book_batch_unlocks ?? [])
        .map((u) => String(u.book_id ?? ""))
        .filter((bid) => bid.length > 0)
    )
  );

  return {
    customization,
    meProfile,
    profiles,
    books,
    circles,
    publicMemberStages,
    publicMemberChapterStages,
    peerBuddyByKey,
    myProgress,
    highlights,
    polls,
    debateThreads,
    debateComments,
    circleDiscussions,
    pokes,
    sessions,
    messages,
    walletTxs,
    bookOrders,
    gamifiedRuns,
    quizDuels,
    facilitatorAlarms,
    liveSessionFiles,
    unlockedBookIds,
  };
}

/**
 * Full authenticated Student Web App live loader:
 * Uses 1-Call `get_full_workspace_bootstrap_rpc` (~300ms instead of 23 calls!)
 * + caches snapshot in localStorage for 0ms instant open.
 */
export async function loadFullWebWorkspace(myUid: string): Promise<WebWorkspaceSnapshot> {
  const sb = server();

  // Fast Path: 1-Call Bootstrap RPC (< 350ms total roundtrip!)
  const boot = await sb.rpc("get_full_workspace_bootstrap_rpc");
  if (!boot.error && boot.data && typeof boot.data === "object") {
    const d = boot.data as Record<string, unknown>;
    const asRows = (k: string): Record<string, unknown>[] =>
      Array.isArray(d[k]) ? (d[k] as Record<string, unknown>[]) : [];

    const snap = buildSnapshotFromRawTables(
      {
        app_customization: (d.app_customization ?? null) as Record<string, unknown> | null,
        profiles: asRows("profiles"),
        books: asRows("books"),
        chapters: asRows("chapters"),
        chapter_questions: asRows("chapter_questions"),
        chapter_answer_keys: asRows("chapter_answer_keys"),
        study_circles: asRows("study_circles"),
        study_circle_members: asRows("study_circle_members"),
        circle_lead_votes: asRows("circle_lead_votes"),
        group_chapter_progress_public: asRows("group_chapter_progress_public"),
        chapter_progress: asRows("chapter_progress"),
        writing_submissions: asRows("writing_submissions"),
        exercise_submissions: asRows("exercise_submissions"),
        reading_highlights: asRows("reading_highlights"),
        chapter_polls: asRows("chapter_polls"),
        chapter_poll_votes: asRows("chapter_poll_votes"),
        debate_threads: asRows("debate_threads"),
        debate_comments: asRows("debate_comments"),
        circle_discussions: asRows("circle_discussions"),
        pokes: asRows("pokes"),
        online_sessions: asRows("online_sessions"),
        member_messages: asRows("member_messages"),
        wallet_transactions: asRows("wallet_transactions"),
        physical_book_orders: asRows("physical_book_orders"),
        gamified_practice_runs: asRows("gamified_practice_runs"),
        quiz_duels: asRows("quiz_duels"),
        facilitator_alarms: asRows("facilitator_alarms"),
        live_session_files: asRows("live_session_files"),
        user_book_batch_unlocks: asRows("user_book_batch_unlocks"),
      },
      myUid
    );
    writeCachedWebWorkspace(myUid, snap);
    return snap;
  }

  // Fallback Path: Parallel batch queries if RPC is not yet available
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
    sb.from("app_customization").select("*").eq("id", "global").maybeSingle(),
    sb.from("profiles").select("*").order("gamification_points", { ascending: false }),
    sb.from("books").select("*").eq("is_published", true).order("created_at", { ascending: true }),
    sb.from("chapters").select("*").order("chapter_no", { ascending: true }),
    sb.from("chapter_questions").select("*").order("question_no", { ascending: true }).limit(5000),
    sb.from("chapter_answer_keys").select("*").limit(5000),
    sb.from("study_circles").select("*").order("created_at", { ascending: true }),
    sb.from("study_circle_members").select("*").eq("invite_status", "joined"),
    sb.from("circle_lead_votes").select("*"),
    sb.from("group_chapter_progress_public").select("*"),
    sb.from("chapter_progress").select("*").eq("user_id", myUid),
    sb.from("writing_submissions").select("*"),
    sb.from("exercise_submissions").select("*").limit(5000),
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

  const fallbackSnap = buildSnapshotFromRawTables(
    {
      app_customization: (cfgRes.data ?? null) as Record<string, unknown> | null,
      profiles: (profilesRes.data ?? []) as Record<string, unknown>[],
      books: (booksRes.data ?? []) as Record<string, unknown>[],
      chapters: (chaptersRes.data ?? []) as Record<string, unknown>[],
      chapter_questions: (questionsRes.data ?? []) as Record<string, unknown>[],
      chapter_answer_keys: (keysRes.data ?? []) as Record<string, unknown>[],
      study_circles: (circlesRes.data ?? []) as Record<string, unknown>[],
      study_circle_members: (membersRes.data ?? []) as Record<string, unknown>[],
      circle_lead_votes: (leadVotesRes.data ?? []) as Record<string, unknown>[],
      group_chapter_progress_public: (pubProgRes.data ?? []) as Record<string, unknown>[],
      chapter_progress: (progRes.data ?? []) as Record<string, unknown>[],
      writing_submissions: (writingRes.data ?? []) as Record<string, unknown>[],
      exercise_submissions: (subRes.data ?? []) as Record<string, unknown>[],
      reading_highlights: (hlRes.data ?? []) as Record<string, unknown>[],
      chapter_polls: (pollsRes.data ?? []) as Record<string, unknown>[],
      chapter_poll_votes: (pollVotesRes.data ?? []) as Record<string, unknown>[],
      debate_threads: (threadsRes.data ?? []) as Record<string, unknown>[],
      debate_comments: (commentsRes.data ?? []) as Record<string, unknown>[],
      pokes: (pokesRes.data ?? []) as Record<string, unknown>[],
      online_sessions: (sessionsRes.data ?? []) as Record<string, unknown>[],
      member_messages: (msgsRes.data ?? []) as Record<string, unknown>[],
      wallet_transactions: (walletRes.data ?? []) as Record<string, unknown>[],
      physical_book_orders: (ordersRes.data ?? []) as Record<string, unknown>[],
    },
    myUid
  );
  writeCachedWebWorkspace(myUid, fallbackSnap);
  return fallbackSnap;
}

export async function saveSingleQuestionAnswer(params: {
  circleId: string | null;
  chapterId: string;
  questionId: string;
  answer: string;
}): Promise<void> {
  const { error } = await server().rpc("save_single_question_answer_rpc", {
    p_circle_id: params.circleId || null,
    p_chapter_id: params.chapterId,
    p_question_id: params.questionId,
    p_answer: params.answer,
  });
  if (error) throw error;
}

export async function sendFacilitatorPushAlarm(params: {
  circleId: string | null;
  title: string;
  message: string;
  isAlarm: boolean;
  scheduledFor?: string | null;
  actionUrl?: string;
}): Promise<void> {
  const { error } = await server().rpc("send_facilitator_push_alarm_rpc", {
    p_circle_id: params.circleId || null,
    p_title: params.title,
    p_message: params.message,
    p_is_alarm: params.isAlarm,
    p_scheduled_for: params.scheduledFor || null,
    p_action_url: params.actionUrl || "",
  });
  if (error) throw error;
}

export async function addLiveSessionPdf(params: {
  circleId: string;
  chapterNo: number;
  title: string;
  fileName: string;
  fileUrl: string;
  fileSizeBytes?: number;
}): Promise<void> {
  const { error } = await server().rpc("add_live_session_pdf_rpc", {
    p_circle_id: params.circleId,
    p_chapter_no: params.chapterNo,
    p_title: params.title,
    p_file_name: params.fileName,
    p_file_url: params.fileUrl,
    p_file_size_bytes: params.fileSizeBytes ?? 0,
  });
  if (error) throw error;
}

export async function deleteLiveSessionPdf(fileId: string): Promise<void> {
  const { error } = await server().rpc("delete_live_session_pdf_rpc", {
    p_file_id: fileId,
  });
  if (error) throw error;
}

export interface JoinOrUnlockBatchResult {
  joined: boolean;
  requires_unlock?: boolean;
  insufficient_balance?: boolean;
  invalid_invite_code?: boolean;
  fee_bdt?: number;
  wallet_balance_bdt?: number;
  unlock_source?: string;
  message_bn?: string;
  message_en?: string;
}

export async function joinOrUnlockBookBatch(params: {
  circleId: string;
  inviteCode?: string | null;
  payFromWallet?: boolean;
}): Promise<JoinOrUnlockBatchResult> {
  const { data, error } = await server().rpc("join_or_unlock_book_batch_rpc", {
    p_circle_id: params.circleId,
    p_invite_code: params.inviteCode || null,
    p_pay_from_wallet: Boolean(params.payFromWallet),
  });
  if (error) throw error;
  return (data ?? { joined: false }) as JoinOrUnlockBatchResult;
}


