"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  BookOpen,
  Calendar,
  ClipboardCheck,
  Compass,
  Download,
  LogIn,
  LogOut,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sun,
  User,
} from "lucide-react";
import {
  friendlyError,
  getServer,
  type PortalMe,
} from "@/lib/server";
import { DEFAULT_LANG, loadLang, saveLang, useThemePref } from "@/lib/theme";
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
import WebToday from "@/components/webapp/WebToday";
import WebLibraryReader from "@/components/webapp/WebLibraryReader";
import WebCircleHub from "@/components/webapp/WebCircleHub";
import WebPracticeAndLive from "@/components/webapp/WebPracticeAndLive";
import WebMeHub, { type MeSubView } from "@/components/webapp/WebMeHub";

export type StudentModuleKey = "today" | "read" | "circle" | "practice" | "me";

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
  en: string;
  icon: React.ElementType;
  guestAllowed?: boolean;
}[] = [
  { key: "today", bn: "আজ", en: "Today", icon: Calendar },
  { key: "read", bn: "পড়ুন", en: "Read", icon: BookOpen, guestAllowed: true },
  { key: "circle", bn: "সার্কেল", en: "Circle", icon: Compass },
  { key: "practice", bn: "অনুশীলন", en: "Practice", icon: ClipboardCheck },
  { key: "me", bn: "আমি", en: "Me", icon: User },
];

