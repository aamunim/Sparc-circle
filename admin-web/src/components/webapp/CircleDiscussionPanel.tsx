"use client";

import { useMemo, useState } from "react";
import { Btn, Card, Empty, inputCls } from "@/components/ui";
import { friendlyError, server, shortDate } from "@/lib/server";
import type { WebCircle, WebDiscussionPost } from "@/lib/webappData";

interface Props {
  circle: WebCircle;
  chapterNo: number;
  myUid: string;
  canManage: boolean;
  presenterUserId?: string | null;
  discussions: WebDiscussionPost[];
  notify: (msg: string, tone?: "ok" | "err") => void;
  onRefresh: () => void;
  compact?: boolean;
}

const CATEGORY_META: Record<
  WebDiscussionPost["category"],
  { label: string; icon: string; badgeClass: string }
> = {
  general: {
    label: "সাধারণ আলোচনা",
    icon: "💬",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
  },
  question: {
    label: "প্রশ্ন / জিজ্ঞাসা",
    icon: "❓",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
  },
  takeaway: {
    label: "মূল পয়েন্ট",
    icon: "💡",
    badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200",
  },
  announcement: {
    label: "ঘোষণা",
    icon: "📢",
    badgeClass: "bg-indigo-50 text-indigo-800 border-indigo-200",
  },
};

function renderRoleBadge(
  authorId: string,
  authorRole: string,
  circle: WebCircle,
  presenterUserId?: string | null
): { label: string; cls: string } {
  const norm = authorRole.toLowerCase();
  if (norm === "admin") {
    return { label: "🛡️ অ্যাডমিন", cls: "bg-rose-50 text-rose-700 border-rose-200" };
  }
  if (circle.supervisorId === authorId || norm === "supervisor" || norm === "mentor") {
    return { label: "🎓 মেন্টর", cls: "bg-violet-50 text-violet-700 border-violet-200" };
  }
  if (circle.circleLeadId === authorId) {
    return { label: "⭐ সার্কেল লিড", cls: "bg-amber-50 text-amber-800 border-amber-200" };
  }
  if (presenterUserId && presenterUserId === authorId) {
    return { label: "🎤 উপস্থাপক", cls: "bg-sky-50 text-sky-700 border-sky-200" };
  }
  if (circle.createdBy === authorId) {
    return { label: "🚀 স্টার্টার", cls: "bg-emerald-50 text-emerald-800 border-emerald-200" };
  }
  if (norm === "researcher") {
    return { label: "🔬 গবেষক", cls: "bg-teal-50 text-teal-700 border-teal-200" };
  }
  return { label: "📖 ব্যাচ সদস্য", cls: "bg-slate-100 text-slate-700 border-slate-200" };
}

