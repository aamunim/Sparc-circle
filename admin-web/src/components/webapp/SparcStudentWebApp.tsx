"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  BookOpen,
  ClipboardCheck,
  Compass,
  Download,
  Flame,
  LogIn,
  LogOut,
  Megaphone,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Users,
  Wallet,
} from "lucide-react";
import {
  friendlyError,
  getServer,
  LATEST_APK_URL,
  type PortalMe,
} from "@/lib/server";
import {
  DEFAULT_CUSTOMIZATION,
  loadFullWebWorkspace,
  loadGuestCatalog,
  readCachedWebWorkspace,
  type AppLang,
  type ReaderPaper,
  type WebWorkspaceSnapshot,
} from "@/lib/webappData";
import { Btn, ErrorBox, Loading } from "@/components/ui";
import WebLibraryReader from "@/components/webapp/WebLibraryReader";
import WebCircleHub from "@/components/webapp/WebCircleHub";
import WebPracticeAndLive from "@/components/webapp/WebPracticeAndLive";
import WebPublishAndWallet from "@/components/webapp/WebPublishAndWallet";
import WebDirectoryAndSettings from "@/components/webapp/WebDirectoryAndSettings";

export type StudentModuleKey = "library" | "circle" | "practice" | "publish" | "directory";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface Props {
  isGuest?: boolean;
  me: PortalMe | null;
  notify: (msg: string, tone?: "ok" | "err") => void;
  onSignOut: () => void;
  onRequireSignIn: () => void;
  onSwitchToAdminPortal?: () => void;
}

const MODULES: {
  key: StudentModuleKey;
  bn: string;
  shortBn: string;
  en: string;
  icon: React.ElementType;
  guestAllowed?: boolean;
}[] = [
  {
    key: "library",
    bn: "লাইব্রেরি ও স্মার্ট রিডার",
    shortBn: "লাইব্রেরি",
    en: "Library & Reader",
    icon: BookOpen,
    guestAllowed: true,
  },
  {
    key: "circle",
    bn: "স্টাডি সার্কেল ও বিতর্ক",
    shortBn: "সার্কেল",
    en: "Study Circle",
    icon: Compass,
  },
  {
    key: "practice",
    bn: "অনুশীলন, কুইজ ও লাইভ রুম",
    shortBn: "অনুশীলন",
    en: "Practice & Live",
    icon: ClipboardCheck,
  },
  {
    key: "publish",
    bn: "গবেষণা, ওয়ালেট ও সার্টিফিকেট",
    shortBn: "গবেষণা",
    en: "Research & Wallet",
    icon: Sparkles,
  },
  {
    key: "directory",
    bn: "ডিরেক্টরি, প্রোফাইল ও সেটিংস",
    shortBn: "প্রোফাইল",
    en: "Directory & Settings",
    icon: Users,
  },
];

