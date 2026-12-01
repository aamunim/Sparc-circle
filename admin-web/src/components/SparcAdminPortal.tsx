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
  Palette,
  ShieldCheck,
  Sparkles,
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
import { Btn, inputCls, Loading } from "@/components/ui";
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
}

const TABS: { key: TabKey; label: string; icon: React.ElementType; access: PortalAccess[] }[] = [
  { key: "overview", label: "সারসংক্ষেপ", icon: Award, access: ["admin", "sparc_rep", "supervisor"] },
  { key: "grading", label: "মেন্টর মূল্যায়ন কিউ", icon: CheckCircle2, access: ["admin", "supervisor"] },
  { key: "circles", label: "স্টাডি সার্কেল", icon: Users, access: ["admin", "sparc_rep", "supervisor"] },
  { key: "users", label: "ইউজার ও রোল", icon: UserCog, access: ["admin"] },
  { key: "library", label: "লাইব্রেরি স্টুডিও", icon: BookOpen, access: ["admin", "sparc_rep"] },
  { key: "wallet_orders", label: "ওয়ালেট ও বই অর্ডার", icon: CreditCard, access: ["admin", "sparc_rep"] },
  { key: "brand", label: "ব্র্যান্ড ও নোটিশ", icon: Palette, access: ["admin"] },
  { key: "api_vault", label: "API ও ইন্টিগ্রেশন", icon: KeyRound, access: ["admin"] },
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
        {toast.msg}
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
          <p className="text-sm text-red-700">{meError}</p>
          <Btn variant="ghost" onClick={signOut}>সাইন আউট</Btn>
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

  // Signed-in Admin / Mentor / SPARC Rep Portal Workspace
  const visibleTabs = TABS.filter((t) => t.access.includes(me.access));
  const current = visibleTabs.find((t) => t.key === activeTab) ? activeTab : "overview";
  const tabProps: TabProps = { me, notify };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8F7F4] text-slate-900">
      <header className="bg-[#0F5132] text-white sticky top-0 z-20 shadow">
        <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-6 h-6 text-amber-300" />
              <h1 className="text-lg font-bold tracking-tight">SPARC Study Circle — অ্যাডমিন ও মেন্টর পোর্টাল</h1>
            </div>
            <p className="text-[11px] text-emerald-100 mt-0.5 flex items-center gap-1.5">
              <span className={`inline-block w-2 h-2 rounded-full ${liveConnected ? "bg-emerald-300 animate-pulse" : "bg-amber-300"}`} />
              {liveConnected ? "লাইভ রিয়েল-টাইম সিঙ্ক সক্রিয়" : "সার্ভারে সংযুক্ত"} • {me.name} • {ACCESS_LABELS[me.access]}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setWorkspace("student")}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-emerald-50 text-[#0F5132] text-xs font-extrabold shadow-xs cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5" /> স্টাডি ওয়েব অ্যাপ ভিউ ⇄
            </button>
            <a
              href={LATEST_APK_URL}
              target="_blank"
              rel="noreferrer"
              className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold"
            >
              📱 সর্বশেষ APK
            </a>
            <button
              onClick={signOut}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-950/50 hover:bg-emerald-950 text-xs font-semibold cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" /> সাইন আউট
            </button>
          </div>
        </div>
        <nav className="max-w-7xl mx-auto px-4 flex gap-1 overflow-x-auto">
          {visibleTabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-t-lg text-sm whitespace-nowrap transition cursor-pointer ${
                  current === tab.key
                    ? "bg-[#F8F7F4] text-[#0F5132] font-semibold"
                    : "text-emerald-100 hover:bg-emerald-800/50"
                }`}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
              </button>
            );
          })}
        </nav>
      </header>

      {toastBanner}

      <main className="max-w-7xl mx-auto w-full px-4 py-6 flex-1">
        {current === "overview" && <OverviewTab key={`overview-${liveRefreshTick}`} {...tabProps} />}
        {current === "grading" && <MentorQueueTab key={`grading-${liveRefreshTick}`} {...tabProps} />}
        {current === "circles" && <CirclesTab key={`circles-${liveRefreshTick}`} {...tabProps} />}
        {current === "users" && <UsersTab {...tabProps} />}
        {current === "library" && <LibraryTab {...tabProps} />}
        {current === "wallet_orders" && <WalletOrdersTab key={`wallet-${liveRefreshTick}`} {...tabProps} />}
        {current === "brand" && <BrandTab {...tabProps} />}
        {current === "api_vault" && <ApiVaultTab {...tabProps} />}
      </main>

      <footer className="text-center text-[11px] text-slate-500 py-4 space-x-3">
        <span>SPARC Study Circle • বই পড়তে পড়তে লেখা শেখা</span>
        <span>•</span>
        <a href="/verify" className="underline hover:text-slate-800">সার্টিফিকেট যাচাই</a>
        <span>•</span>
        <a href="/privacy" className="underline hover:text-slate-800">গোপনীয়তা নীতি</a>
        <span>•</span>
        <a href="/delete-account" className="underline hover:text-slate-800">অ্যাকাউন্ট মুছুন</a>
      </footer>
    </div>
  );
}

function FullScreen({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen flex items-center justify-center bg-[#F8F7F4] p-4">{children}</div>;
}

function BrandHeader({ subtitle }: { subtitle: string }) {
  return (
    <div className="text-center mb-5">
      <div className="mx-auto w-14 h-14 rounded-2xl bg-[#0F5132] flex items-center justify-center shadow">
        <BookOpen className="w-8 h-8 text-amber-300" />
      </div>
      <h1 className="text-xl font-bold mt-3">SPARC Study Circle</h1>
      <p className="text-xs text-slate-600 mt-0.5">{subtitle}</p>
    </div>
  );
}

function LoginScreen({
  isAdminEntry,
  onEnterGuestPreview,
  onReconfigure,
}: {
  isAdminEntry: boolean;
  onEnterGuestPreview: () => void;
  onReconfigure: () => void;
}) {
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
          "✓ আপনার পাসওয়ার্ড রিসেট অনুরোধ অ্যাডমিন কিউতে জমা হয়েছে। অ্যাডমিন নতুন পাসওয়ার্ড সেট করে জানাবেন।"
        );
        return;
      }

      if (mode === "signup") {
        if (password.length < 6) {
          throw new Error("পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।");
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
    <div className="min-h-screen bg-[#F8F7F4] flex items-center justify-center p-4 py-8">
      <div className="max-w-5xl w-full grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        {/* Left Academic Showcase Hero */}
        <div className="lg:col-span-7 bg-gradient-to-br from-[#0F5132] via-emerald-800 to-teal-950 text-white rounded-3xl p-7 sm:p-9 shadow-md space-y-5">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-400/20 text-amber-300 border border-amber-300/30">
            <Sparkles className="w-3.5 h-3.5" /> ওয়েব অ্যাপ + মোবাইল সিঙ্ক সংস্করণ
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold leading-snug">
            বই পড়তে পড়তে গবেষণা ও একাডেমিক লেখা শিখুন — যেকোনো ব্রাউজারে!
          </h1>
          <p className="text-sm text-emerald-100 leading-relaxed">
            ল্যাপটপ, পিসি, আইফোন বা অ্যান্ড্রয়েড — যেকোনো ডিভাইস থেকে সরাসরি বই পড়ুন, শব্দে-শব্দে Read-Along অডিও শুনুন, স্টাডি সার্কেলে বিতর্ক করুন এবং স্প্লিট-স্ক্রিন রাইটিং স্টুডিওতে নিজের গবেষণাপত্র তৈরি করুন।
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3.5 rounded-2xl bg-white/10 border border-white/15 space-y-1">
              <p className="font-bold text-amber-300">🖥️ স্প্লিট-স্ক্রিন স্টাডি ডেস্ক</p>
              <p className="text-emerald-100">বাম পাশে বই/PDF পড়ুন আর ডান পাশে একইসাথে গবেষণা খসড়া লিখুন।</p>
            </div>
            <div className="p-3.5 rounded-2xl bg-white/10 border border-white/15 space-y-1">
              <p className="font-bold text-amber-300">🎧 Read-Along ও AI কোচ</p>
              <p className="text-emerald-100">অডিও সিঙ্ক হাইলাইটিং, অধ্যায়ভিত্তিক কুইজ ও AI রাইটিং ফিডব্যাক।</p>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 pt-1">
            <button
              type="button"
              onClick={onEnterGuestPreview}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-xs sm:text-sm shadow transition cursor-pointer"
            >
              <Eye className="w-4 h-4" /> সাইন-ইন ছাড়াই ১ম অধ্যায় ফ্রি প্রিভিউ দেখুন
            </button>
            <a
              href={LATEST_APK_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 px-4 py-3 rounded-xl bg-white/15 hover:bg-white/25 text-white font-bold text-xs sm:text-sm border border-white/20 transition"
            >
              📱 অ্যান্ড্রয়েড অ্যাপ (APK)
            </a>
          </div>
        </div>

        {/* Right Sign-In / Sign-Up Card */}
        <form
          onSubmit={submit}
          className="lg:col-span-5 w-full bg-white p-7 sm:p-8 rounded-3xl border border-slate-200 shadow-sm space-y-4"
        >
          <BrandHeader
            subtitle={
              mode === "forgot"
                ? "পাসওয়ার্ড রিসেট অনুরোধ"
                : mode === "signup"
                ? "ফ্রি গবেষক অ্যাকাউন্ট খুলুন"
                : isAdminEntry
                ? "অ্যাডমিন ও মেন্টর পোর্টালে সাইন ইন"
                : "ওয়েব অ্যাপ ও স্টাডি সার্কেলে সাইন ইন করুন"
            }
          />

          {mode !== "forgot" && (
            <div className="grid grid-cols-2 gap-1 bg-slate-100 p-1 rounded-xl text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setMode("signin");
                  setErr(null);
                }}
                className={`py-2 rounded-lg transition cursor-pointer ${
                  mode === "signin" ? "bg-white text-[#0F5132] shadow-sm font-bold" : "text-slate-600"
                }`}
              >
                সাইন ইন
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("signup");
                  setErr(null);
                }}
                className={`py-2 rounded-lg transition cursor-pointer ${
                  mode === "signup" ? "bg-white text-[#0F5132] shadow-sm font-bold" : "text-slate-600"
                }`}
              >
                নতুন অ্যাকাউন্ট
              </button>
            </div>
          )}

          {mode === "signup" && (
            <>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">পূর্ণ নাম</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="আপনার নাম"
                  className={inputCls}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">বিভাগ / প্রতিষ্ঠান</label>
                <input
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  placeholder="যেমন: সমাজবিজ্ঞান, ঢাবি"
                  className={inputCls}
                />
              </div>
            </>
          )}

          <div className="space-y-1">
            <label className="text-xs font-semibold text-slate-700">ইমেইল</label>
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
              <label className="text-xs font-semibold text-slate-700">
                যোগাযোগের নম্বর / নোট (যাতে অ্যাডমিন জানাতে পারেন)
              </label>
              <input
                value={contactNote}
                onChange={(e) => setContactNote(e.target.value)}
                placeholder="যেমন: WhatsApp 017XXXXXXXX"
                className={inputCls}
              />
            </div>
          ) : (
            <div className="space-y-1">
              <div className="flex justify-between items-center">
                <label className="text-xs font-semibold text-slate-700">পাসওয়ার্ড</label>
                {mode === "signin" && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode("forgot");
                      setErr(null);
                      setResetSentMsg(null);
                    }}
                    className="text-[11px] text-[#0F5132] font-semibold underline cursor-pointer"
                  >
                    পাসওয়ার্ড ভুলে গেছেন?
                  </button>
                )}
              </div>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="কমপক্ষে ৬ অক্ষর"
                className={inputCls}
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
              />
            </div>
          )}

          {err && <p className="text-xs text-red-700 bg-red-50 px-3 py-2 rounded-lg">{err}</p>}
          {resetSentMsg && (
            <p className="text-xs text-emerald-900 bg-emerald-50 px-3 py-2 rounded-lg">{resetSentMsg}</p>
          )}

          <Btn type="submit" busy={busy} className="w-full py-2.5 text-sm justify-center">
            {mode === "forgot"
              ? "রিসেট অনুরোধ পাঠান"
              : mode === "signup"
              ? "অ্যাকাউন্ট খুলুন ও ওয়েব অ্যাপে প্রবেশ করুন"
              : "ওয়েব অ্যাপে প্রবেশ করুন"}
          </Btn>

          {mode === "forgot" && (
            <button
              type="button"
              onClick={() => {
                setMode("signin");
                setErr(null);
                setResetSentMsg(null);
              }}
              className="block mx-auto text-xs text-slate-600 underline cursor-pointer"
            >
              ← সাইন ইনে ফিরে যান
            </button>
          )}

          <p className="text-[11px] text-slate-500 text-center">
            অ্যান্ড্রয়েড অ্যাপে যে ইমেইল ও পাসওয়ার্ড ব্যবহার করেছেন, সেটি দিয়েই ওয়েবে লগইন করুন।
          </p>

          {cfg.source === "browser" && (
            <button
              type="button"
              onClick={() => {
                clearBrowserServerConfig();
                onReconfigure();
              }}
              className="block mx-auto text-[11px] text-slate-500 underline cursor-pointer"
            >
              সার্ভার সংযোগ পরিবর্তন করুন
            </button>
          )}

          <div className="pt-2 border-t border-slate-100 flex flex-wrap justify-center gap-3 text-[11px] text-slate-500">
            <a href="/admin" className="underline hover:text-slate-800">অ্যাডমিন পোর্টাল</a>
            <a href="/verify" className="underline hover:text-slate-800">সার্টিফিকেট যাচাই</a>
            <a href="/privacy" className="underline hover:text-slate-800">গোপনীয়তা নীতি</a>
          </div>
        </form>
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
      setErr("সঠিক সার্ভার URL দিন (https:// দিয়ে শুরু)।");
      return;
    }
    if (key.trim().length < 20) {
      setErr("সঠিক পাবলিক কী দিন।");
      return;
    }
    saveBrowserServerConfig(url, key);
    onSaved();
  };

  return (
    <FullScreen>
      <form
        onSubmit={save}
        className="w-full max-w-md bg-white p-8 rounded-2xl border border-slate-200 shadow-sm space-y-4"
      >
        <BrandHeader subtitle="প্রথমবার: সার্ভার সংযোগ সেটআপ" />
        <p className="text-xs text-slate-600 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          হোস্টিং-এ সার্ভার সেটিং এখনো যোগ করা হয়নি। সার্ভার URL ও পাবলিক কী একবার দিন — এটি শুধু এই ব্রাউজারে সংরক্ষিত থাকবে।
        </p>
        <div className="space-y-1">
          <label className="text-xs font-semibold text-slate-700">সার্ভার URL</label>
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://xxxx.example.co"
            className={inputCls}
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-semibold text-slate-700">সার্ভার পাবলিক কী</label>
          <textarea
            value={key}
            onChange={(e) => setKey(e.target.value)}
            rows={3}
            className={`${inputCls} font-mono text-xs`}
          />
        </div>
        {err && <p className="text-xs text-red-700">{err}</p>}
        <Btn type="submit" className="w-full py-2.5 text-sm justify-center">
          সংরক্ষণ ও এগিয়ে যান
        </Btn>
      </form>
    </FullScreen>
  );
}
