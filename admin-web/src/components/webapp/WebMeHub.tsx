"use client";

import React, { useEffect, useState } from "react";
import {
  ArrowLeft,
  Award,
  Globe,
  LogOut,
  Moon,
  PenTool,
  Settings,
  ShieldCheck,
  Smartphone,
  Sun,
  UserCheck,
  Users,
  Wallet,
} from "lucide-react";
import { LATEST_APK_URL, ROLE_LABELS } from "@/lib/server";
import { useThemePref } from "@/lib/theme";
import type {
  AppLang,
  ReaderPaper,
  WebWorkspaceSnapshot,
} from "@/lib/webappData";
import { ListRow, PageHeader, Pill, SectionCard, SegmentedPills } from "@/components/ui";
import WebPublishAndWallet from "@/components/webapp/WebPublishAndWallet";
import WebDirectoryAndSettings from "@/components/webapp/WebDirectoryAndSettings";

export type MeSubView =
  | "hub"
  | "writing"
  | "leaderboard"
  | "wallet"
  | "directory"
  | "profile"
  | "settings";

interface Props {
  lang: AppLang;
  onChangeLang: (l: AppLang) => void;
  paper: ReaderPaper;
  onChangePaper: (p: ReaderPaper) => void;
  fontSize: number;
  onChangeFontSize: (s: number) => void;
  snapshot: WebWorkspaceSnapshot;
  activeCircleId: string;
  onSelectCircleId: (id: string) => void;
  selectedChapterNo: number;
  onSelectChapterNo: (no: number) => void;
  initialSubView?: MeSubView;
  canOpenAdmin?: boolean;
  onSwitchToAdminPortal?: () => void;
  notify: (msg: string, tone?: "ok" | "err") => void;
  onRefresh: () => void;
  onSignOut: () => void;
}

