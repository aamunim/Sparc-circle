"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  BellRing,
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
  Sparkles,
  Sun,
  User,
  X,
} from "lucide-react";
import {
  friendlyError,
  getServer,
  type PortalMe,
} from "@/lib/server";
import { DEFAULT_LANG, loadLang, saveLang, useThemePref } from "@/lib/theme";
import {
  DEFAULT_CUSTOMIZATION,
  buildFallbackBookCoverDataUri,
  loadFullWebWorkspace,
  loadGuestCatalog,
  readCachedWebWorkspace,
  type AppLang,
  type ReaderPaper,
  type WebFacilitatorAlarm,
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

function playUrgentFacilitatorAlarmTone() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    [880, 1174.66, 880, 1174.66, 1318.51].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.22, ctx.currentTime + idx * 0.2);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.2 + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.2);
      osc.stop(ctx.currentTime + idx * 0.2 + 0.19);
    });
  } catch {
    // Browser autoplay policy may block until user interaction
  }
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
  { key: "circle", bn: "ব্যাচ", en: "Batch", icon: Compass },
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

  // Facilitator ringing alarm & periodic spotlight book batch promo popup
  const [ringingAlarm, setRingingAlarm] = useState<WebFacilitatorAlarm | null>(null);
  const [spotlightPromoIdx, setSpotlightPromoIdx] = useState(0);
  const [showSpotlightPopup, setShowSpotlightPopup] = useState(false);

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
          facilitatorAlarms: [],
          liveSessionFiles: [],
          unlockedBookIds: [],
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

  // Watch Facilitator Push Alarms & Notifications in real time
  useEffect(() => {
    if (typeof window === "undefined" || isGuest || !me || !snapshot) return;
    const myCircleIds = new Set(
      snapshot.circles.filter((c) => c.memberIds.includes(me.id)).map((c) => c.id)
    );
    const seenKey = `sparc.web.seenAlarms.${me.id}`;
    let seen: string[] = [];
    try {
      seen = JSON.parse(window.localStorage.getItem(seenKey) ?? "[]");
    } catch {
      seen = [];
    }
    const seenSet = new Set(seen);
    const nowMs = Date.now();
    // Only ring alarms created within the last 12 hours that haven't been seen yet
    const dueAlarm = (snapshot.facilitatorAlarms ?? []).find((a) => {
      if (seenSet.has(a.id)) return false;
      if (a.circleId && !myCircleIds.has(a.circleId)) return false;
      const createdMs = a.createdAt ? new Date(a.createdAt).getTime() : nowMs;
      if (nowMs - createdMs > 12 * 3600 * 1000) return false;
      if (a.scheduledFor) {
        const schedMs = new Date(a.scheduledFor).getTime();
        if (schedMs > nowMs + 30_000) return false;
      }
      return true;
    });
    if (!dueAlarm) return;

    const nextSeen = [dueAlarm.id, ...seen].slice(0, 60);
    window.localStorage.setItem(seenKey, JSON.stringify(nextSeen));

    if (dueAlarm.isAlarm) {
      playUrgentFacilitatorAlarmTone();
      setRingingAlarm(dueAlarm);
    } else {
      notify(`${dueAlarm.title}: ${dueAlarm.message}`, "ok");
    }

    if ("Notification" in window && Notification.permission === "granted") {
      try {
        new Notification(dueAlarm.title, { body: dueAlarm.message });
      } catch {
        // ignore
      }
    }
  }, [snapshot, isGuest, me, notify]);

  // Unjoined books for periodic Multi-Channel Book Study Batch Promotions
  const joinedBookIds = useMemo(() => {
    if (!snapshot || !me) return new Set<string>();
    const s = new Set<string>(snapshot.unlockedBookIds ?? []);
    snapshot.circles.forEach((c) => {
      if (c.memberIds.includes(me.id)) s.add(c.bookId);
    });
    return s;
  }, [snapshot, me]);

  const promoBooks = useMemo(() => {
    if (!snapshot) return [];
    const others = snapshot.books.filter((b) => !joinedBookIds.has(b.id));
    return others.length > 0 ? others : snapshot.books;
  }, [snapshot, joinedBookIds]);

  // Periodic slide-in promo card for other books' Study Batches (hidden in distraction-free reader)
  useEffect(() => {
    if (isGuest || promoBooks.length === 0) return;
    const initialTimer = window.setTimeout(() => {
      setShowSpotlightPopup(true);
    }, 18_000);
    const repeatTimer = window.setInterval(() => {
      setSpotlightPromoIdx((idx) => (idx + 1) % promoBooks.length);
      setShowSpotlightPopup(true);
    }, 150_000);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(repeatTimer);
    };
  }, [isGuest, promoBooks.length]);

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

  const handleOpenPromoBookBatch = useCallback(
    (bookId: string) => {
      setSelectedBookId(bookId);
      const targetCircle = snapshot?.circles.find((c) => c.bookId === bookId);
      if (targetCircle) setActiveCircleId(targetCircle.id);
      setShowSpotlightPopup(false);
      selectModule("circle");
    },
    [snapshot, selectModule]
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
  const activeSpotlightBook =
    promoBooks.length > 0 ? promoBooks[spotlightPromoIdx % promoBooks.length] : null;
  const isFirstBatchFreeAvailable = joinedBookIds.size === 0;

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
                  onOpenPromoBookBatch={handleOpenPromoBookBatch}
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
                  onOpenWallet={() => handleJumpLegacyOrSub("me", "wallet")}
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
                  liveSessionFiles={snapshot.liveSessionFiles}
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

      {/* Facilitator Ringing Push Alarm Full-Attention Overlay */}
      {ringingAlarm && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-surface rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl border-2 border-gold animate-in fade-in zoom-in-95">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-10 h-10 rounded-full bg-gold-soft text-gold flex items-center justify-center animate-bounce">
                  <BellRing className="w-5 h-5" />
                </span>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-gold">
                    {isBn ? "ফ্যাসিলিটেটর স্টাডি অ্যালার্ম" : "Facilitator Push Alarm"}
                  </p>
                  <h3 className="text-base font-bold text-ink">{ringingAlarm.title}</h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRingingAlarm(null)}
                className="text-muted hover:text-ink cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-ink leading-relaxed">{ringingAlarm.message}</p>
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Btn variant="ghost" onClick={() => setRingingAlarm(null)}>
                {isBn ? "বন্ধ করুন" : "Dismiss Alarm"}
              </Btn>
              <Btn
                onClick={() => {
                  const cid = ringingAlarm.circleId;
                  setRingingAlarm(null);
                  if (cid) setActiveCircleId(cid);
                  handleJumpLegacyOrSub("practice", "live");
                }}
              >
                🎥 {isBn ? "লাইভ সেশনে যান" : "Open Live Session"}
              </Btn>
            </div>
          </div>
        </div>
      )}

      {/* Periodic Slide-In Book Study Batch Promo Popup (hidden in distraction-free reader) */}
      {!isGuest &&
        showSpotlightPopup &&
        activeSpotlightBook &&
        !(isReaderImmersive && activeModule === "read") && (
          <div className="fixed right-4 bottom-20 lg:bottom-5 z-40 max-w-sm w-[calc(100%-2rem)] bg-surface rounded-2xl border border-brand/30 shadow-2xl p-3.5 flex items-center gap-3">
            <img
              src={
                activeSpotlightBook.coverUrl ||
                buildFallbackBookCoverDataUri(
                  activeSpotlightBook.title,
                  activeSpotlightBook.author
                )
              }
              alt={activeSpotlightBook.title}
              className="w-14 h-20 rounded-lg object-cover border border-line shrink-0 shadow-xs"
            />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center justify-between gap-1">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-brand-soft text-brand">
                  <Sparkles className="w-3 h-3" />
                  {isFirstBatchFreeAvailable
                    ? isBn
                      ? "১ম বইয়ের ব্যাচ ফ্রি!"
                      : "1st Book Batch FREE!"
                    : isBn
                    ? activeSpotlightBook.promoBadgeBn || "নতুন ব্যাচে ভর্তি চলছে"
                    : activeSpotlightBook.promoBadgeEn || "New Batch Enrolling"}
                </span>
                <button
                  type="button"
                  onClick={() => setShowSpotlightPopup(false)}
                  className="text-muted hover:text-ink p-0.5 cursor-pointer"
                  aria-label="Close promotion"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <p className="text-xs font-bold text-ink truncate">{activeSpotlightBook.title}</p>
              <p className="text-[11px] text-muted line-clamp-2">
                {isBn
                  ? activeSpotlightBook.promoHeadlineBn ||
                    "সহপাঠী ও মেন্টরের সাথে নতুন স্টাডি ব্যাচে যোগ দিয়ে একসাথে বইটি শেষ করুন!"
                  : activeSpotlightBook.promoHeadlineEn ||
                    "Join peers & mentors in an active Study Batch for this book!"}
              </p>
              <div className="pt-0.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleOpenPromoBookBatch(activeSpotlightBook.id)}
                  className="px-2.5 py-1 rounded-lg bg-brand text-brand-on text-[11px] font-semibold hover:opacity-90 cursor-pointer"
                >
                  {isBn ? "ব্যাচে যোগ দিন →" : "Join Study Batch →"}
                </button>
                {promoBooks.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setSpotlightPromoIdx((idx) => (idx + 1) % promoBooks.length)
                    }
                    className="text-[11px] text-muted hover:text-ink cursor-pointer"
                  >
                    {isBn ? "পরের বই" : "Next book"}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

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
