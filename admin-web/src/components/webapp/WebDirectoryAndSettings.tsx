"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  BookOpenCheck,
  Copy,
  KeyRound,
  LogOut,
  Mail,
  Send,
  Settings,
  Trash2,
  UserCheck,
  Users,
} from "lucide-react";
import { friendlyError, ROLE_LABELS, server, shortDate } from "@/lib/server";
import { useThemePref } from "@/lib/theme";
import type {
  AppLang,
  ReaderPaper,
  WebMessage,
  WebProfile,
} from "@/lib/webappData";
import { Btn, Card, Empty, Pill, inputCls, SegmentedPills } from "@/components/ui";

interface Props {
  lang: AppLang;
  onChangeLang: (l: AppLang) => void;
  paper: ReaderPaper;
  onChangePaper: (p: ReaderPaper) => void;
  fontSize: number;
  onChangeFontSize: (s: number) => void;
  myProfile: WebProfile;
  profiles: WebProfile[];
  messages: WebMessage[];
  initialSubTab?: "directory" | "profile" | "settings";
  hideSubNav?: boolean;
  notify: (msg: string, tone?: "ok" | "err") => void;
  onRefresh: () => void;
  onSignOut: () => void;
}

export default function WebDirectoryAndSettings({
  lang,
  onChangeLang,
  paper,
  onChangePaper,
  fontSize,
  onChangeFontSize,
  myProfile,
  profiles,
  messages,
  initialSubTab = "directory",
  hideSubNav = false,
  notify,
  onRefresh,
  onSignOut,
}: Props) {
  const [subTab, setSubTab] = useState<"directory" | "profile" | "settings">(initialSubTab);
  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);
  const { pref: themePref, setPref: setThemePref } = useThemePref();

  // Directory & Messaging
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | "mentor" | "researcher">("all");
  const [chatPeerId, setChatPeerId] = useState<string>(
    profiles.find((p) => p.id !== myProfile.id)?.id ?? ""
  );
  const [msgText, setMsgText] = useState("");
  const [sendingMsg, setSendingMsg] = useState(false);

  // Profile Editor
  const [name, setName] = useState(myProfile.name);
  const [department, setDepartment] = useState(myProfile.department);
  const [institution, setInstitution] = useState(myProfile.institution);
  const [bio, setBio] = useState(myProfile.bio);
  const [goalMin, setGoalMin] = useState(myProfile.dailyGoalMinutes);
  const [skillsRaw, setSkillsRaw] = useState(myProfile.skills.join(", "));
  const [interestsRaw, setInterestsRaw] = useState(myProfile.researchInterests.join(", "));
  const [savingProfile, setSavingProfile] = useState(false);

  // Password & Account Deletion
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [changingPass, setChangingPass] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deletingAcc, setDeletingAcc] = useState(false);

  const filteredProfiles = useMemo(() => {
    return profiles.filter((p) => {
      if (roleFilter === "mentor" && p.baseRole !== "supervisor" && p.baseRole !== "admin") {
        return false;
      }
      if (roleFilter === "researcher" && (p.baseRole === "supervisor" || p.baseRole === "admin")) {
        return false;
      }
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        p.name.toLowerCase().includes(q) ||
        p.department.toLowerCase().includes(q) ||
        p.skills.some((s) => s.toLowerCase().includes(q)) ||
        p.researchInterests.some((r) => r.toLowerCase().includes(q))
      );
    });
  }, [profiles, roleFilter, search]);

  const peerConversation = useMemo(() => {
    if (!chatPeerId) return messages.slice(0, 20);
    return messages
      .filter(
        (m) =>
          (m.senderId === myProfile.id && m.receiverId === chatPeerId) ||
          (m.senderId === chatPeerId && m.receiverId === myProfile.id)
      )
      .slice()
      .reverse();
  }, [messages, chatPeerId, myProfile.id]);

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatPeerId || !msgText.trim()) return;
    setSendingMsg(true);
    try {
      const { error } = await server().from("member_messages").insert({
        sender_id: myProfile.id,
        receiver_id: chatPeerId,
        body: msgText.trim(),
      });
      if (error) throw error;
      setMsgText("");
      notify("✉️ বার্তা পাঠানো হয়েছে!", "ok");
      onRefresh();
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setSendingMsg(false);
    }
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const skills = skillsRaw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const interests = interestsRaw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const { error } = await server()
        .from("profiles")
        .update({
          name: name.trim() || myProfile.name,
          department: department.trim() || "একাডেমিক গবেষণা",
          institution: institution.trim(),
          bio: bio.trim(),
          daily_reading_goal_minutes: Math.max(10, goalMin),
          skills,
          research_interests: interests,
        })
        .eq("id", myProfile.id);
      if (error) throw error;
      notify("✓ আপনার প্রোফাইল সার্ভারে আপডেট হয়েছে!", "ok");
      onRefresh();
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setSavingProfile(false);
    }
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      notify("নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।", "err");
      return;
    }
    if (newPassword !== confirmPassword) {
      notify("দুই ঘরের পাসওয়ার্ড মিলছে না।", "err");
      return;
    }
    setChangingPass(true);
    try {
      const { data, error } = await server().functions.invoke("auth-register", {
        body: {
          action: "change_my_password",
          new_password: newPassword,
        },
      });
      if (error) throw error;
      if ((data as { error?: string } | null)?.error) {
        throw new Error(String((data as { error?: string }).error));
      }
      setNewPassword("");
      setConfirmPassword("");
      notify("🔒 আপনার পাসওয়ার্ড সফলভাবে পরিবর্তিত হয়েছে!", "ok");
    } catch (er) {
      notify(friendlyError(er), "err");
    } finally {
      setChangingPass(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirm.trim() !== "DELETE") {
      notify("নিশ্চিত করতে বড় হাতের অক্ষরে DELETE লিখুন।", "err");
      return;
    }
    setDeletingAcc(true);
    try {
      const { error } = await server().rpc("delete_my_account_rpc");
      if (error) throw error;
      notify("আপনার অ্যাকাউন্ট স্থায়ীভাবে মুছে ফেলা হয়েছে।", "ok");
      onSignOut();
    } catch (er) {
      notify(friendlyError(er), "err");
      setDeletingAcc(false);
    }
  };

  return (
    <div className="space-y-5">
      {!hideSubNav && (
        <SegmentedPills
          value={subTab}
          onChange={setSubTab}
          options={[
            { key: "directory", label: lang === "bn" ? "ডিরেক্টরি ও বার্তা" : "Directory & Inbox", icon: Users },
            { key: "profile", label: lang === "bn" ? "আমার প্রোফাইল" : "My Profile", icon: UserCheck },
            { key: "settings", label: lang === "bn" ? "সেটিংস ও পাসওয়ার্ড" : "Settings & Security", icon: Settings },
          ]}
        />
      )}

      {/* =====================================================================
          SUB-TAB 1: RESEARCHER & MENTOR DIRECTORY + DIRECT INBOX
         ===================================================================== */}
      {subTab === "directory" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-7 space-y-4">
            <Card className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="নাম, বিভাগ বা গবেষণার বিষয় দিয়ে খুঁজুন…"
                  className={`${inputCls} max-w-xs`}
                />
                <div className="inline-flex rounded-lg bg-slate-100 p-1 text-xs font-semibold">
                  {(
                    [
                      { k: "all", l: "সবাই" },
                      { k: "mentor", l: "🎓 মেন্টর" },
                      { k: "researcher", l: "📖 গবেষক" },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.k}
                      type="button"
                      onClick={() => setRoleFilter(f.k)}
                      className={`px-2.5 py-1 rounded cursor-pointer ${
                        roleFilter === f.k ? "bg-white text-[#0F5132] font-bold shadow-xs" : "text-slate-600"
                      }`}
                    >
                      {f.l}
                    </button>
                  ))}
                </div>
              </div>

              {filteredProfiles.length === 0 ? (
                <Empty>কোনো সদস্য পাওয়া যায়নি।</Empty>
              ) : (
                <div className="space-y-2.5 max-h-[65vh] overflow-y-auto">
                  {filteredProfiles.map((p) => {
                    const roleInfo = ROLE_LABELS[p.baseRole] ?? ROLE_LABELS.member;
                    return (
                      <div
                        key={p.id}
                        className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-bold text-slate-900">{p.name}</span>
                            <Pill tone={p.baseRole === "supervisor" || p.baseRole === "admin" ? "emerald" : "slate"}>
                              {roleInfo.emoji} {roleInfo.bn}
                            </Pill>
                          </div>
                          <p className="text-xs text-slate-600">
                            {p.department} {p.institution ? `• ${p.institution}` : ""}
                          </p>
                          {p.skills.length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {p.skills.slice(0, 4).map((sk, i) => (
                                <span
                                  key={i}
                                  className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[10px] text-slate-600"
                                >
                                  {sk}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        {p.id !== myProfile.id && (
                          <Btn
                            variant="ghost"
                            onClick={() => setChatPeerId(p.id)}
                            className="shrink-0 text-xs"
                          >
                            <Mail className="w-3.5 h-3.5 mr-1" /> বার্তা
                          </Btn>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>

          {/* Direct Academic Inbox */}
          <div className="lg:col-span-5">
            <Card className="space-y-3">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Mail className="w-4 h-4 text-[#0F5132]" /> সরাসরি একাডেমিক বার্তা (Inbox)
              </h3>
              <select
                value={chatPeerId}
                onChange={(e) => setChatPeerId(e.target.value)}
                className={inputCls}
              >
                <option value="">-- প্রাপক নির্বাচন করুন --</option>
                {profiles
                  .filter((p) => p.id !== myProfile.id)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.department})
                    </option>
                  ))}
              </select>

              <div className="h-64 overflow-y-auto space-y-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
                {peerConversation.length === 0 ? (
                  <p className="text-xs text-slate-500 text-center py-8">
                    সহ-গবেষক বা মেন্টরকে আমন্ত্রণ বা গবেষণা-সংক্রান্ত প্রশ্ন পাঠান।
                  </p>
                ) : (
                  peerConversation.map((m) => {
                    const mine = m.senderId === myProfile.id;
                    return (
                      <div
                        key={m.id}
                        className={`p-2.5 rounded-xl text-xs max-w-[88%] ${
                          mine
                            ? "ml-auto bg-[#0F5132] text-white"
                            : "mr-auto bg-white border border-slate-200 text-slate-800"
                        }`}
                      >
                        <p className="font-bold text-[10px] opacity-80">
                          {mine ? "আমি" : m.senderName} • {shortDate(m.createdAt)}
                        </p>
                        <p className="mt-0.5 leading-relaxed">{m.body}</p>
                      </div>
                    );
                  })
                )}
              </div>

              <form onSubmit={sendMessage} className="flex gap-2">
                <input
                  required
                  value={msgText}
                  onChange={(e) => setMsgText(e.target.value)}
                  placeholder="বার্তা লিখুন…"
                  className={inputCls}
                />
                <Btn type="submit" busy={sendingMsg} disabled={!chatPeerId}>
                  <Send className="w-3.5 h-3.5" />
                </Btn>
              </form>
            </Card>
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-TAB 2: MY PROFILE EDITOR
         ===================================================================== */}
      {subTab === "profile" && (
        <div className="max-w-2xl">
          <Card className="space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">👤 আমার একাডেমিক প্রোফাইল</h2>
                <p className="text-xs text-slate-500">
                  এখানে পরিবর্তন করলে ওয়েব অ্যাপ ও অ্যান্ড্রয়েড অ্যাপ—উভয় জায়গায় তাৎক্ষণিক আপডেট হবে।
                </p>
              </div>
              {myProfile.referralCode && (
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(myProfile.referralCode);
                    notify("রেফারেল কোড কপি হয়েছে!", "ok");
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-100 text-amber-950 text-xs font-bold cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" /> রেফারেল: {myProfile.referralCode}
                </button>
              )}
            </div>

            <form onSubmit={saveProfile} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">পূর্ণ নাম</label>
                  <input required value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">বিভাগ (Department)</label>
                  <input
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className={inputCls}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">বিশ্ববিদ্যালয় / প্রতিষ্ঠান</label>
                  <input
                    value={institution}
                    onChange={(e) => setInstitution(e.target.value)}
                    placeholder="যেমন: ঢাকা বিশ্ববিদ্যালয়"
                    className={inputCls}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">দৈনিক পাঠের লক্ষ্যমাত্রা (মিনিট)</label>
                  <input
                    type="number"
                    min={10}
                    max={300}
                    value={goalMin}
                    onChange={(e) => setGoalMin(Number(e.target.value) || 30)}
                    className={inputCls}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">সংক্ষিপ্ত পরিচিতি (Academic Bio)</label>
                <textarea
                  rows={3}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="আপনার একাডেমিক আগ্রহ ও বর্তমান কাজ সম্পর্কে লিখুন…"
                  className={inputCls}
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">গবেষণা আগ্রহ (কমা দিয়ে লিখুন)</label>
                <input
                  value={interestsRaw}
                  onChange={(e) => setInterestsRaw(e.target.value)}
                  placeholder="যেমন: শিক্ষা সমাজবিজ্ঞান, জননীতি, গুণগত গবেষণা"
                  className={inputCls}
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">দক্ষতা / Skills (কমা দিয়ে লিখুন)</label>
                <input
                  value={skillsRaw}
                  onChange={(e) => setSkillsRaw(e.target.value)}
                  placeholder="যেমন: SPSS, Literature Review, Academic Translation"
                  className={inputCls}
                />
              </div>

              <div className="pt-2">
                <Btn type="submit" busy={savingProfile}>
                  প্রোফাইল সংরক্ষণ করুন
                </Btn>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* =====================================================================
          SUB-TAB 3: SETTINGS, SELF-SERVICE PASSWORD & GUIDELINES
         ===================================================================== */}
      {subTab === "settings" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          <div className="space-y-4">
            <Card className="space-y-4">
              <h3 className="text-sm font-bold text-ink flex items-center gap-1.5">
                <BookOpenCheck className="w-4 h-4 text-brand" />{" "}
                {lang === "bn" ? "থিম, ভাষা ও পাঠ-স্বাচ্ছন্দ্য" : "Theme, Language & Reader"}
              </h3>
              <div className="space-y-2 text-xs">
                <label className="font-semibold text-ink block">
                  {lang === "bn" ? "অ্যাপিয়ারেন্স / ডার্ক মোড" : "Appearance / Theme Mode"}
                </label>
                <SegmentedPills
                  size="sm"
                  value={themePref}
                  onChange={setThemePref}
                  options={[
                    { key: "light", label: lang === "bn" ? "লাইট" : "Light" },
                    { key: "dark", label: lang === "bn" ? "ডার্ক" : "Dark" },
                    { key: "system", label: lang === "bn" ? "সিস্টেম" : "System" },
                  ]}
                />
              </div>
              <div className="space-y-2 text-xs">
                <label className="font-semibold text-ink block">
                  {lang === "bn" ? "ইন্টারফেস ভাষা" : "Interface Language"}
                </label>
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

              <div className="space-y-2 text-xs pt-2">
                <label className="font-semibold text-slate-700 block">ডিফল্ট রিডার পেপার থিম</label>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { k: "white", l: "সাদা পেপার" },
                      { k: "sepia", l: "ওয়ার্ম সেপিয়া" },
                      { k: "mint", l: "সফট মিন্ট" },
                      { k: "night", l: "নাইট OLED" },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.k}
                      type="button"
                      onClick={() => onChangePaper(p.k)}
                      className={`px-3 py-1.5 rounded-lg border font-semibold cursor-pointer ${
                        paper === p.k
                          ? "bg-[#0F5132] text-white border-[#0F5132]"
                          : "bg-slate-50 text-slate-700 border-slate-200"
                      }`}
                    >
                      {p.l}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1 text-xs pt-2">
                <label className="font-semibold text-slate-700 block">রিডার ফন্ট সাইজ: {fontSize}px</label>
                <input
                  type="range"
                  min={14}
                  max={26}
                  step={1}
                  value={fontSize}
                  onChange={(e) => onChangeFontSize(Number(e.target.value))}
                  className="w-full accent-[#0F5132]"
                />
              </div>
            </Card>

            <Card className="space-y-3">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-[#0F5132]" /> পাসওয়ার্ড পরিবর্তন করুন
              </h3>
              <form onSubmit={changePassword} className="space-y-2.5">
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="নতুন পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)"
                  className={inputCls}
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="নতুন পাসওয়ার্ড পুনরায় লিখুন"
                  className={inputCls}
                />
                <Btn type="submit" busy={changingPass}>
                  পাসওয়ার্ড আপডেট করুন
                </Btn>
              </form>
            </Card>
          </div>

          <div className="space-y-4">
            <Card className="space-y-2.5">
              <h3 className="text-sm font-bold text-slate-900">📜 SPARC একাডেমিক আচরণবিধি</h3>
              <ul className="list-disc pl-5 space-y-1.5 text-xs text-slate-700 leading-relaxed">
                <li>সহপাঠীদের যুক্তির সমালোচনা করার সময় সর্বদা একাডেমিক সৌজন্য ও প্রমাণভিত্তিক ভাষা বজায় রাখুন।</li>
                <li>গবেষণা খসড়ায় অন্য কারো লেখা কপি-পেস্ট না করে যথাযথ APA সাইটেশনসহ নিজের ভাষায় বিশ্লেষণ লিখুন।</li>
                <li>AI রাইটিং কোচ কেবল ভাষা ও গঠনের পরামর্শদাতা — মূল চিন্তা ও বিশ্লেষণ অবশ্যই গবেষকের নিজস্ব হতে হবে।</li>
              </ul>
              <div className="pt-2 flex flex-wrap gap-3 text-xs">
                <a href="/privacy" className="text-[#0F5132] font-semibold underline">
                  গোপনীয়তা নীতি
                </a>
                <a href="/verify" className="text-[#0F5132] font-semibold underline">
                  সার্টিফিকেট যাচাই পোর্টাল
                </a>
              </div>
            </Card>

            <Card className="space-y-3 border-red-200 bg-red-50/30">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-red-900">সেশন ও অ্যাকাউন্ট নিয়ন্ত্রণ</h3>
                <Btn variant="ghost" onClick={onSignOut}>
                  <LogOut className="w-3.5 h-3.5 mr-1" /> সাইন আউট
                </Btn>
              </div>
              <p className="text-xs text-slate-600">
                আপনার অ্যাকাউন্ট ও সকল ব্যক্তিগত ডেটা স্থায়ীভাবে মুছে ফেলতে নিচের ঘরে <strong>DELETE</strong> লিখে নিশ্চিত করুন।
              </p>
              <div className="flex gap-2">
                <input
                  value={deleteConfirm}
                  onChange={(e) => setDeleteConfirm(e.target.value)}
                  placeholder="DELETE লিখুন"
                  className={`${inputCls} font-mono`}
                />
                <Btn variant="danger" busy={deletingAcc} onClick={handleDeleteAccount}>
                  <Trash2 className="w-3.5 h-3.5 mr-1" /> মুছুন
                </Btn>
              </div>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
