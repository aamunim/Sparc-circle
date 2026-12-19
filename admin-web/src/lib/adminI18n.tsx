"use client";

import React, { createContext, useContext, useEffect, useRef } from "react";
import type { AppLang } from "@/lib/webappData";

export const AdminLangContext = createContext<AppLang>("en");

export function useAdminLang(): AppLang {
  return useContext(AdminLangContext);
}

export function tx(lang: AppLang | undefined, bn: string, en: string): string {
  return lang === "bn" ? bn : en;
}

const BN_DIGITS: Record<string, string> = {
  "০": "0",
  "১": "1",
  "২": "2",
  "৩": "3",
  "৪": "4",
  "৫": "5",
  "৬": "6",
  "৭": "7",
  "৮": "8",
  "৯": "9",
};

function bnDigitsToEn(input: string): string {
  return input.replace(/[০-৯]/g, (d) => BN_DIGITS[d] ?? d);
}

// Comprehensive longest-first phrase map covering all 8 Admin Portal tabs & modals
const PHRASE_MAP: [string, string][] = [
  ["📊 লাইভ সারসংক্ষেপ", "📊 Live Overview"],
  ["সক্রিয় সার্কেল", "Active Batches"],
  ["আমার সার্কেল (মেন্টর)", "My Batches (Mentor)"],
  ["মূল্যায়নের অপেক্ষায়", "Awaiting Evaluation"],
  ["Needs Support (≥৩ রেড ফ্ল্যাগ)", "Needs Support (≥3 Red Flags)"],
  ["পেন্ডিং TrxID", "Pending TrxID"],
  ["পেন্ডিং বই অর্ডার", "Pending Book Orders"],
  ["মোট ইউজার", "Total Users"],
  ["🏆 শীর্ষ গবেষক (পয়েন্ট অনুযায়ী)", "🏆 Top Researchers (by Points)"],
  ["🏛️ বিশ্ববিদ্যালয় ও বিভাগভিত্তিক র‍্যাংকিং", "🏛️ University & Department Ranking"],
  ["এখনো কোনো ডেটা নেই।", "No data available yet."],
  ["এখনো কোনো ক্যাম্পাস ডেটা নেই।", "No campus ranking data yet."],
  ["সাধারণ বিভাগ", "General Department"],
  ["জন গবেষক জমা দিয়েছেন", "Researchers Submitted"],
  ["জন গবেষক জমা দিয়েছেন", "Researchers Submitted"],
  ["জন গবেষক", "Researchers"],
  ["পয়েন্ট", "pts"],
  ["পয়েন্ট", "pts"],
  ["গঠনাধীন:", "Forming:"],
  ["গঠনাধীন", "Forming"],
  ["মেন্টর মূল্যায়ন কিউ", "Mentor Evaluation Queue"],
  ["মেন্টর মূল্যায়ন কিউ", "Mentor Evaluation Queue"],
  ["এই তালিকায় এখন কোনো জমা নেই।", "No submissions in this queue right now."],
  ["উন্মুক্ত প্রশ্নের উত্তর পাওয়া যায়নি (বা এখনো জমা হয়নি)।", "No open-ended answers found (or not yet submitted)."],
  ["✓ মূল্যায়ন সার্ভারে সংরক্ষণ করুন", "✓ Save Evaluation to Server"],
  ["🤝 Peer Buddy যুক্ত করুন", "🤝 Assign Peer Buddy"],
  ["🔓 পরবর্তী অধ্যায় আনলক", "🔓 Unlock Next Chapter"],
  ["🔓 মেন্টর ওভাররাইড / অধ্যায় আনলক", "🔓 Mentor Override / Unlock Chapter"],
  ["⏳ ডেডলাইন বাড়ান", "⏳ Extend Deadline"],
  ["অতি-আত্মবিশ্বাসী", "Over-confident"],
  ["কম-আত্মবিশ্বাসী", "Under-confident"],
  ["👥 স্টাডি সার্কেল", "👥 Study Batches"],
  ["(আমি মেন্টর)", "(Assigned to Me)"],
  ["সার্কেল বা বই খুঁজুন…", "Search batch or book…"],
  ["কোনো সার্কেল পাওয়া যায়নি।", "No study batches found."],
  ["🚀 উদ্যোক্তা:", "🚀 Starter:"],
  ["🚀 স্টার্টার:", "🚀 Starter:"],
  ["উদ্যোক্তা", "Starter"],
  ["স্টার্টার", "Starter"],
  ["কোহর্ট জমাদান:", "Batch Submissions:"],
  ["কোহর্ট", "Batch"],
  ["ব্যাচ", "Batch"],
  ["🎓 মেন্টর নিয়োগ", "🎓 Assign Mentor"],
  ["🎓 মেন্টর:", "🎓 Mentor:"],
  ["⭐ সার্কেল লিড:", "⭐ Batch Lead:"],
  ["⭐ সার্কেল লিড", "⭐ Batch Lead"],
  ["🎤 উপস্থাপক:", "🎤 Presenter:"],
  ["🎤 উপস্থাপক", "🎤 Presenter"],
  ["🧑‍🤝‍🧑 ইউজার, রোল ও পাসওয়ার্ড রিসেট ম্যানেজার", "🧑‍🤝‍🧑 Users, Roles & Password Reset Manager"],
  ["📖 গবেষক (Researcher) • ⭐ সার্কেল লিড • 🎓 মেন্টর • 🤝 SPARC প্রতিনিধি • 🛡️ অ্যাডমিন", "📖 Researcher • ⭐ Batch Lead • 🎓 Mentor • 🤝 SPARC Rep • 🛡️ Admin"],
  ["কোনো ইউজার পাওয়া যায়নি।", "No users found."],
  ["ইউজার খুঁজুন", "Search users"],
  ["📚 পূর্ণাঙ্গ বই ও বহু-অধ্যায় (Multi-Chapter) লাইব্রেরি স্টুডিও", "📚 Complete Book & Multi-Chapter Library Studio"],
  ["পূর্ণাঙ্গ বই ও বহু-অধ্যায় (Multi-Chapter) লাইব্রেরি স্টুডিও", "Complete Book & Multi-Chapter Library Studio"],
  ["টি বই)", "Books)"],
  ["① বই ও সব অধ্যায় তালিকা", "① Books & All Chapters"],
  ["বই ও সব অধ্যায় তালিকা", "Books & All Chapters"],
  ["② 📊 মাস্টার এক্সেল (.xlsx) ইম্পোর্ট", "② 📊 Master Excel (.xlsx) Import"],
  ["📊 মাস্টার এক্সেল (.xlsx) ইম্পোর্ট", "📊 Master Excel (.xlsx) Import"],
  ["③ + নতুন বই ও একসাথে বহু-অধ্যায় প্রকাশ (শুধু অ্যাডমিন)", "③ + Add New Book & Multi-Chapter (Admin)"],
  ["+ নতুন বই ও একসাথে বহু-অধ্যায় প্রকাশ", "+ Add New Book & Multi-Chapter"],
  ["④ 🎧 অধ্যায় আপলোডার (অধ্যায় ১..N) ও অডিও সিঙ্ক", "④ 🎧 Chapter Uploader (Ch 1..N) & Audio Sync"],
  ["⑤ ❓ কুইজ মোড, পাবলিশ ও প্রশ্ন ইমপোর্ট", "⑤ ❓ Quiz Mode, Publish & Question Import"],
  ["📘 ৫-ট্যাব স্টুডিও গাইড", "📘 5-Tab Studio Guide"],
  ["📘 লাইব্রেরি স্টুডিওর ৫টি ট্যাব ও গবেষক ভিউ গাইডলাইন", "📘 Library Studio 5-Tab & Researcher View Guide"],
  ["ওয়ান-স্টপ মাস্টার এক্সেল বুক লঞ্চপ্যাড (.xlsx)", "One-Stop Master Excel Book Launchpad (.xlsx)"],
  ["AI প্রম্পট দিয়ে বইয়ের মাস্টার Excel তৈরি করুন এবং এক ক্লিকেই পুরো অ্যাপে নতুন বই হিসেবে সেভ করুন", "Generate your book's Master Excel with the AI Prompt and save it as a new book across the app in one click"],
  ["AI প্রম্পট দিয়ে বইয়ের মাস্টার Excel তৈরি করুন এবং এক ক্লিকেই পুরো অ্যাপে নতুন বই হিসেবে সেট করুন", "Generate your book's Master Excel with the AI Prompt and set it up across the entire app in one click"],
  ["১. মাস্টার AI প্রম্পট কপি করে ChatGPT/Claude/Gemini-তে বইয়ের PDF যুক্ত করুন → ২. নিচে .xlsx ফাইল, কভার ছবি ও PDF নির্বাচন করুন → ৩. নিচের সবুজ “বই সেভ ও প্রকাশ করুন” বাটনে ক্লিক করুন।", "1. Copy the Master AI Prompt & attach your book PDF in ChatGPT/Claude/Gemini → 2. Select the .xlsx file, cover image & PDF below → 3. Click the green “Save & Publish Book” button below."],
  ["🤖 ১-ক্লিক মাস্টার AI প্রম্পট কপি", "🤖 1-Click Copy Master AI Prompt"],
  ["প্রম্পট কাস্টমাইজ", "Customize Prompt"],
  ["🤖 নতুন বইয়ের অধ্যায়ভিত্তিক এক্সারসাইজ, কুইজ ও ৭-শিট মাস্টার Excel তৈরির AI প্রম্পট", "🤖 AI Prompt to Generate Chapter-Wise Exercises, Quizzes & 7-Sheet Master Excel"],
  ["সম্পূর্ণ প্রম্পট কপি করুন", "Copy Full Prompt"],
  ["১. এখানে ক্লিক করে মাস্টার .xlsx ফাইল নির্বাচন করুন", "1. Click here to select Master .xlsx file(s)"],
  ["১. এখানে ক্লিক করে মাস্টার .xlsx ফাইল দিন", "1. Click here to select Master .xlsx file(s)"],
  ["একক পূর্ণাঙ্গ ফাইল অথবা একাধিক অধ্যায়-খণ্ড একসাথে সিলেক্ট করতে পারবেন (ঐচ্ছিক যদি শুধু PDF বই সেভ করেন)", "Select a single full workbook or multiple chapter-batch .xlsx files together (optional if saving a PDF book directly)"],
  ["একক পূর্ণাঙ্গ ফাইল অথবা একাধিক অধ্যায়-খণ্ড (Ch 1-4 + Ch 5-8) একসাথে সিলেক্ট করতে পারবেন", "Select a single full workbook or multiple chapter-batch .xlsx files together"],
  ["+ খণ্ড মার্জ", "+ Merge Batch"],
  ["২. বইয়ের কভার ছবি (থাম্বনেইল)", "2. Book Cover Image (Thumbnail)"],
  ["অথবা কভার ছবির লিংক (https://...)", "Or paste cover image URL (https://...)"],
  ["লাইব্রেরি কার্ড ও প্রমো ব্যানারে এই বইয়ের ছবিটি দেখাবে।", "Displayed on library cards and in-app promotional banners."],
  ["৩. বইয়ের মূল PDF সংযুক্ত করুন (ঐচ্ছিক)", "3. Attach Master Book PDF (Optional)"],
  ["অথবা ক্লাউড PDF লিংক পেস্ট করুন (https://...)", "Or paste cloud PDF URL (https://...)"],
  ["এক ক্লিকে বইয়ের PDF আপলোড ও সব অধ্যায়ের সাথে যুক্ত হয়ে সেভ হবে।", "Uploads and links the master PDF to all chapters on save."],
  ["মাস্টার এক্সেলের সাথেই এক ক্লিকে বইয়ের PDF আপলোড ও অধ্যায়সমূহের সাথে যুক্ত হয়ে যাবে।", "Uploads and links the master PDF to all chapters in one click."],
  ["৪. বইয়ের তথ্য যাচাই ও সেভ করুন", "4. Review Book Details & Save"],
  ["সেভ করার জন্য প্রস্তুত", "Ready to Save"],
  [".xlsx ফাইল দিন অথবা নিচে বইয়ের শিরোনাম লিখুন", "Select .xlsx file or enter Book Title below"],
  ["মাস্টার .xlsx ফাইল দিলে নিচের ঘরগুলো স্বয়ংক্রিয়ভাবে পূরণ হবে; আর .xlsx ছাড়া শুধু PDF ও কভার ছবি দিয়েও সরাসরি বই সেভ করা যাবে।", "Selecting a Master .xlsx auto-fills the fields below; you can also save a book directly with just a Title, Cover & PDF."],
  ["💾 বই সেভ ও পুরো অ্যাপে প্রকাশ করুন", "💾 Save & Publish Book Across App"],
  ["💾 বই সেভ ও প্রকাশ করুন", "💾 Save & Publish Book"],
  ["বইয়ের শিরোনাম *", "Book Title *"],
  ["বইয়ের নাম লিখুন (মাস্টার .xlsx বা PDF দিলে অটো পূরণ হবে)", "Enter book title (auto-filled when .xlsx or PDF is chosen)"],
  ["লেখকের নাম", "Author Name"],
  ["মোট অধ্যায়", "Total Chapters"],
  ["✨ প্রমোশনাল ব্যানার, ২য়+ বই আনলক ফি ও কুইজ সেটিংস", "✨ Promo Banner, 2nd+ Book Unlock Fee & Quiz Settings"],
  ["সেভ মোড নির্বাচন করুন", "Select Save Mode"],
  ["🆕 নতুন বই হিসেবে সেভ করুন", "🆕 Save as New Book"],
  ["➕ বিদ্যমান বই আপডেট / অধ্যায় যোগ", "➕ Update Existing Book / Append Chapters"],
  ["কোন বইয়ে সেভ / আপডেট করবেন? (অন্য অধ্যায় অক্ষুণ্ন থাকবে)", "Target Book to Save / Update (Other chapters remain intact)"],
  ["📖 বইয়ের পৃষ্ঠা নম্বর", "📖 Book Page Refs"],
  ["🌐 দ্বিভাষিক (EN + BN)", "🌐 Bilingual (EN + BN)"],
  ["🎮 কুইজ ও আর্কেড উত্তরপত্র", "🎮 Quiz & Arcade Answer Keys"],
  ["🔗 ৩-কলাম Matching (E)", "🔗 3-Column Matching (E)"],
  ["✨ প্রমোশনাল ব্যানার, ২য়+ বই আনলক ফি ও কুইজ সেটিংস (শিট ১ থেকে লোডকৃত, প্রয়োজনে সম্পাদনা করুন)", "✨ Promo Banner, 2nd+ Book Unlock Fee & Quiz Settings (Loaded from Sheet 1, editable)"],
  ["২য়+ বইয়ের ব্যাচ ফি (৳, ১ম বই ফ্রি)", "2nd+ Book Batch Fee (BDT, 1st Free)"],
  ["প্রমো ব্যাজ (স্লাইডার/পপআপ)", "Promo Badge (Slider/Popup)"],
  ["কুইজ উত্তর প্রকাশের মোড", "Quiz Answer Release Mode"],
  ["প্রতি প্রশ্নে তাৎক্ষণিক ফলাফল", "Instant Feedback per Question"],
  ["সব জমা দেওয়ার পর ফলাফল", "Feedback on Final Submit"],
  ["পরীক্ষা মোড (উত্তর পরে পাবলিশ)", "Exam Mode (Delayed Answer Publish)"],
  ["প্রমোশনাল হেডলাইন (অন্য বইয়ের সদস্যদের কাছে এই বইয়ের স্টাডি ব্যাচের বিজ্ঞাপনে দেখাবে)", "Promotional Headline (Shown to members of other books in promo banners/popups)"],
  ["এই বইয়ের স্টাডি সার্কেল ব্যাচের আকর্ষণীয় ১ বাক্যের বিবরণ...", "Compelling 1-sentence promo hook for this book's study batch..."],
  ["🆕 নতুন বই হিসেবে সেট করুন", "🆕 Set Up as New Book"],
  ["➕ বিদ্যমান বইয়ে অধ্যায় যোগ / আপডেট", "➕ Append / Update Chapters in Existing Book"],
  ["কোন বইয়ে অধ্যায় যোগ বা আপডেট করবেন? (অন্য অধ্যায় অক্ষুণ্ন থাকবে)", "Target Book to Append / Update Chapters (Other chapters remain intact)"],
  ["প্রথম স্টাডি সার্কেল (Batch #1) ও লাইভ সেশন রুম স্বয়ংক্রিয়ভাবে তৈরি করুন", "Automatically create initial Study Circle (Batch #1) & Live Session Room"],
  ["ইমপোর্টকৃত অধ্যায়ের পুরনো প্রশ্ন প্রতিস্থাপন করুন", "Replace old questions of imported chapters"],
  ["পুরো অ্যাপে নতুন বই হিসেবে সেট ও প্রকাশ করুন", "Set Up & Publish Book Across Entire App"],
  ["৭-শিট মাস্টার এক্সেল ইম্পোর্টার (.xlsx)", "7-Sheet Master Excel Importer (.xlsx)"],
  ["এক ফাইলেই পুরো বই, সব অধ্যায়, রিডিং ম্যাট্রিক্স, কুইজ ও প্র্যাকটিক্যাল টাস্ক আপলোড করুন", "Upload the entire book, all chapters, reading matrix, quizzes & practical tasks in one file"],
  ["অফিসিয়াল .xlsx টেমপ্লেট ডাউনলোড", "Download Official .xlsx Template"],
  ["এখানে ক্লিক করে .xlsx মাস্টার শিট নির্বাচন করুন", "Click here to select .xlsx master workbook"],
  ["৭টি শিটসহ SPARC_Book_Upload_Template.xlsx ফরম্যাট সাপোর্ট করে", "Supports 7-sheet SPARC_Book_Upload_Template.xlsx format"],
  ["ইমপোর্ট মোড নির্বাচন করুন", "Select Import Mode"],
  ["➕ নতুন বই হিসেবে প্রকাশ", "➕ Publish as New Book"],
  ["🔄 বিদ্যমান বই আপডেট (Upsert)", "🔄 Update Existing Book (Upsert)"],
  ["কোন বইটি আপডেট করবেন?", "Which book to update?"],
  ["☁️ নতুন বই ও বহু-অধ্যায় প্রকাশ ফর্ম (অধ্যায় ১, ২, ৩... একসাথে বা ধাপে ধাপে)", "☁️ New Book & Multi-Chapter Publisher (Chapters 1, 2, 3... together or step-by-step)"],
  ["১. বইয়ের মূল তথ্য", "1. Core Book Metadata"],
  ["🖼️ বইয়ের কভার ছবি (ঐচ্ছিক থাম্বনেইল):", "🖼️ Book Cover Image (Optional Thumbnail):"],
  ["📄 সম্পূর্ণ বইয়ের একক PDF ফাইল (ঐচ্ছিক):", "📄 Full-Book Single PDF (Optional):"],
  ["হার্ডকপি মূল্য (৳)", "Hardcopy Price (BDT)"],
  ["১ম অধ্যায় ফ্রি", "Chapter 1 Free"],
  ["১ম অধ্যায় সবাইকে ফ্রি পড়তে দিন", "Allow everyone to read Chapter 1 for free"],
  ["১ম অধ্যায় ফ্রি ট্রায়াল চালু রাখুন", "Keep Chapter 1 free trial enabled"],
  ["কপিরাইট / ওপেন-অ্যাক্সেস অনুমতি নিশ্চিত করা হয়েছে *", "Copyright / Open-Access permission verified *"],
  ["📄 সম্পূর্ণ বইয়ের একক PDF ফাইল (ঐচ্ছিক — যদি পুরো বই একটি PDF-এ থাকে):", "📄 Full-Book Single PDF (Optional — if the whole book is in one PDF):"],
  ["অথবা ক্লাউড PDF লিংক দিন (https://...)", "Or paste cloud PDF URL (https://...)"],
  ["একসাথে ১ম, ২য়, ৩য়... যেকোনো সংখ্যক অধ্যায়সহ নতুন বই যোগ করতে নিচের বাটনে ক্লিক করুন:", "Click below to add Chapter 1, 2, 3... together with this book:"],
  ["“+ আরেকটি অধ্যায় যোগ করুন”", "“+ Add Another Chapter”"],
  ["+ আরেকটি অধ্যায় যোগ করুন", "+ Add Another Chapter"],
  ["অধ্যায় আপলোডার (অধ্যায় ১, ২, ৩...N) ও অডিও সিঙ্ক", "Chapter Uploader (Ch 1..N) & Audio Sync"],
  ["কোন বইয়ে অধ্যায় যুক্ত/সম্পাদনা করবেন?", "Select Book to Add/Edit Chapters"],
  ["অধ্যায় নির্বাচন করুন অথবা নতুন অধ্যায় যোগ করুন:", "Select Chapter or Add New Chapter:"],
  ["অধ্যায়ের ধরন", "Chapter Length Type"],
  ["কনটেন্ট মোড", "Content Mode"],
  ["📝 সরাসরি টেক্সট (Read-Along)", "📝 Direct Text (Read-Along)"],
  ["📝 সরাসরি টেক্সট", "📝 Direct Text"],
  ["📄 শুধু PDF (অধ্যায় PDF)", "📄 PDF Only (Chapter PDF)"],
  ["📄 শুধু PDF", "📄 PDF Only"],
  ["📚 হাইব্রিড (টেক্সট + PDF)", "📚 Hybrid (Text + PDF)"],
  ["📚 টেক্সট + PDF", "📚 Text + PDF"],
  ["📂 .txt / .md ফাইল নিন", "📂 Load .txt / .md File"],
  ["📂 .txt / .md লোড", "📂 Load .txt / .md"],
  ["⏱️ .srt / .vtt ইমপোর্ট", "⏱️ Import .srt / .vtt"],
  ["অটো টাইমলাইনে রিসেট", "Reset to Auto Timeline"],
  ["এখানে অধ্যায়ের সম্পূর্ণ টেক্সট লিখুন বা পেস্ট করুন...", "Write or paste full chapter text here..."],
  ["📌 অধ্যায়ের ফ্ল্যাশ নোট (প্রতি লাইনে ১টি মূল পয়েন্ট)", "📌 Chapter Flash Notes (1 key takeaway per line)"],
  ["✍️ গবেষণা রাইটিং টাস্ক নির্দেশনা (Writing Prompt)", "✍️ Research Writing Task Prompt"],
  ["✏️ কনটেন্ট / অডিও এডিট", "✏️ Edit Content / Audio"],
  ["✏️ বইয়ের তথ্য সম্পাদনা", "✏️ Edit Book Details"],
  ["📝 কুইজ যোগ", "📝 Add Quiz"],
  ["কুইজ যোগ", "Add Quiz"],
  ["কনটেন্ট এডিট", "Edit Content"],
  ["অধ্যায় মুছুন", "Delete Chapter"],
  ["📄 মূল বই PDF", "📄 Master Book PDF"],
  ["অধ্যায় PDF ↗", "Chapter PDF ↗"],
  ["📝 যেকোনো অধ্যায়ের (১, ২, ৩...N) কুইজ ও প্রশ্ন ইমপোর্টার", "📝 Chapter Quiz & Question Template Importer (Ch 1..N)"],
  ["কোন অধ্যায়ে প্রশ্ন বসবে? (অধ্যায় নং)", "Target Chapter Number"],
  ["ওই অধ্যায়ের পুরোনো প্রশ্ন থাকলে মুছে নতুন প্রশ্ন বসান", "Replace existing questions in this chapter"],
  ["🤖 ১-ক্লিক AI প্রম্পট কপি", "🤖 1-Click Copy AI Prompt"],
  ["এখানে অনুশীলনী টেমপ্লেট পেস্ট করুন...", "Paste exercise template here..."],
  ["কুইজ মোড ও উত্তরপত্র পাবলিশ কনসোল (Exercise Studio 2.0)", "Quiz Release Mode & Live Answer Publish Console"],
  ["কুইজ মোড, পাবলিশ ও প্রশ্ন ইমপোর্ট", "Quiz Mode, Publish & Question Import"],
  ["🟢 উত্তরপত্র বর্তমানে উন্মুক্ত", "🟢 Answer Key Currently Released"],
  ["🔒 উত্তরপত্র বর্তমানে লকড", "🔒 Answer Key Currently Locked"],
  ["উত্তর পরে পাবলিশ হবে", "Delayed Answer Release (Exam Mode)"],
  ["⏳ প্রকাশের নির্ধারিত সময় (ঐচ্ছিক):", "⏳ Scheduled Release Time (Optional):"],
  ["MCQ অপশন শাফলিং", "Shuffle MCQ Options"],
  ["🎮 গেমিফাইড আর্কেড সক্রিয়", "🎮 Gamified Arcade Enabled"],
  ["💾 কুইজ মোড সংরক্ষণ করুন", "💾 Save Quiz Settings"],
  ["এখনই সবার জন্য উত্তরপত্র ও ফলাফল পাবলিশ করুন (Publish Live)", "Publish Answer Key & Results Live for Everyone Now"],
  ["💳 ওয়ালেট TrxID, বই অর্ডার, স্কলারশিপ কুপন ও মেন্টর সম্মানী", "💳 Wallet TrxIDs, Book Orders, Scholarship Vouchers & Mentor Honorarium"],
  ["ওয়ালেট টপ-আপ ও ম্যানুয়াল TrxID যাচাই", "Wallet Top-Ups & Manual TrxID Verification"],
  ["হার্ডকপি বই অর্ডার", "Hardcopy Book Orders"],
  ["SPARC স্কলারশিপ ভাউচার", "SPARC Scholarship Vouchers"],
  ["কোনো টপ-আপ রিকোয়েস্ট নেই।", "No pending top-up requests."],
  ["কোনো বই অর্ডার নেই।", "No physical book orders yet."],
  ["এখনো কোনো পেইড রিসার্চ সুপারভিশন চুক্তি হয়নি।", "No paid research supervision agreements yet."],
  ["ওয়ালেট পরিশোধিত", "Wallet Paid"],
  ["অনুমোদন", "Approve"],
  ["বাতিল", "Reject"],
  ["🏛️ ব্র্যান্ড, নোটিশ ব্যানার ও পেমেন্ট সেটিংস", "🏛️ Brand Identity, Notice Banner & Payment Settings"],
  ["অ্যাপ শিরোনাম", "App Title"],
  ["📢 ঘোষণা ব্যানার", "📢 Announcement Banner"],
  ["অ্যাপে দেখান", "Show in App"],
  ["অ্যাপে AI পরামর্শ চালু রাখুন", "Enable AI Writing Coach in App"],
  ["💳 পেমেন্ট নম্বর, ফি ও গেটওয়ে মোড", "💳 Payment Numbers, Fees & Gateway Mode"],
  ["অনলাইন পেমেন্ট গেটওয়ে (SSLCommerz / bKash PGW) চালু করুন", "Enable Online Payment Gateway (SSLCommerz / bKash PGW)"],
  ["✓ সব পরিবর্তন সার্ভারে সংরক্ষণ করুন", "✓ Save All Changes to Server"],
  ["🔑 API ও সিস্টেম ইন্টিগ্রেশন ভল্ট", "🔑 API & System Integrations Vault"],
  ["১. Google Gemini AI (রাইটিং কোচ ও অনুশীলনী সহায়তা)", "1. Google Gemini AI (Writing Coach & Exercise Assistant)"],
  ["২. অনলাইন পেমেন্ট গেটওয়ে ক্রেডেনশিয়াল (bKash PGW & SSLCommerz)", "2. Online Payment Gateway Credentials (bKash PGW & SSLCommerz)"],
  ["🎥 ৩. লাইভ ভিডিও সার্ভার ও অটোমেটেড ইমেইল সার্ভিস", "🎥 3. Live Video Server & Automated Email Service"],
  ["✓ এনক্রিপ্টেড ভল্টে সব API কী সংরক্ষণ করুন", "✓ Save All API Keys to Encrypted Vault"],
  ["⚡ Gemini সংযোগ পরীক্ষা করুন", "⚡ Test Gemini Connection"],
  ["✓ সংরক্ষণ করুন", "✓ Save"],
  ["সংরক্ষণ করুন", "Save"],
  ["রিসেট", "Reset"],
  ["মুছুন", "Delete"],
  ["সম্পাদনা", "Edit"],
  ["রিফ্রেশ", "Refresh"],
  ["লোড হচ্ছে…", "Loading…"],
  ["লোড হচ্ছে...", "Loading..."],
  ["ক্যাটাগরি", "Category"],
  ["লেখক", "Author"],
  ["বইয়ের নাম", "Book Title"],
  ["অধ্যায়", "Chapter"],
  ["পৃষ্ঠা", "pages"],
  ["সদস্য", "members"],
  ["মেন্টর:", "Mentor:"],
  ["মেন্টর", "Mentor"],
  ["গবেষক", "Researcher"],
  ["অ্যাডমিন", "Admin"],
  ["সক্রিয়", "Active"],
  ["পেন্ডিং", "Pending"],
  ["সম্পন্ন", "Completed"],
  ["ইমেইল", "Email"],
  ["বিভাগ", "Department"],
  ["রোল", "Role"],
  ["ব্যালেন্স", "Balance"],
  ["স্ট্যাটাস", "Status"],
  ["অ্যাকশন", "Action"],
  ["তারিখ", "Date"],
  ["ফোন", "Phone"],
  ["ঠিকানা", "Address"],
  ["— নির্বাচন করুন —", "— Select —"],
  ["— নেই —", "— None —"],
];

