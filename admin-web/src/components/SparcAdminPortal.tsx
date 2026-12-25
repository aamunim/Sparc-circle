"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Award,
  BookOpen,
  CheckCircle2,
  CreditCard,
  Eye,
  KeyRound,
  LogOut,
  Menu,
  Moon,
  Palette,
  ShieldCheck,
  Sparkles,
  Sun,
  UserCog,
  Users,
} from "lucide-react";
import type { Session } from "@supabase/supabase-js";
import {
  ACCESS_LABELS,
  clearBrowserServerConfig,
  friendlyError,
  getServer,
  LATEST_APK_URL,
  PortalAccess,
  PortalMe,
  readServerConfig,
  saveBrowserServerConfig,
} from "@/lib/server";
import { DEFAULT_LANG, loadLang, saveLang, useThemePref } from "@/lib/theme";
import { AdminI18nContainer, translateAdminTextToEnglish } from "@/lib/adminI18n";
import type { AppLang } from "@/lib/webappData";
import { Btn, Drawer, inputCls, Loading, SegmentedPills } from "@/components/ui";
import OverviewTab from "@/components/tabs/OverviewTab";
import MentorQueueTab from "@/components/tabs/MentorQueueTab";
import CirclesTab from "@/components/tabs/CirclesTab";
import UsersTab from "@/components/tabs/UsersTab";
import LibraryTab from "@/components/tabs/LibraryTab";
import WalletOrdersTab from "@/components/tabs/WalletOrdersTab";
import BrandTab from "@/components/tabs/BrandTab";
import ApiVaultTab from "@/components/tabs/ApiVaultTab";
import SparcStudentWebApp from "@/components/webapp/SparcStudentWebApp";

export type TabKey =
  | "overview"
  | "grading"
  | "circles"
  | "users"
  | "library"
  | "wallet_orders"
  | "brand"
  | "api_vault";

export interface TabProps {
  me: PortalMe;
  notify: (msg: string, tone?: "ok" | "err") => void;
  lang?: AppLang;
}

const TABS: {
  key: TabKey;
  group: "overview" | "community" | "content" | "system";
  en: string;
  bn: string;
  icon: React.ElementType;
  access: PortalAccess[];
}[] = [
  { key: "overview", group: "overview", en: "Overview", bn: "সারসংক্ষেপ", icon: Award, access: ["admin", "sparc_rep", "supervisor"] },
  { key: "grading", group: "community", en: "Mentor Queue", bn: "মেন্টর মূল্যায়ন কিউ", icon: CheckCircle2, access: ["admin", "supervisor"] },
  { key: "circles", group: "community", en: "Study Batches", bn: "স্টাডি ব্যাচ", icon: Users, access: ["admin", "sparc_rep", "supervisor"] },
  { key: "users", group: "community", en: "Users & Roles", bn: "ইউজার ও রোল", icon: UserCog, access: ["admin"] },
  { key: "library", group: "content", en: "Library Studio", bn: "লাইব্রেরি স্টুডিও", icon: BookOpen, access: ["admin", "sparc_rep"] },
  { key: "wallet_orders", group: "content", en: "Wallet & Orders", bn: "ওয়ালেট ও বই অর্ডার", icon: CreditCard, access: ["admin", "sparc_rep"] },
  { key: "brand", group: "system", en: "Brand & Notices", bn: "ব্র্যান্ড ও নোটিশ", icon: Palette, access: ["admin"] },
  { key: "api_vault", group: "system", en: "API & Integrations", bn: "API ও ইন্টিগ্রেশন", icon: KeyRound, access: ["admin"] },
];