export default function CircleDiscussionPanel({
  circle,
  chapterNo,
  myUid,
  canManage,
  presenterUserId,
  discussions,
  notify,
  onRefresh,
  compact = false,
}: Props) {
  const [filterChapterOnly, setFilterChapterOnly] = useState(true);
  const [filterCat, setFilterCat] = useState<"all" | WebDiscussionPost["category"]>("all");
  const [category, setCategory] = useState<WebDiscussionPost["category"]>("general");
  const [pageRef, setPageRef] = useState("");
  const [body, setBody] = useState("");
  const [replyTo, setReplyTo] = useState<WebDiscussionPost | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const circlePosts = useMemo(() => {
    return discussions
      .filter((p) => {
        if (p.circleId !== circle.id) return false;
        if (filterChapterOnly && p.chapterNo !== chapterNo) return false;
        if (filterCat !== "all" && p.category !== filterCat) return false;
        return true;
      })
      .sort((a, b) => {
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
        return b.createdAt.localeCompare(a.createdAt);
      });
  }, [discussions, circle.id, chapterNo, filterChapterOnly, filterCat]);

  const topPosts = useMemo(
    () => circlePosts.filter((p) => !p.parentId),
    [circlePosts]
  );

  const repliesByParent = useMemo(() => {
    const map: Record<string, WebDiscussionPost[]> = {};
    discussions
      .filter((p) => p.circleId === circle.id && Boolean(p.parentId))
      .forEach((r) => {
        const pid = r.parentId!;
        (map[pid] ??= []).push(r);
      });
    Object.values(map).forEach((arr) =>
      arr.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    );
    return map;
  }, [discussions, circle.id]);

  async function submitPost() {
    if (!body.trim()) {
      notify("আলোচনার বার্তা লিখুন।", "err");
      return;
    }
    setBusyId("submit");
    try {
      const parsedPage = Number(pageRef);
      const { error } = await server().rpc("post_circle_discussion_rpc", {
        p_circle_id: circle.id,
        p_chapter_no: chapterNo,
        p_body: body.trim(),
        p_category: category,
        p_page_ref: parsedPage > 0 ? Math.floor(parsedPage) : null,
        p_parent_id: replyTo?.id ?? null,
      });
      if (error) throw error;
      setBody("");
      setPageRef("");
      setReplyTo(null);
      notify("আলোচনায় আপনার মতামত যুক্ত হয়েছে।", "ok");
      onRefresh();
    } catch (e) {
      notify(friendlyError(e), "err");
    } finally {
      setBusyId(null);
    }
  }

  async function postAction(postId: string, action: "upvote" | "pin" | "delete") {
    setBusyId(`${postId}_${action}`);
    try {
      const { error } = await server().rpc("toggle_discussion_pin_or_upvote_rpc", {
        p_post_id: postId,
        p_action: action,
      });
      if (error) throw error;
      onRefresh();
    } catch (e) {
      notify(friendlyError(e), "err");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="font-bold text-slate-900">
            💬 রিয়েল-টাইম গ্রুপ ডিসকাশন ও প্রশ্নোত্তর (অধ্যায় {chapterNo})
          </h4>
          <p className="text-xs text-slate-500 mt-0.5">
            পৃষ্ঠা নম্বর উল্লেখ করে প্রশ্ন করুন, মূল পয়েন্ট শেয়ার করুন এবং সহপাঠীদের মতামতে উত্তর দিন।
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setFilterChapterOnly(true)}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
              filterChapterOnly
                ? "bg-indigo-600 text-white border-indigo-600"
                : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
            }`}
          >
            অধ্যায় {chapterNo}
          </button>
          <button
            onClick={() => setFilterChapterOnly(false)}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
              !filterChapterOnly
                ? "bg-indigo-600 text-white border-indigo-600"
                : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
            }`}
          >
            সকল অধ্যায়
          </button>
        </div>
      </div>

      {/* Category Filter */}
      <div className="flex flex-wrap gap-1.5">
        <button
          onClick={() => setFilterCat("all")}
          className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition ${
            filterCat === "all"
              ? "bg-slate-900 text-white border-slate-900"
              : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
          }`}
        >
          সব পোস্ট ({discussions.filter((p) => p.circleId === circle.id && !p.parentId && (!filterChapterOnly || p.chapterNo === chapterNo)).length})
        </button>
        {(Object.keys(CATEGORY_META) as WebDiscussionPost["category"][]).map((k) => (
          <button
            key={k}
            onClick={() => setFilterCat(k)}
            className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition ${
              filterCat === k
                ? "bg-slate-900 text-white border-slate-900"
                : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
            }`}
          >
            {CATEGORY_META[k].icon} {CATEGORY_META[k].label}
          </button>
        ))}
      </div>

      {/* Composer */}
      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
        {replyTo && (
          <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 text-xs text-indigo-800">
            <span>
              ↩️ <strong>{replyTo.authorName}</strong>-এর পোস্টে উত্তর লিখছেন…
            </span>
            <button
              onClick={() => setReplyTo(null)}
              className="text-indigo-700 font-bold hover:underline"
            >
              বাতিল ✕
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as WebDiscussionPost["category"])}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700"
          >
            <option value="general">💬 সাধারণ আলোচনা</option>
            <option value="question">❓ প্রশ্ন / জিজ্ঞাসা</option>
            <option value="takeaway">💡 মূল পয়েন্ট (Takeaway)</option>
            {canManage && <option value="announcement">📢 ঘোষণা (মেন্টর/লিড)</option>}
          </select>

          <input
            type="number"
            min={1}
            value={pageRef}
            onChange={(e) => setPageRef(e.target.value)}
            placeholder="📖 পৃ. নং (ঐচ্ছিক)"
            className="w-36 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
          />
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <textarea
            rows={compact ? 2 : 3}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={
              replyTo
                ? "আপনার উত্তর বা ব্যাখ্যা লিখুন…"
                : "এই অধ্যায় সম্পর্কে আপনার প্রশ্ন, বিশ্লেষণ বা মূল পয়েন্ট লিখুন…"
            }
            className={`${inputCls} resize-none bg-white`}
          />
          <Btn
            busy={busyId === "submit"}
            onClick={submitPost}
            className="sm:self-end shrink-0"
          >
            {replyTo ? "উত্তর পাঠান ↩️" : "পোস্ট করুন 🚀"}
          </Btn>
        </div>
      </div>

      {/* Feed */}
      {topPosts.length === 0 ? (
        <Empty>
          💬 এই অধ্যায়ে এখনো কোনো আলোচনা পোস্ট নেই — প্রথম প্রশ্ন বা মূল পয়েন্ট শেয়ার করে সার্কেলের আলোচনা শুরু করুন!
        </Empty>
      ) : (
        <div className={`space-y-3 ${compact ? "max-h-[420px] overflow-y-auto pr-1" : ""}`}>
          {topPosts.map((post) => {
            const cat = CATEGORY_META[post.category];
            const roleBadge = renderRoleBadge(
              post.authorId,
              post.authorRole,
              circle,
              presenterUserId
            );
            const likedByMe = post.upvotedBy.includes(myUid);
            const replies = repliesByParent[post.id] ?? [];
            return (
              <div
                key={post.id}
                className={`p-3.5 rounded-xl border transition ${
                  post.isPinned
                    ? "bg-amber-50/50 border-amber-300 shadow-xs"
                    : "bg-white border-slate-200"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {post.isPinned && (
                      <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-bold">
                        📌 পিন করা
                      </span>
                    )}
                    <span className="text-sm font-bold text-slate-900">{post.authorName}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${roleBadge.cls}`}>
                      {roleBadge.label}
                    </span>
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${cat.badgeClass}`}>
                      {cat.icon} {cat.label}
                    </span>
                    {post.pageRef != null && (
                      <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[11px] font-semibold">
                        📖 পৃ. {post.pageRef}
                      </span>
                    )}
                    {!filterChapterOnly && (
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px]">
                        অধ্যায় {post.chapterNo}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-slate-400">{shortDate(post.createdAt)}</span>
                </div>

                <p className="text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">
                  {post.body}
                </p>

                <div className="flex flex-wrap items-center gap-2 mt-2.5 pt-2 border-t border-slate-100">
                  <button
                    disabled={busyId === `${post.id}_upvote`}
                    onClick={() => postAction(post.id, "upvote")}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                      likedByMe
                        ? "bg-indigo-600 text-white border-indigo-600"
                        : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    👍 সহমত ({post.upvotedBy.length})
                  </button>
                  <button
                    onClick={() => setReplyTo(post)}
                    className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-slate-50 text-slate-700 border border-slate-200 hover:bg-slate-100"
                  >
                    ↩️ উত্তর দিন ({replies.length})
                  </button>
                  {canManage && (
                    <button
                      disabled={busyId === `${post.id}_pin`}
                      onClick={() => postAction(post.id, "pin")}
                      className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100"
                    >
                      {post.isPinned ? "📌 আনপিন" : "📌 পিন করুন"}
                    </button>
                  )}
                  {(post.authorId === myUid || canManage) && (
                    <button
                      disabled={busyId === `${post.id}_delete`}
                      onClick={() => postAction(post.id, "delete")}
                      className="px-2 py-1 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 ml-auto"
                    >
                      🗑️ মুছুন
                    </button>
                  )}
                </div>

                {/* Threaded Replies */}
                {replies.length > 0 && (
                  <div className="mt-2.5 pl-3 border-l-2 border-indigo-100 space-y-2">
                    {replies.map((rep) => {
                      const repRole = renderRoleBadge(
                        rep.authorId,
                        rep.authorRole,
                        circle,
                        presenterUserId
                      );
                      return (
                        <div key={rep.id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80">
                          <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-bold text-slate-800">
                                {rep.authorName}
                              </span>
                              <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold border ${repRole.cls}`}>
                                {repRole.label}
                              </span>
                            </div>
                            <span className="text-[10px] text-slate-400">
                              {shortDate(rep.createdAt)}
                            </span>
                          </div>
                          <p className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">
                            {rep.body}
                          </p>
                          <div className="flex items-center gap-2 mt-1.5">
                            <button
                              onClick={() => postAction(rep.id, "upvote")}
                              className={`text-[11px] font-semibold ${
                                rep.upvotedBy.includes(myUid) ? "text-indigo-700" : "text-slate-500"
                              }`}
                            >
                              👍 {rep.upvotedBy.length}
                            </button>
                            {(rep.authorId === myUid || canManage) && (
                              <button
                                onClick={() => postAction(rep.id, "delete")}
                                className="text-[11px] text-rose-500 hover:underline"
                              >
                                মুছুন
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