const SORTED_NORMALIZED_PHRASE_MAP: [string, string][] = [...PHRASE_MAP]
  .map(([bn, en]): [string, string] => [bn.normalize("NFC"), en])
  .sort((a, b) => b[0].length - a[0].length);

export function translateAdminTextToEnglish(raw: string): string {
  if (!raw || !/[\u0980-\u09FF]/.test(raw)) return raw;
  let out = raw.normalize("NFC");
  for (const [bn, en] of SORTED_NORMALIZED_PHRASE_MAP) {
    if (out.includes(bn)) {
      out = out.split(bn).join(en);
    }
  }
  out = bnDigitsToEn(out);
  out = out.replace(/(\d+)\s*দিন/g, "$1 days");
  return out;
}

const origTextMap = new WeakMap<Text, string>();
const origPlaceholderMap = new WeakMap<Element, string>();
const origTitleMap = new WeakMap<Element, string>();

function applyDomLanguage(root: HTMLElement, lang: AppLang) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  let current = walker.nextNode();
  while (current) {
    const parentTag = current.parentElement?.tagName;
    if (parentTag !== "SCRIPT" && parentTag !== "STYLE" && parentTag !== "TEXTAREA") {
      textNodes.push(current as Text);
    }
    current = walker.nextNode();
  }

  for (const node of textNodes) {
    const curVal = node.nodeValue ?? "";
    if (lang === "en") {
      const savedOrig = origTextMap.get(node);
      const sourceBn =
        savedOrig && /[\u0980-\u09FF]/.test(curVal)
          ? curVal
          : savedOrig ?? curVal;
      if (/[\u0980-\u09FF]/.test(sourceBn)) {
        origTextMap.set(node, sourceBn);
        const translated = translateAdminTextToEnglish(sourceBn);
        if (translated !== curVal) {
          node.nodeValue = translated;
        }
      }
    } else {
      const savedOrig = origTextMap.get(node);
      if (savedOrig && curVal !== savedOrig) {
        node.nodeValue = savedOrig;
      }
    }
  }

  const attrEls = root.querySelectorAll("[placeholder],[title]");
  attrEls.forEach((el) => {
    const ph = el.getAttribute("placeholder");
    if (ph != null) {
      if (lang === "en") {
        const src = origPlaceholderMap.get(el) ?? ph;
        if (/[\u0980-\u09FF]/.test(src)) {
          origPlaceholderMap.set(el, src);
          const tr = translateAdminTextToEnglish(src);
          if (tr !== ph) el.setAttribute("placeholder", tr);
        }
      } else {
        const saved = origPlaceholderMap.get(el);
        if (saved && ph !== saved) el.setAttribute("placeholder", saved);
      }
    }

    const ti = el.getAttribute("title");
    if (ti != null) {
      if (lang === "en") {
        const src = origTitleMap.get(el) ?? ti;
        if (/[\u0980-\u09FF]/.test(src)) {
          origTitleMap.set(el, src);
          const tr = translateAdminTextToEnglish(src);
          if (tr !== ti) el.setAttribute("title", tr);
        }
      } else {
        const saved = origTitleMap.get(el);
        if (saved && ti !== saved) el.setAttribute("title", saved);
      }
    }
  });
}

export function AdminI18nContainer({
  lang,
  children,
  className = "",
}: {
  lang: AppLang;
  children: React.ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const applyingRef = useRef(false);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;

    const run = () => {
      if (applyingRef.current) return;
      applyingRef.current = true;
      try {
        applyDomLanguage(root, lang);
      } finally {
        applyingRef.current = false;
      }
    };

    run();

    const observer = new MutationObserver(() => {
      if (!applyingRef.current) run();
    });
    observer.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
    });

    return () => observer.disconnect();
  }, [lang]);

  return (
    <AdminLangContext.Provider value={lang}>
      <div ref={ref} data-admin-lang={lang} className={className}>
        {children}
      </div>
    </AdminLangContext.Provider>
  );
}