export default function SparcStudentWebApp({
  isGuest = false,
  me,
  notify,
  onSignOut,
  onRequireSignIn,
  onSwitchToAdminPortal,
}: Props) {
  const [activeModule, setActiveModule] = useState<StudentModuleKey>("library");
  const [lang, setLang] = useState<AppLang>("bn");
  const [paper, setPaper] = useState<ReaderPaper>("sepia");
  const [fontSize, setFontSize] = useState<number>(18);

  const [snapshot, setSnapshot] = useState<WebWorkspaceSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [liveSocketReady, setLiveSocketReady] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const [selectedBookId, setSelectedBookId] = useState<string>("");
  const [selectedChapterNo, setSelectedChapterNo] = useState<number>(1);
  const [activeCircleId, setActiveCircleId] = useState<string>("");

  // PWA Install Prompt capture
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const savedPaper = window.localStorage.getItem("sparc.web.paper") as ReaderPaper | null;
    if (savedPaper && ["white", "sepia", "mint", "night"].includes(savedPaper)) {
      setPaper(savedPaper);
    }
    const savedFont = Number(window.localStorage.getItem("sparc.web.fontSize") ?? 18);
    if (savedFont >= 14 && savedFont <= 26) setFontSize(savedFont);

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  // Instant 0ms Cache Hydration on App Open before network roundtrip completes
  useEffect(() => {
    if (isGuest || !me) return;
    const cached = readCachedWebWorkspace(me.id);
    if (cached) {
      setSnapshot((prev) => prev ?? cached);
      setSelectedBookId((prev) => prev || cached.books[0]?.id || "");
      const myCircle =
        cached.circles.find((c) => c.memberIds.includes(me.id)) ?? cached.circles[0] ?? null;
      setActiveCircleId((prev) => prev || myCircle?.id || "");
    }
  }, [isGuest, me]);

  const handlePaperChange = (p: ReaderPaper) => {
    setPaper(p);
    if (typeof window !== "undefined") window.localStorage.setItem("sparc.web.paper", p);
  };

  const handleFontSizeChange = (s: number) => {
    setFontSize(s);
    if (typeof window !== "undefined") window.localStorage.setItem("sparc.web.fontSize", String(s));
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      if (isGuest || !me) {
        const guest = await loadGuestCatalog();
        const guestSnap: WebWorkspaceSnapshot = {
          customization: guest.customization,
          meProfile: {
            id: "guest",
            name: "অতিথি পাঠক",
            email: "",
            department: "গেস্ট প্রিভিউ",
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
          },
          profiles: [],
          books: guest.books,
          circles: [],
          publicMemberStages: {},
          publicMemberChapterStages: {},
          peerBuddyByKey: {},
          myProgress: [],
          highlights: [],
          polls: [],
          debateThreads: [],
          debateComments: [],
          circleDiscussions: [],
          pokes: [],
          sessions: [],
          messages: [],
          walletTxs: [],
          bookOrders: [],
          gamifiedRuns: [],
          quizDuels: [],
        };
        setSnapshot(guestSnap);
        setSelectedBookId((prev) => prev || guest.books[0]?.id || "");
        return;
      }

      const live = await loadFullWebWorkspace(me.id);
      setSnapshot(live);
      setSelectedBookId((prev) => prev || live.books[0]?.id || "");
      const myCircle =
        live.circles.find((c) => c.memberIds.includes(me.id)) ?? live.circles[0] ?? null;
      setActiveCircleId((prev) => prev || myCircle?.id || "");
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setLoading(false);
    }
  }, [isGuest, me]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // True Real-Time WebSocket Push + Tab Focus Auto-Sync
  useEffect(() => {
    const sb = getServer();
    if (!sb || isGuest || !me) return;

    let debounceTimer: number | null = null;
    const triggerDebouncedSync = () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        loadData();
      }, 450);
    };

    const channel = sb
      .channel(`sparc-live-student-${me.id}`)
      .on("postgres_changes", { event: "*", schema: "public" }, () => {
        triggerDebouncedSync();
      })
      .subscribe((status) => {
        setLiveSocketReady(status === "SUBSCRIBED");
      });

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        triggerDebouncedSync();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      document.removeEventListener("visibilitychange", onVisibility);
      sb.removeChannel(channel);
    };
  }, [isGuest, me, loadData]);

  const selectModule = (key: StudentModuleKey) => {
    if (isGuest && key !== "library") {
      onRequireSignIn();
      return;
    }
    setActiveModule(key);
  };

  const triggerPwaInstall = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    setInstallEvent(null);
  };

  const cust = snapshot?.customization ?? DEFAULT_CUSTOMIZATION;
  const canOpenAdmin = Boolean(me && me.access !== "none" && onSwitchToAdminPortal);

  return (
    <div className="min-h-screen flex flex-col bg-[#F8F7F4] text-slate-900 pb-16 lg:pb-0">
      {/* Top Unified Header */}
      <header className="bg-[#0F5132] text-white sticky top-0 z-30 shadow">
        <div className="max-w-7xl mx-auto px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-400 text-slate-950 font-extrabold flex items-center justify-center shadow-xs">
              📖
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base sm:text-lg font-bold tracking-tight">{cust.appTitle}</h1>
                <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-950/60 text-amber-300 border border-amber-300/30">
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      liveSocketReady ? "bg-emerald-400 animate-pulse" : "bg-amber-300"
                    }`}
                  />
                  {liveSocketReady ? "Live Sync" : "Web App"}
                </span>
              </div>
              <p className="text-[11px] text-emerald-100 hidden sm:block">
                {lang === "bn" ? cust.taglineBn : cust.taglineEn}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Streak & Wallet pills when signed in */}
            {!isGuest && snapshot && (
              <>
                <button
                  type="button"
                  onClick={() => selectModule("publish")}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-950/50 hover:bg-emerald-950 text-xs font-semibold cursor-pointer"
                  title="পাঠ স্ট্রিক ও পয়েন্ট"
                >
                  <Flame className="w-3.5 h-3.5 text-amber-300" />
                  <span>{snapshot.meProfile.streakDays}d</span>
                </button>
                <button
                  type="button"
                  onClick={() => selectModule("publish")}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-950/50 hover:bg-emerald-950 text-xs font-semibold cursor-pointer"
                  title="ক্রেডিট ওয়ালেট"
                >
                  <Wallet className="w-3.5 h-3.5 text-amber-300" />
                  <span>৳{snapshot.meProfile.walletBalance.toFixed(0)}</span>
                </button>
              </>
            )}

            {/* Language Switch */}
            <button
              type="button"
              onClick={() => setLang((l) => (l === "bn" ? "en" : "bn"))}
              className="px-2.5 py-1 rounded-lg bg-emerald-950/50 hover:bg-emerald-950 text-xs font-bold cursor-pointer"
            >
              {lang === "bn" ? "EN" : "বাংলা"}
            </button>

            {/* Refresh */}
            <button
              type="button"
              onClick={loadData}
              className="p-1.5 rounded-lg bg-emerald-950/50 hover:bg-emerald-950 cursor-pointer"
              title="সিঙ্ক ও রিফ্রেশ করুন"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>

            {/* 1-Click Switch to Admin/Mentor Portal for privileged roles */}
            {canOpenAdmin && (
              <button
                type="button"
                onClick={onSwitchToAdminPortal}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold shadow-xs cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" /> অ্যাডমিন প্যানেল ⇄
              </button>
            )}

            {/* PWA Install Button when supported */}
            {installEvent && (
              <button
                type="button"
                onClick={triggerPwaInstall}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white text-[#0F5132] text-xs font-bold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> ইনস্টল অ্যাপ
              </button>
            )}

            {isGuest ? (
              <Btn variant="amber" onClick={onRequireSignIn}>
                <LogIn className="w-3.5 h-3.5 mr-1" /> সাইন ইন / রেজিস্ট্রেশন
              </Btn>
            ) : (
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-950/60 hover:bg-emerald-950 text-xs font-semibold cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" /> সাইন আউট
              </button>
            )}
          </div>
        </div>

        {/* Optional Live Announcement Banner */}
        {cust.showAnnouncement && (cust.announcementBn || cust.announcementEn) && (
          <div className="bg-emerald-950/80 border-t border-emerald-800/70 px-4 py-1.5 text-[11px] text-emerald-100">
            <div className="max-w-7xl mx-auto flex items-center gap-2">
              <Megaphone className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span className="truncate">
                {lang === "bn" ? cust.announcementBn : cust.announcementEn || cust.announcementBn}
              </span>
            </div>
          </div>
        )}
      </header>

      {/* Main Responsive Body: Desktop Left Sidebar + Content */}
      <div className="max-w-7xl mx-auto w-full px-3 sm:px-4 py-5 flex-1 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Desktop Left Navigation Rail */}
        <aside className="hidden lg:flex lg:col-span-3 xl:col-span-2 flex-col gap-1.5 sticky top-24">
          <div className="bg-white rounded-2xl border border-slate-200/90 p-2.5 shadow-xs space-y-1">
            {MODULES.map((m) => {
              const Icon = m.icon;
              const active = activeModule === m.key;
              const locked = isGuest && !m.guestAllowed;
              return (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => selectModule(m.key)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold text-left transition cursor-pointer ${
                    active
                      ? "bg-[#0F5132] text-white font-bold shadow-xs"
                      : locked
                      ? "text-slate-400 hover:bg-slate-50"
                      : "text-slate-700 hover:bg-emerald-50 hover:text-[#0F5132]"
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="leading-snug">{lang === "bn" ? m.bn : m.en}</span>
                </button>
              );
            })}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/90 p-3.5 shadow-xs space-y-2 text-xs">
            <p className="font-bold text-slate-800">📱 মোবাইল ও পিসি সিঙ্ক</p>
            <p className="text-[11px] text-slate-600 leading-relaxed">
              ওয়েবে যা পড়বেন বা লিখবেন, তা একই ইমেইলে লগইন করা অ্যান্ড্রয়েড অ্যাপেও তাৎক্ষণিক সিঙ্ক থাকবে।
            </p>
            <a
              href={LATEST_APK_URL}
              target="_blank"
              rel="noreferrer"
              className="block text-center py-1.5 px-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-[11px]"
            >
              অ্যান্ড্রয়েড APK ডাউনলোড
            </a>
          </div>
        </aside>

        {/* Active Module Workspace */}
        <main className="lg:col-span-9 xl:col-span-10 min-w-0">
          <ErrorBox message={err} />
          {loading && !snapshot ? (
            <Loading />
          ) : snapshot ? (
            <>
              {activeModule === "library" && (
                <WebLibraryReader
                  lang={lang}
                  isGuest={isGuest}
                  myUid={isGuest ? null : snapshot.meProfile.id}
                  myRole={snapshot.meProfile.role || snapshot.meProfile.baseRole}
                  walletBalance={snapshot.meProfile.walletBalance}
                  customization={snapshot.customization}
                  books={snapshot.books}
                  circles={snapshot.circles}
                  activeCircleId={activeCircleId}
                  myProgress={snapshot.myProgress}
                  publicMemberChapterStages={snapshot.publicMemberChapterStages}
                  highlights={snapshot.highlights}
                  paper={paper}
                  onChangePaper={handlePaperChange}
                  fontSize={fontSize}
                  onChangeFontSize={handleFontSizeChange}
                  selectedBookId={selectedBookId}
                  onSelectBookId={setSelectedBookId}
                  selectedChapterNo={selectedChapterNo}
                  onSelectChapterNo={setSelectedChapterNo}
                  notify={notify}
                  onRefresh={loadData}
                  onRequireSignIn={onRequireSignIn}
                  onJumpToModule={(mod) => selectModule(mod)}
                />
              )}

              {!isGuest && activeModule === "circle" && (
                <WebCircleHub
                  myUid={snapshot.meProfile.id}
                  myRole={snapshot.meProfile.role || snapshot.meProfile.baseRole}
                  profiles={snapshot.profiles}
                  books={snapshot.books}
                  circles={snapshot.circles}
                  activeCircleId={activeCircleId}
                  onSelectCircleId={setActiveCircleId}
                  publicMemberStages={snapshot.publicMemberStages}
                  publicMemberChapterStages={snapshot.publicMemberChapterStages}
                  peerBuddyByKey={snapshot.peerBuddyByKey}
                  myProgress={snapshot.myProgress}
                  sessions={snapshot.sessions}
                  polls={snapshot.polls}
                  debateThreads={snapshot.debateThreads}
                  debateComments={snapshot.debateComments}
                  circleDiscussions={snapshot.circleDiscussions}
                  pokes={snapshot.pokes}
                  notify={notify}
                  onRefresh={loadData}
                />
              )}

              {!isGuest && activeModule === "practice" && (
                <WebPracticeAndLive
                  myUid={snapshot.meProfile.id}
                  myRole={snapshot.meProfile.role || snapshot.meProfile.baseRole}
                  myName={snapshot.meProfile.name}
                  myPoints={snapshot.meProfile.points}
                  myBadges={snapshot.meProfile.earnedBadges}
                  profiles={snapshot.profiles}
                  gamifiedRuns={snapshot.gamifiedRuns}
                  quizDuels={snapshot.quizDuels}
                  customization={snapshot.customization}
                  books={snapshot.books}
                  circles={snapshot.circles}
                  activeCircleId={activeCircleId}
                  onSelectCircleId={setActiveCircleId}
                  selectedChapterNo={selectedChapterNo}
                  onSelectChapterNo={setSelectedChapterNo}
                  myProgress={snapshot.myProgress}
                  publicMemberChapterStages={snapshot.publicMemberChapterStages}
                  sessions={snapshot.sessions}
                  circleDiscussions={snapshot.circleDiscussions}
                  notify={notify}
                  onRefresh={loadData}
                />
              )}

              {!isGuest && activeModule === "publish" && (
                <WebPublishAndWallet
                  myProfile={snapshot.meProfile}
                  profiles={snapshot.profiles}
                  customization={snapshot.customization}
                  books={snapshot.books}
                  circles={snapshot.circles}
                  activeCircleId={activeCircleId}
                  onSelectCircleId={setActiveCircleId}
                  selectedChapterNo={selectedChapterNo}
                  onSelectChapterNo={setSelectedChapterNo}
                  myProgress={snapshot.myProgress}
                  walletTxs={snapshot.walletTxs}
                  bookOrders={snapshot.bookOrders}
                  notify={notify}
                  onRefresh={loadData}
                />
              )}

              {!isGuest && activeModule === "directory" && (
                <WebDirectoryAndSettings
                  lang={lang}
                  onChangeLang={setLang}
                  paper={paper}
                  onChangePaper={handlePaperChange}
                  fontSize={fontSize}
                  onChangeFontSize={handleFontSizeChange}
                  myProfile={snapshot.meProfile}
                  profiles={snapshot.profiles}
                  messages={snapshot.messages}
                  notify={notify}
                  onRefresh={loadData}
                  onSignOut={onSignOut}
                />
              )}
            </>
          ) : null}
        </main>
      </div>

      {/* Mobile / Tablet Bottom Capsule Navigation Dock */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-slate-200 px-2 py-1.5 flex items-center justify-around shadow-lg">
        {MODULES.map((m) => {
          const Icon = m.icon;
          const active = activeModule === m.key;
          return (
            <button
              key={m.key}
              type="button"
              onClick={() => selectModule(m.key)}
              className={`flex flex-col items-center gap-0.5 px-2.5 py-1 rounded-xl text-[10px] font-semibold transition cursor-pointer ${
                active ? "bg-emerald-50 text-[#0F5132] font-bold" : "text-slate-500"
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{m.shortBn}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