export default function SparcAdminPortal({
  initialWorkspace = "student",
}: {
  initialWorkspace?: "student" | "admin";
}) {
  const [ready, setReady] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [me, setMe] = useState<PortalMe | null>(null);
  const [meError, setMeError] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<"student" | "admin">(initialWorkspace);
  const [guestPreview, setGuestPreview] = useState(false);
  const [activeTab, setActiveTab] = useState<TabKey>("overview");
  const [liveRefreshTick, setLiveRefreshTick] = useState(0);
  const [liveConnected, setLiveConnected] = useState(false);
  const [toast, setToast] = useState<{ msg: string; tone: "ok" | "err" } | null>(null);
  const [lang, setLangState] = useState<AppLang>(DEFAULT_LANG);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { pref: themePref, setPref: setThemePref, isDark, toggle: toggleTheme } = useThemePref();

  useEffect(() => {
    setLangState(loadLang());
  }, []);

  const setLang = useCallback((next: AppLang) => {
    setLangState(next);
    saveLang(next);
  }, []);

  const notify = useCallback((msg: string, tone: "ok" | "err" = "ok") => {
    setToast({ msg, tone });
    window.setTimeout(() => setToast(null), 5000);
  }, []);

  // Initial: server config + session
  useEffect(() => {
    const sb = getServer();
    setConfigured(Boolean(sb));
    if (!sb) {
      setReady(true);
      return;
    }
    sb.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setReady(true);
    });
    const { data: sub } = sb.auth.onAuthStateChange((_evt, s) => {
      setSession(s);
      if (s) setGuestPreview(false);
    });
    return () => sub.subscription.unsubscribe();
  }, [configured]);

  // Load portal identity once signed in
  useEffect(() => {
    if (!session) {
      setMe(null);
      return;
    }
    const sb = getServer();
    if (!sb) return;
    setMeError(null);
    sb.rpc("portal_whoami_rpc").then(({ data, error }) => {
      if (error) setMeError(friendlyError(error));
      else {
        const loaded = data as PortalMe;
        setMe(loaded);
        if (loaded.access === "none") {
          setWorkspace("student");
        }
      }
    });
  }, [session]);

  // Real-time WebSocket listener for Admin & Mentor Portal live queues
  useEffect(() => {
    if (!session || !me || me.access === "none" || workspace !== "admin") {
      setLiveConnected(false);
      return;
    }
    const sb = getServer();
    if (!sb) return;
    let debounceTimer: number | null = null;
    const bump = () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        setLiveRefreshTick((t) => t + 1);
      }, 800);
    };
    const channel = sb
      .channel(`sparc-live-admin-${me.id}`)
      .on("postgres_changes", { event: "*", schema: "public" }, () => {
        bump();
      })
      .subscribe((status) => {
        setLiveConnected(status === "SUBSCRIBED");
      });
    return () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      setLiveConnected(false);
      void sb.removeChannel(channel);
    };
  }, [session, me, workspace]);

  const signOut = async () => {
    await getServer()?.auth.signOut();
    setMe(null);
    setGuestPreview(false);
    setActiveTab("overview");
  };

  const toastBanner = toast ? (
    <div className="fixed bottom-16 lg:bottom-4 right-4 z-50 max-w-sm">
      <div
        className={`px-4 py-3 rounded-xl text-sm font-medium shadow-lg border ${
          toast.tone === "ok"
            ? "bg-emerald-50 border-emerald-300 text-emerald-950"
            : "bg-red-50 border-red-300 text-red-900"
        }`}
      >
        {lang === "en" ? translateAdminTextToEnglish(toast.msg) : toast.msg}
      </div>
    </div>
  ) : null;

  if (!ready) return <FullScreen><Loading /></FullScreen>;

  if (!configured) {
    return <ServerSetup onSaved={() => setConfigured(true)} />;
  }

  // Unauthenticated: either Guest Preview Web App OR Welcome + Login/Signup Screen
  if (!session) {
    if (guestPreview) {
      return (
        <>
          {toastBanner}
          <SparcStudentWebApp
            isGuest
            me={null}
            notify={notify}
            onSignOut={() => setGuestPreview(false)}
            onRequireSignIn={() => setGuestPreview(false)}
          />
        </>
      );
    }
    return (
      <>
        {toastBanner}
        <LoginScreen
          lang={lang}
          onChangeLang={setLang}
          isDark={isDark}
          onToggleTheme={toggleTheme}
          isAdminEntry={initialWorkspace === "admin"}
          onEnterGuestPreview={() => setGuestPreview(true)}
          onReconfigure={() => setConfigured(false)}
        />
      </>
    );
  }

  if (meError) {
    return (
      <FullScreen>
        <div className="text-center space-y-3">
          <p className="text-sm text-danger">{meError}</p>
          <Btn variant="ghost" onClick={signOut}>
            {lang === "bn" ? "সাইন আউট" : "Sign Out"}
          </Btn>
        </div>
      </FullScreen>
    );
  }

  if (!me) return <FullScreen><Loading /></FullScreen>;

  // Signed-in Student Web App Workspace (default for all students, and toggleable for Admin/Mentor/Rep!)
  if (me.access === "none" || workspace === "student") {
    return (
      <>
        {toastBanner}
        <SparcStudentWebApp
          isGuest={false}
          me={me}
          notify={notify}
          onSignOut={signOut}
          onRequireSignIn={() => null}
          onSwitchToAdminPortal={me.access !== "none" ? () => setWorkspace("admin") : undefined}
        />
      </>
    );
  }

  // Signed-in Admin / Mentor / SPARC Rep Portal Workspace (v5 Calm Sidebar Shell)
  const isBn = lang === "bn";
  const visibleTabs = TABS.filter((t) => t.access.includes(me.access));
  const current = visibleTabs.find((t) => t.key === activeTab) ? activeTab : "overview";
  const currentTabMeta = visibleTabs.find((t) => t.key === current) ?? visibleTabs[0];
  const tabProps: TabProps = { me, notify, lang };
  const roleLabelEn: Record<PortalAccess, string> = {
    admin: "🛡️ Admin",
    sparc_rep: "🤝 SPARC Rep",
    supervisor: "🎓 Facilitator / Mentor",
    none: "📖 Researcher",
  };

  const GROUP_ORDER: { key: "overview" | "community" | "content" | "system"; en: string; bn: string }[] = [
    { key: "overview", en: "Overview", bn: "সারসংক্ষেপ" },
    { key: "community", en: "Community", bn: "কমিউনিটি" },
    { key: "content", en: "Content & Commerce", bn: "লাইব্রেরি ও অর্ডার" },
    { key: "system", en: "System", bn: "সিস্টেম" },
  ];

  const renderSidebarNav = (onPick?: () => void) => (
    <div className="flex flex-col justify-between h-full gap-4">
      <div className="space-y-5">
        {/* Portal Brand */}
        <div className="flex items-center gap-2.5 px-2 pt-1">
          <div className="w-8 h-8 rounded-xl bg-brand text-brand-on flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-ink truncate">SPARC Manage</p>
            <p className="text-[11px] text-muted flex items-center gap-1.5 truncate">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  liveConnected ? "bg-brand animate-pulse" : "bg-gold"
                }`}
              />
              {isBn ? ACCESS_LABELS[me.access] : roleLabelEn[me.access]}
            </p>
          </div>
        </div>

        {/* Grouped Navigation */}
        <div className="space-y-4">
          {GROUP_ORDER.map((g) => {
            const items = visibleTabs.filter((t) => t.group === g.key);
            if (items.length === 0) return null;
            return (
              <div key={g.key} className="space-y-1">
                <p className="px-3 text-[10px] font-semibold uppercase tracking-wider text-muted">
                  {isBn ? g.bn : g.en}
                </p>
                {items.map((tab) => {
                  const Icon = tab.icon;
                  const active = current === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => {
                        setActiveTab(tab.key);
                        onPick?.();
                      }}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium text-left transition cursor-pointer ${
                        active
                          ? "bg-brand-soft text-brand font-semibold"
                          : "text-ink/80 hover:bg-surface-2 hover:text-ink"
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{isBn ? tab.bn : tab.en}</span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      {/* Sidebar Footer */}
      <div className="space-y-2.5 pt-3 border-t border-line">
        <button
          type="button"
          onClick={() => setWorkspace("student")}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-xl bg-brand text-brand-on text-xs font-semibold justify-center cursor-pointer"
        >
          <BookOpen className="w-3.5 h-3.5" />
          {isBn ? "← স্টুডেন্ট অ্যাপ" : "← Student App"}
        </button>

        <a
          href={LATEST_APK_URL}
          target="_blank"
          rel="noreferrer"
          className="block w-full text-center px-3 py-1.5 rounded-xl bg-surface-2 hover:opacity-90 text-xs font-medium text-ink"
        >
          {isBn ? "অ্যান্ড্রয়েড APK" : "Latest APK"}
        </a>

        <div className="flex items-center justify-between px-1 pt-1">
          <div className="min-w-0">
            <p className="text-xs font-medium text-ink truncate">{me.name}</p>
          </div>
          <button
            type="button"
            onClick={signOut}
            className="p-1.5 rounded-lg text-muted hover:text-danger hover:bg-surface-2 cursor-pointer"
            title={isBn ? "সাইন আউট" : "Sign Out"}
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-paper text-ink">
      {/* Desktop Grouped Left Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 sticky top-0 h-screen bg-surface border-r border-line p-4 flex-col">
        {renderSidebarNav()}
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean Minimal Top Bar */}
        <header className="sticky top-0 z-20 bg-surface/90 backdrop-blur border-b border-line px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-xl border border-line bg-surface hover:bg-surface-2 text-ink cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-semibold text-ink truncate">
                {currentTabMeta ? (isBn ? currentTabMeta.bn : currentTabMeta.en) : "Overview"}
              </h1>
              <p className="text-[11px] text-muted hidden sm:block">
                {liveConnected
                  ? isBn
                    ? "🟢 রিয়েলটাইম ডেটাবেস সংযুক্ত • ফর্ম বা ফাইল সংরক্ষণ করতে Save বাটনে চাপুন"
                    : "🟢 Realtime DB Connected • Click Save on forms to store uploads"
                  : isBn
                  ? "সার্ভারে সংযুক্ত • ফর্ম বা ফাইল সংরক্ষণ করতে Save বাটনে চাপুন"
                  : "Connected to server • Click Save on forms to store uploads"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <SegmentedPills
              size="sm"
              value={themePref}
              onChange={setThemePref}
              className="hidden sm:inline-flex"
              options={[
                { key: "light", label: isBn ? "লাইট" : "Light" },
                { key: "dark", label: isBn ? "ডার্ক" : "Dark" },
                { key: "system", label: isBn ? "সিস্টেম" : "Auto" },
              ]}
            />
            <button
              type="button"
              onClick={toggleTheme}
              className="sm:hidden p-2 rounded-full border border-line text-ink cursor-pointer"
              aria-label="Toggle theme"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <SegmentedPills
              size="sm"
              value={lang}
              onChange={(next) => setLang(next as AppLang)}
              options={[
                { key: "en", label: "EN" },
                { key: "bn", label: "বাংলা" },
              ]}
            />
          </div>
        </header>

        {toastBanner}

        <main className="max-w-7xl mx-auto w-full px-4 sm:px-6 py-6 flex-1">
          <AdminI18nContainer lang={lang} className="space-y-4">
            {current === "overview" && <OverviewTab key={`overview-${liveRefreshTick}`} {...tabProps} />}
            {current === "grading" && <MentorQueueTab key={`grading-${liveRefreshTick}`} {...tabProps} />}
            {current === "circles" && <CirclesTab key={`circles-${liveRefreshTick}`} {...tabProps} />}
            {current === "users" && <UsersTab {...tabProps} />}
            {current === "library" && <LibraryTab {...tabProps} />}
            {current === "wallet_orders" && <WalletOrdersTab key={`wallet-${liveRefreshTick}`} {...tabProps} />}
            {current === "brand" && <BrandTab {...tabProps} />}
            {current === "api_vault" && <ApiVaultTab {...tabProps} />}
          </AdminI18nContainer>
        </main>

        <footer className="text-center text-[11px] text-muted py-4 space-x-3 border-t border-line/60">
          <span>SPARC Study Circle</span>
          <span>·</span>
          <a href="/verify" className="underline hover:text-ink">
            {isBn ? "সার্টিফিকেট যাচাই" : "Verify Certificate"}
          </a>
          <span>·</span>
          <a href="/privacy" className="underline hover:text-ink">
            {isBn ? "গোপনীয়তা নীতি" : "Privacy"}
          </a>
          <span>·</span>
          <a href="/delete-account" className="underline hover:text-ink">
            {isBn ? "অ্যাকাউন্ট মুছুন" : "Delete Account"}
          </a>
        </footer>
      </div>

      {/* Mobile Navigation Drawer */}
      <Drawer
        open={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        side="left"
        width="max-w-xs"
        title="SPARC Manage"
      >
        {renderSidebarNav(() => setMobileMenuOpen(false))}
      </Drawer>
    </div>
  );
}

function FullScreen({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen flex items-center justify-center bg-paper text-ink p-4">{children}</div>;
}

function BrandHeader({ subtitle }: { subtitle: string }) {
  return (
    <div className="text-center mb-5">
      <div className="mx-auto w-12 h-12 rounded-2xl bg-brand text-brand-on flex items-center justify-center shadow-sm">
        <BookOpen className="w-6 h-6" />
      </div>
      <h1 className="text-xl font-semibold text-ink mt-3">SPARC Study Circle</h1>
      <p className="text-xs text-muted mt-0.5">{subtitle}</p>
    </div>
  );
}

function LoginScreen({
  lang,
  onChangeLang,
  isDark,
  onToggleTheme,
  isAdminEntry,
  onEnterGuestPreview,
  onReconfigure,
}: {
  lang: AppLang;
  onChangeLang: (next: AppLang) => void;
  isDark: boolean;
  onToggleTheme: () => void;
  isAdminEntry: boolean;
  onEnterGuestPreview: () => void;
  onReconfigure: () => void;
}) {
  const isBn = lang === "bn";
  const [mode, setMode] = useState<"signin" | "signup" | "forgot">("signin");
  const [name, setName] = useState("");
  const [department, setDepartment] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [contactNote, setContactNote] = useState("");
  const [resetSentMsg, setResetSentMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const cfg = readServerConfig();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const sb = getServer();
    if (!sb) return;
    setBusy(true);
    setErr(null);
    setResetSentMsg(null);

    try {
      if (mode === "forgot") {
        const { error } = await sb.rpc("request_password_reset_rpc", {
          p_email: email.trim(),
          p_contact_note: contactNote.trim(),
        });
        await sb.auth.resetPasswordForEmail(email.trim()).catch(() => null);
        if (error) throw error;
        setResetSentMsg(
          isBn
            ? "✓ আপনার পাসওয়ার্ড রিসেট অনুরোধ অ্যাডমিন কিউতে জমা হয়েছে।"
            : "✓ Password reset request submitted to the admin queue."
        );
        return;
      }

      if (mode === "signup") {
        if (password.length < 6) {
          throw new Error(
            isBn ? "পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।" : "Password must be at least 6 characters."
          );
        }
        const { data, error } = await sb.functions.invoke("auth-register", {
          body: {
            email: email.trim(),
            password,
            name: name.trim(),
            department: department.trim() || "Academic Research",
            skills: [],
          },
        });
        if (error) throw error;
        if (data?.error) throw new Error(data.error);
        if (data?.access_token && data?.refresh_token) {
          await sb.auth.setSession({
            access_token: data.access_token,
            refresh_token: data.refresh_token,
          });
          return;
        }
      }

      const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw error;
    } catch (er) {
      setErr(friendlyError(er));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-paper text-ink flex flex-col justify-center p-4 py-8">
      <div className="max-w-5xl w-full mx-auto space-y-4">
        {/* Top quick appearance & language bar */}
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-surface border border-line text-xs font-medium text-ink hover:bg-surface-2 cursor-pointer"
          >
            {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            {isDark ? (isBn ? "লাইট" : "Light") : isBn ? "ডার্ক" : "Dark"}
          </button>
          <button
            type="button"
            onClick={() => onChangeLang(lang === "en" ? "bn" : "en")}
            className="px-3 py-1.5 rounded-full bg-surface border border-line text-xs font-semibold text-ink hover:bg-surface-2 cursor-pointer"
          >
            {lang === "en" ? "বাংলা" : "English"}
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* Left Academic Showcase Hero */}
          <div className="lg:col-span-7 bg-brand text-brand-on rounded-3xl p-7 sm:p-9 shadow-card space-y-5 relative overflow-hidden">
            <div className="pointer-events-none absolute -right-20 -top-20 w-64 h-64 rounded-full bg-white/10" />
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-white/15 text-amber-200">
              <Sparkles className="w-3.5 h-3.5" />
              {isBn ? "ওয়েব + মোবাইল রিয়েল-টাইম সিঙ্ক" : "Web + Android Real-Time Study Studio"}
            </span>
            <h1 className="text-2xl sm:text-3xl font-bold leading-snug">
              {isBn
                ? "বই পড়তে পড়তে গবেষণা ও একাডেমিক লেখা শিখুন"
                : "Learn to write scholarly research as you read"}
            </h1>
            <p className="text-sm text-white/85 leading-relaxed">
              {isBn
                ? "যেকোনো ডিভাইস থেকে বই পড়ুন, শব্দে-শব্দে Read-Along অডিও শুনুন, স্টাডি সার্কেলে আলোচনা করুন এবং AI রাইটিং কোচের সহায়তায় গবেষণাপত্র তৈরি করুন।"
                : "Read books & smart PDFs on any device, listen with word-synced audio, collaborate in structured study circles, practice interactively, and draft academic essays."}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-white/10 space-y-1">
                <p className="font-semibold text-amber-200">
                  {isBn ? "জেন রিডার ও অডিও ডক" : "Zen Reader & Study Desk"}
                </p>
                <p className="text-white/80">
                  {isBn
                    ? "এক ক্লিকে বই, নোট, হাইলাইট ও গবেষণা খসড়া।"
                    : "Distraction-free reader with floating audio dock, notes & draft pad."}
                </p>
              </div>
              <div className="p-3.5 rounded-2xl bg-white/10 space-y-1">
                <p className="font-semibold text-amber-200">
                  {isBn ? "গেমিফায়েড অনুশীলন ও লাইভ রুম" : "Practice & Live Circles"}
                </p>
                <p className="text-white/80">
                  {isBn
                    ? "অধ্যায়ভিত্তিক কুইজ, রিয়েল-টাইম আলোচনা ও লাইভ স্লাইড।"
                    : "Chapter exercises, 80% cohort progression, live sessions & slides."}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-3 pt-1">
              <button
                type="button"
                onClick={onEnterGuestPreview}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white text-[#0F5132] hover:bg-white/90 font-semibold text-xs sm:text-sm shadow-sm transition cursor-pointer"
              >
                <Eye className="w-4 h-4" />
                {isBn ? "১ম অধ্যায় ফ্রি প্রিভিউ দেখুন" : "Preview Chapter 1 Free"}
              </button>
              <a
                href={LATEST_APK_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 px-4 py-3 rounded-xl bg-white/15 hover:bg-white/25 text-white font-semibold text-xs sm:text-sm transition"
              >
                {isBn ? "অ্যান্ড্রয়েড অ্যাপ (APK)" : "Android App (APK)"}
              </a>
            </div>
          </div>

          {/* Right Sign-In / Sign-Up Card */}
          <form
            onSubmit={submit}
            className="lg:col-span-5 w-full bg-surface text-ink p-7 sm:p-8 rounded-3xl border border-line shadow-card space-y-4"
          >
            <BrandHeader
              subtitle={
                mode === "forgot"
                  ? isBn
                    ? "পাসওয়ার্ড রিসেট অনুরোধ"
                    : "Password Reset Request"
                  : mode === "signup"
                  ? isBn
                    ? "ফ্রি গবেষক অ্যাকাউন্ট খুলুন"
                    : "Create your scholar account"
                  : isAdminEntry
                  ? isBn
                    ? "অ্যাডমিন ও মেন্টর পোর্টালে সাইন ইন"
                    : "Sign in to Admin & Mentor Portal"
                  : isBn
                  ? "ওয়েব অ্যাপ ও স্টাডি সার্কেলে সাইন ইন"
                  : "Sign in to your study workspace"
              }
            />

            {mode !== "forgot" && (
              <div className="grid grid-cols-2 gap-1 bg-surface-2 p-1 rounded-full text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => {
                    setMode("signin");
                    setErr(null);
                  }}
                  className={`py-2 rounded-full transition cursor-pointer ${
                    mode === "signin" ? "bg-surface text-ink shadow-card" : "text-muted"
                  }`}
                >
                  {isBn ? "সাইন ইন" : "Sign In"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode("signup");
                    setErr(null);
                  }}
                  className={`py-2 rounded-full transition cursor-pointer ${
                    mode === "signup" ? "bg-surface text-ink shadow-card" : "text-muted"
                  }`}
                >
                  {isBn ? "নতুন অ্যাকাউন্ট" : "Create Account"}
                </button>
              </div>
            )}

            {mode === "signup" && (
              <>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-ink">
                    {isBn ? "পূর্ণ নাম" : "Full Name"}
                  </label>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={isBn ? "আপনার নাম" : "Your name"}
                    className={inputCls}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-ink">
                    {isBn ? "বিভাগ / প্রতিষ্ঠান" : "Department / Institution"}
                  </label>
                  <input
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    placeholder={isBn ? "যেমন: সমাজবিজ্ঞান, ঢাবি" : "e.g. Sociology, DU"}
                    className={inputCls}
                  />
                </div>
              </>
            )}

            <div className="space-y-1">
              <label className="text-xs font-semibold text-ink">
                {isBn ? "ইমেইল" : "Email"}
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={inputCls}
                autoComplete="email"
              />
            </div>

            {mode === "forgot" ? (
              <div className="space-y-1">
                <label className="text-xs font-semibold text-ink">
                  {isBn ? "যোগাযোগের নম্বর / নোট" : "Phone / Contact Note"}
                </label>
                <input
                  value={contactNote}
                  onChange={(e) => setContactNote(e.target.value)}
                  placeholder="WhatsApp / Phone"
                  className={inputCls}
                />
              </div>
            ) : (
              <div className="space-y-1">
                <div className="flex justify-between items-center">
                  <label className="text-xs font-semibold text-ink">
                    {isBn ? "পাসওয়ার্ড" : "Password"}
                  </label>
                  {mode === "signin" && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode("forgot");
                        setErr(null);
                        setResetSentMsg(null);
                      }}
                      className="text-[11px] text-brand font-semibold underline cursor-pointer"
                    >
                      {isBn ? "পাসওয়ার্ড ভুলে গেছেন?" : "Forgot password?"}
                    </button>
                  )}
                </div>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={isBn ? "কমপক্ষে ৬ অক্ষর" : "At least 6 characters"}
                  className={inputCls}
                  autoComplete={mode === "signup" ? "new-password" : "current-password"}
                />
              </div>
            )}

            {err && <p className="text-xs text-danger bg-danger/10 px-3 py-2 rounded-xl">{err}</p>}
            {resetSentMsg && (
              <p className="text-xs text-brand bg-brand-soft px-3 py-2 rounded-xl">{resetSentMsg}</p>
            )}

            <Btn type="submit" busy={busy} className="w-full py-2.5 text-sm justify-center">
              {mode === "forgot"
                ? isBn
                  ? "রিসেট অনুরোধ পাঠান"
                  : "Send Reset Request"
                : mode === "signup"
                ? isBn
                  ? "অ্যাকাউন্ট খুলুন ও প্রবেশ করুন"
                  : "Create Account & Enter"
                : isBn
                ? "প্রবেশ করুন"
                : "Sign In"}
            </Btn>

            {mode === "forgot" && (
              <button
                type="button"
                onClick={() => {
                  setMode("signin");
                  setErr(null);
                  setResetSentMsg(null);
                }}
                className="block mx-auto text-xs text-muted underline cursor-pointer"
              >
                {isBn ? "← সাইন ইনে ফিরে যান" : "← Back to Sign In"}
              </button>
            )}

            <p className="text-[11px] text-muted text-center">
              {isBn
                ? "অ্যান্ড্রয়েড অ্যাপ ও ওয়েবে একই ইমেইল-পাসওয়ার্ড দিয়ে লগইন করুন।"
                : "Use the same email and password across Android and Web."}
            </p>

            {cfg.source === "browser" && (
              <button
                type="button"
                onClick={() => {
                  clearBrowserServerConfig();
                  onReconfigure();
                }}
                className="block mx-auto text-[11px] text-muted underline cursor-pointer"
              >
                {isBn ? "সার্ভার সংযোগ পরিবর্তন করুন" : "Change server connection"}
              </button>
            )}

            <div className="pt-2 border-t border-line flex flex-wrap justify-center gap-3 text-[11px] text-muted">
              <a href="/admin" className="underline hover:text-ink">
                {isBn ? "অ্যাডমিন পোর্টাল" : "Admin Portal"}
              </a>
              <a href="/verify" className="underline hover:text-ink">
                {isBn ? "সার্টিফিকেট যাচাই" : "Verify Certificate"}
              </a>
              <a href="/privacy" className="underline hover:text-ink">
                {isBn ? "গোপনীয়তা নীতি" : "Privacy"}
              </a>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

function ServerSetup({ onSaved }: { onSaved: () => void }) {
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  const [err, setErr] = useState<string | null>(null);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^https:\/\/.+/.test(url.trim())) {
      setErr("Enter a valid Server URL starting with https://");
      return;
    }
    if (key.trim().length < 20) {
      setErr("Enter a valid public key.");
      return;
    }
    saveBrowserServerConfig(url, key);
    onSaved();
  };

  return (
    <FullScreen>
      <form
        onSubmit={save}
        className="w-full max-w-md bg-surface text-ink p-8 rounded-card border border-line shadow-card space-y-4"
      >
        <BrandHeader subtitle="First-time Server Connection Setup" />
        <p className="text-xs text-ink bg-gold-soft border border-gold/25 rounded-xl px-3 py-2">
          Server environment variables are not configured yet. Enter your Server URL and Public Key once (stored locally in this browser).
        </p>
        <div className="space-y-1">
          <label className="text-xs font-semibold text-ink">Server URL</label>
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://xxxx.example.co"
            className={inputCls}
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-semibold text-ink">Server Public Key</label>
          <textarea
            value={key}
            onChange={(e) => setKey(e.target.value)}
            rows={3}
            className={`${inputCls} font-mono text-xs`}
          />
        </div>
        {err && <p className="text-xs text-danger">{err}</p>}
        <Btn type="submit" className="w-full py-2.5 text-sm justify-center">
          Save & Continue
        </Btn>
      </form>
    </FullScreen>
  );
}