export default function SparcStudentWebApp({
  isGuest = false,
  me,
  notify,
  onSignOut,
  onRequireSignIn,
  onSwitchToAdminPortal,
}: Props) {
  const [activeModule, setActiveModule] = useState<StudentModuleKey>(
    isGuest ? "read" : "today"
  );
  const [lang, setLangState] = useState<AppLang>(DEFAULT_LANG);
  const { isDark, toggle: toggleTheme } = useThemePref();

  const [paper, setPaper] = useState<ReaderPaper>("sepia");
  const [fontSize, setFontSize] = useState<number>(18);

  const [snapshot, setSnapshot] = useState<WebWorkspaceSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [liveSocketReady, setLiveSocketReady] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const [selectedBookId, setSelectedBookId] = useState<string>("");
  const [selectedChapterNo, setSelectedChapterNo] = useState<number>(1);
  const [activeCircleId, setActiveCircleId] = useState<string>("");

  // Deep-link triggers into child modules
  const [openReaderTick, setOpenReaderTick] = useState(0);
  const [isReaderImmersive, setIsReaderImmersive] = useState(false);
  const [practiceSubRequest, setPracticeSubRequest] = useState<"practice" | "live">("practice");
  const [meSubRequest, setMeSubRequest] = useState<MeSubView>("hub");

  // PWA Install Prompt capture
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setLangState(loadLang());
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

  const setLang = useCallback((next: AppLang) => {
    setLangState(next);
    saveLang(next);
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
            name: lang === "bn" ? "অতিথি পাঠক" : "Guest Reader",
            email: "",
            department: lang === "bn" ? "গেস্ট প্রিভিউ" : "Guest Preview",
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
  }, [isGuest, me, lang]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Real-time WebSocket Push + Tab Focus Auto-Sync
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

  const selectModule = useCallback(
    (key: StudentModuleKey) => {
      if (isGuest && key !== "read") {
        onRequireSignIn();
        return;
      }
      if (key === "me") setMeSubRequest("hub");
      if (key !== "read") setIsReaderImmersive(false);
      setActiveModule(key);
    },
    [isGuest, onRequireSignIn]
  );

  const handleContinueReading = useCallback(
    (bookId: string, chapterNo: number) => {
      setSelectedBookId(bookId);
      setSelectedChapterNo(chapterNo);
      setOpenReaderTick((t) => t + 1);
      setActiveModule("read");
    },
    []
  );

  const handleJumpLegacyOrSub = useCallback(
    (dest: "circle" | "practice" | "publish" | "read" | "me", sub?: string) => {
      if (dest === "publish") {
        setMeSubRequest("writing");
        selectModule("me");
        return;
      }
      if (dest === "me") {
        setMeSubRequest((sub as MeSubView) || "hub");
        selectModule("me");
        return;
      }
      if (dest === "practice") {
        setPracticeSubRequest(sub === "live" ? "live" : "practice");
        selectModule("practice");
        return;
      }
      selectModule(dest);
    },
    [selectModule]
  );

  const triggerPwaInstall = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    setInstallEvent(null);
  };

  const cust = snapshot?.customization ?? DEFAULT_CUSTOMIZATION;
  const canOpenAdmin = Boolean(me && me.access !== "none" && onSwitchToAdminPortal);
  const isBn = lang === "bn";
  const currentMeta = MODULES.find((m) => m.key === activeModule) ?? MODULES[0];

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-paper text-ink">
      {/* Desktop Slim Left Sidebar */}
      <aside className="hidden lg:flex w-60 shrink-0 sticky top-0 h-screen bg-surface border-r border-line p-4 flex-col justify-between">
        <div className="space-y-6">
          {/* Brand Logo */}
          <div className="flex items-center gap-2.5 px-2 pt-1">
            <div className="w-8 h-8 rounded-xl bg-brand text-brand-on font-bold flex items-center justify-center text-sm shadow-xs">
              S
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-semibold text-ink truncate">
                  {cust.appTitle || "SPARC"}
                </span>
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    liveSocketReady ? "bg-brand animate-pulse" : "bg-gold"
                  }`}
                  title={liveSocketReady ? "Live Sync" : "Connected"}
                />
              </div>
              <p className="text-[11px] text-muted truncate">Calm Study Studio</p>
            </div>
          </div>

          {/* Primary 5-Destination Nav */}
          <nav className="space-y-1">
            {MODULES.map((m) => {
              const Icon = m.icon;
              const active = activeModule === m.key;
              const locked = isGuest && !m.guestAllowed;
              return (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => selectModule(m.key)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-left transition cursor-pointer ${
                    active
                      ? "bg-brand-soft text-brand font-semibold"
                      : locked
                      ? "text-muted/60 hover:bg-surface-2"
                      : "text-ink/80 hover:bg-surface-2 hover:text-ink"
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{isBn ? m.bn : m.en}</span>
                </button>
              );
            })}
          </nav>

          {/* Mentor / Admin Switcher */}
          {canOpenAdmin && (
            <div className="pt-3 border-t border-line">
              <button
                type="button"
                onClick={onSwitchToAdminPortal}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold text-gold bg-gold-soft hover:opacity-90 transition cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>{isBn ? "ম্যানেজ (অ্যাডমিন/মেন্টর)" : "Manage (Mentor)"}</span>
              </button>
            </div>
          )}
        </div>

        {/* Sidebar Footer: Quick Controls & User */}
        <div className="space-y-3 pt-3 border-t border-line">
          {installEvent && (
            <button
              type="button"
              onClick={triggerPwaInstall}
              className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-brand text-brand-on text-xs font-semibold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {isBn ? "অ্যাপ ইনস্টল" : "Install App"}
            </button>
          )}

          <div className="flex items-center justify-between gap-1 px-1">
            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-lg text-muted hover:text-ink hover:bg-surface-2 cursor-pointer"
              title={isBn ? "ডার্ক/লাইট মোড" : "Toggle theme"}
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setLang(lang === "en" ? "bn" : "en")}
              className="px-2.5 py-1 rounded-lg text-xs font-semibold text-muted hover:text-ink hover:bg-surface-2 cursor-pointer"
              title={isBn ? "ভাষা বদলান" : "Switch language"}
            >
              {lang === "en" ? "বাংলা" : "EN"}
            </button>
            <button
              type="button"
              onClick={loadData}
              className="p-2 rounded-lg text-muted hover:text-ink hover:bg-surface-2 cursor-pointer"
              title={isBn ? "সিঙ্ক করুন" : "Sync"}
            >
              <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            </button>
            {!isGuest && (
              <button
                type="button"
                onClick={onSignOut}
                className="p-2 rounded-lg text-muted hover:text-danger hover:bg-surface-2 cursor-pointer"
                title={isBn ? "সাইন আউট" : "Sign Out"}
              >
                <LogOut className="w-4 h-4" />
              </button>
            )}
          </div>

          {isGuest ? (
            <Btn onClick={onRequireSignIn} className="w-full justify-center">
              <LogIn className="w-3.5 h-3.5" /> {isBn ? "সাইন ইন" : "Sign In"}
            </Btn>
          ) : (
            snapshot && (
              <button
                type="button"
                onClick={() => selectModule("me")}
                className="w-full flex items-center gap-2.5 p-2 rounded-xl hover:bg-surface-2 transition text-left cursor-pointer"
              >
                <div className="w-8 h-8 rounded-full bg-brand-soft text-brand font-bold text-xs flex items-center justify-center shrink-0">
                  {(snapshot.meProfile.name || "S").slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-ink truncate">
                    {snapshot.meProfile.name}
                  </p>
                  <p className="text-[11px] text-muted truncate">
                    {snapshot.meProfile.streakDays}d · ৳{snapshot.meProfile.walletBalance.toFixed(0)}
                  </p>
                </div>
              </button>
            )
          )}
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Minimal Mobile Top Bar */}
        {!(isReaderImmersive && activeModule === "read") && (
          <header className="lg:hidden sticky top-0 z-20 bg-surface/90 backdrop-blur border-b border-line px-4 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-brand text-brand-on font-bold flex items-center justify-center text-xs shrink-0">
                S
              </div>
              <span className="text-sm font-semibold text-ink truncate">
                {isBn ? currentMeta.bn : currentMeta.en}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              {canOpenAdmin && (
                <button
                  type="button"
                  onClick={onSwitchToAdminPortal}
                  className="px-2.5 py-1 rounded-full bg-gold-soft text-gold text-[11px] font-semibold cursor-pointer"
                >
                  {isBn ? "অ্যাডমিন" : "Admin"}
                </button>
              )}
              <button
                type="button"
                onClick={toggleTheme}
                className="p-1.5 rounded-full text-muted hover:text-ink cursor-pointer"
                aria-label="Toggle theme"
              >
                {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => setLang(lang === "en" ? "bn" : "en")}
                className="px-2 py-1 rounded-full bg-surface-2 text-[11px] font-semibold text-ink cursor-pointer"
              >
                {lang === "en" ? "বাংলা" : "EN"}
              </button>
              <button
                type="button"
                onClick={loadData}
                className="p-1.5 rounded-full text-muted hover:text-ink cursor-pointer"
                aria-label="Sync"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
              </button>
              {isGuest && (
                <Btn onClick={onRequireSignIn}>{isBn ? "সাইন ইন" : "Sign In"}</Btn>
              )}
            </div>
          </header>
        )}

        {/* Spacious Main Canvas */}
        <main
          className={`flex-1 w-full px-4 sm:px-6 lg:px-10 py-6 ${
            isReaderImmersive && activeModule === "read" ? "" : "pb-24 lg:pb-10"
          }`}
        >
          <ErrorBox message={err} />
          {loading && !snapshot ? (
            <Loading />
          ) : snapshot ? (
            <>
              {!isGuest && activeModule === "today" && (
                <WebToday
                  lang={lang}
                  isGuest={isGuest}
                  snapshot={snapshot}
                  selectedBookId={selectedBookId}
                  activeCircleId={activeCircleId}
                  onContinueReading={handleContinueReading}
                  onNavigate={(tab, sub) => handleJumpLegacyOrSub(tab, sub)}
                />
              )}

              {activeModule === "read" && (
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
                  openReaderTick={openReaderTick}
                  onImmersiveChange={setIsReaderImmersive}
                  notify={notify}
                  onRefresh={loadData}
                  onRequireSignIn={onRequireSignIn}
                  onJumpToModule={(mod) => handleJumpLegacyOrSub(mod)}
                />
              )}

              {!isGuest && activeModule === "circle" && (
                <WebCircleHub
                  lang={lang}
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
                  lang={lang}
                  initialSubTab={practiceSubRequest}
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

              {!isGuest && activeModule === "me" && (
                <WebMeHub
                  lang={lang}
                  onChangeLang={setLang}
                  paper={paper}
                  onChangePaper={handlePaperChange}
                  fontSize={fontSize}
                  onChangeFontSize={handleFontSizeChange}
                  snapshot={snapshot}
                  activeCircleId={activeCircleId}
                  onSelectCircleId={setActiveCircleId}
                  selectedChapterNo={selectedChapterNo}
                  onSelectChapterNo={setSelectedChapterNo}
                  initialSubView={meSubRequest}
                  canOpenAdmin={canOpenAdmin}
                  onSwitchToAdminPortal={onSwitchToAdminPortal}
                  notify={notify}
                  onRefresh={loadData}
                  onSignOut={onSignOut}
                />
              )}
            </>
          ) : null}
        </main>
      </div>

      {/* Mobile Bottom Navigation Dock (hidden during distraction-free reader) */}
      {!(isReaderImmersive && activeModule === "read") && (
        <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-surface/95 backdrop-blur border-t border-line px-2 py-1.5 flex items-center justify-around shadow-lg">
          {MODULES.map((m) => {
            const Icon = m.icon;
            const active = activeModule === m.key;
            return (
              <button
                key={m.key}
                type="button"
                onClick={() => selectModule(m.key)}
                className={`flex flex-col items-center gap-0.5 px-3 py-1 rounded-2xl text-[11px] font-medium transition cursor-pointer ${
                  active ? "bg-brand-soft text-brand font-semibold" : "text-muted"
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{isBn ? m.bn : m.en}</span>
              </button>
            );
          })}
        </nav>
      )}
    </div>
  );
}