export default function WebMeHub({
  lang,
  onChangeLang,
  paper,
  onChangePaper,
  fontSize,
  onChangeFontSize,
  snapshot,
  activeCircleId,
  onSelectCircleId,
  selectedChapterNo,
  onSelectChapterNo,
  initialSubView = "hub",
  canOpenAdmin = false,
  onSwitchToAdminPortal,
  notify,
  onRefresh,
  onSignOut,
}: Props) {
  const [subView, setSubView] = useState<MeSubView>(initialSubView);
  useEffect(() => {
    setSubView(initialSubView);
  }, [initialSubView]);

  const { pref: themePref, setPref: setThemePref, isDark } = useThemePref();
  const isBn = lang === "bn";
  const me = snapshot.meProfile;
  const roleInfo = ROLE_LABELS[me.role || me.baseRole] ?? ROLE_LABELS.member;

  if (subView !== "hub") {
    const titles: Record<Exclude<MeSubView, "hub">, string> = {
      writing: isBn ? "গবেষণা ও লেখালেখি স্টুডিও" : "Research & Writing Studio",
      leaderboard: isBn ? "লিডারবোর্ড ও সার্টিফিকেট" : "Leaderboard & Certificates",
      wallet: isBn ? "ক্রেডিট ওয়ালেট ও বই অর্ডার" : "Credit Wallet & Book Orders",
      directory: isBn ? "সদস্য ডিরেক্টরি ও বার্তা" : "Member Directory & Inbox",
      profile: isBn ? "আমার প্রোফাইল" : "Edit My Profile",
      settings: isBn ? "সেটিংস ও নিরাপত্তা" : "Settings & Security",
    };

    return (
      <div className="max-w-5xl mx-auto space-y-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setSubView("hub")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-surface border border-line text-xs font-semibold text-ink hover:bg-surface-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {isBn ? "আমি" : "Me"}
          </button>
          <h1 className="text-lg font-semibold text-ink">{titles[subView]}</h1>
        </div>

        {(subView === "writing" || subView === "leaderboard" || subView === "wallet") && (
          <WebPublishAndWallet
            myProfile={me}
            profiles={snapshot.profiles}
            customization={snapshot.customization}
            books={snapshot.books}
            circles={snapshot.circles}
            activeCircleId={activeCircleId}
            onSelectCircleId={onSelectCircleId}
            selectedChapterNo={selectedChapterNo}
            onSelectChapterNo={onSelectChapterNo}
            myProgress={snapshot.myProgress}
            walletTxs={snapshot.walletTxs}
            bookOrders={snapshot.bookOrders}
            notify={notify}
            onRefresh={onRefresh}
            initialSubTab={subView}
            hideSubNav
          />
        )}

        {(subView === "directory" || subView === "profile" || subView === "settings") && (
          <WebDirectoryAndSettings
            lang={lang}
            onChangeLang={onChangeLang}
            paper={paper}
            onChangePaper={onChangePaper}
            fontSize={fontSize}
            onChangeFontSize={onChangeFontSize}
            myProfile={me}
            profiles={snapshot.profiles}
            messages={snapshot.messages}
            initialSubTab={subView}
            hideSubNav
            notify={notify}
            onRefresh={onRefresh}
            onSignOut={onSignOut}
          />
        )}
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <PageHeader
        title={isBn ? "আমি" : "Me"}
        subtitle={isBn ? "প্রোফাইল, গবেষণা ও সেটিংস" : "Your profile, research studio & preferences"}
      />

      {/* Profile Summary Card */}
      <SectionCard>
        <div className="flex flex-wrap items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-brand-soft text-brand font-bold text-xl flex items-center justify-center shrink-0">
            {(me.name || "S").slice(0, 1).toUpperCase()}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold text-ink truncate">{me.name}</h2>
              <Pill tone="emerald">{isBn ? roleInfo.bn : roleInfo.en}</Pill>
            </div>
            <p className="text-xs text-muted mt-0.5 truncate">
              {me.department}
              {me.institution ? ` · ${me.institution}` : ""}
            </p>
            <div className="flex flex-wrap items-center gap-4 mt-2 text-xs text-muted">
              <span>
                <strong className="text-ink">{me.points}</strong> {isBn ? "পয়েন্ট" : "pts"}
              </span>
              <span>
                <strong className="text-ink">{me.streakDays}d</strong> {isBn ? "স্ট্রিক" : "streak"}
              </span>
              <span>
                <strong className="text-ink">৳{me.walletBalance.toFixed(0)}</strong>{" "}
                {isBn ? "ওয়ালেট" : "wallet"}
              </span>
            </div>
          </div>
        </div>
      </SectionCard>

      {/* Theme & Language Quick Controls */}
      <SectionCard
        title={isBn ? "অ্যাপিয়ারেন্স ও ভাষা" : "Appearance & Language"}
        subtitle={
          isBn
            ? "লাইট/ডার্ক মোড ও পছন্দের ভাষা নির্বাচন করুন"
            : "Switch between Light/Dark mode and interface language"
        }
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-muted flex items-center gap-1.5">
              {isDark ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
              {isBn ? "থিম মোড" : "Theme"}
            </span>
            <SegmentedPills
              size="sm"
              value={themePref}
              onChange={setThemePref}
              options={[
                { key: "light", label: isBn ? "লাইট" : "Light" },
                { key: "dark", label: isBn ? "ডার্ক" : "Dark" },
                { key: "system", label: isBn ? "সিস্টেম" : "System" },
              ]}
            />
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-muted flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5" />
              {isBn ? "ভাষা" : "Language"}
            </span>
            <SegmentedPills
              size="sm"
              value={lang}
              onChange={onChangeLang}
              options={[
                { key: "en", label: "English" },
                { key: "bn", label: "বাংলা" },
              ]}
            />
          </div>
        </div>
      </SectionCard>

      {/* Primary Workspace Destinations */}
      <SectionCard padded={false}>
        <div className="divide-y divide-line">
          <ListRow
            icon={PenTool}
            title={isBn ? "গবেষণা স্টুডিও ও প্রকাশনা" : "Research & Writing Studio"}
            subtitle={isBn ? "AI কোচ, সহ-লেখক দল ও প্রবন্ধ জমা" : "AI coach, co-author drafts & submissions"}
            onClick={() => setSubView("writing")}
          />
          <ListRow
            icon={Award}
            title={isBn ? "লিডারবোর্ড ও সার্টিফিকেট" : "Leaderboard & Certificates"}
            subtitle={isBn ? "ব্যাচ পডিয়াম ও অর্জিত সনদ" : "Cohort standings & verified certificates"}
            onClick={() => setSubView("leaderboard")}
          />
          <ListRow
            icon={Wallet}
            title={isBn ? "ক্রেডিট ওয়ালেট ও বই অর্ডার" : "Credit Wallet & Book Orders"}
            subtitle={isBn ? `ব্যালেন্স ৳${me.walletBalance.toFixed(0)} ও প্রিন্ট কপি অর্ডার` : `Balance ৳${me.walletBalance.toFixed(0)} & hardcopy orders`}
            onClick={() => setSubView("wallet")}
          />
          <ListRow
            icon={Users}
            title={isBn ? "সদস্য ডিরেক্টরি ও বার্তা" : "Member Directory & Inbox"}
            subtitle={isBn ? "সহ-গবেষক ও মেন্টর খুঁজুন" : "Find peers, mentors & direct messages"}
            onClick={() => setSubView("directory")}
          />
          <ListRow
            icon={UserCheck}
            title={isBn ? "একাডেমিক প্রোফাইল সম্পাদনা" : "Edit Academic Profile"}
            subtitle={isBn ? "নাম, বিভাগ, প্রতিষ্ঠান ও দৈনিক লক্ষ্য" : "Name, department, institution & daily goal"}
            onClick={() => setSubView("profile")}
          />
          <ListRow
            icon={Settings}
            title={isBn ? "সেটিংস, পাসওয়ার্ড ও নীতিমালা" : "Settings, Password & Policies"}
            subtitle={isBn ? "রিডার ফন্ট, পেপার থিম ও অ্যাকাউন্ট নিরাপত্তা" : "Reader defaults, password & account control"}
            onClick={() => setSubView("settings")}
          />
        </div>
      </SectionCard>

      {/* Mentor/Admin Switcher, Mobile App & Sign Out */}
      <SectionCard padded={false}>
        <div className="divide-y divide-line">
          {canOpenAdmin && onSwitchToAdminPortal && (
            <ListRow
              icon={ShieldCheck}
              title={isBn ? "অ্যাডমিন ও মেন্টর ম্যানেজ মোড" : "Manage Mode (Admin & Mentor Portal)"}
              subtitle={isBn ? "বই প্রকাশ, ইউজার রোল ও মূল্যায়ন কিউ" : "Content studio, user roles & grading queue"}
              onClick={onSwitchToAdminPortal}
            />
          )}
          <a href={LATEST_APK_URL} target="_blank" rel="noreferrer" className="block">
            <ListRow
              icon={Smartphone}
              title={isBn ? "অ্যান্ড্রয়েড অ্যাপ ডাউনলোড (APK)" : "Download Android App (APK)"}
              subtitle={isBn ? "একই অ্যাকাউন্টে অফলাইন ও সিঙ্ক সুবিধা" : "Real-time sync & offline study on Android"}
            />
          </a>
          <ListRow
            icon={LogOut}
            danger
            title={isBn ? "সাইন আউট" : "Sign Out"}
            onClick={onSignOut}
          />
        </div>
      </SectionCard>
    </div>
  );
}
