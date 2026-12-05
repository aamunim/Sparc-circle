-- ============================================================================
-- SPARC Study Circle Migration 025:
--   1. Role Management RPC (Mentor / Circle Lead / Presenter / Peer Buddy)
--   2. 80% Cohort Chapter Progression Gate Traced via Reading Practice
--   3. Real-Time Circle & Live-Session Group Discussions
--   4. Always-Available Live Session Slide Studio & Presenter Upsert RPC
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Helper: Is Caller Admin, Circle Mentor, Circle Lead, or Creator?
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_circle_manager(p_circle_id UUID, p_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT (
        public.is_real_admin()
        OR EXISTS (
            SELECT 1
            FROM public.profiles pr
            WHERE pr.id = p_user_id
              AND (pr.role IN ('admin', 'supervisor') OR pr.base_role IN ('admin', 'supervisor'))
        )
        OR EXISTS (
            SELECT 1
            FROM public.study_circles sc
            WHERE sc.id = p_circle_id
              AND (sc.supervisor_id = p_user_id OR sc.circle_lead_id = p_user_id OR sc.created_by = p_user_id)
        )
    );
$$;

GRANT EXECUTE ON FUNCTION public.is_circle_manager(UUID, UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. Cohort 80% Reading Practice Gate & Auto-Progression Engine
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.evaluate_circle_chapter_progression_impl(
    p_circle_id UUID,
    p_force_unlock BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_circle public.study_circles%ROWTYPE;
    v_total_members INTEGER := 0;
    v_completed_members INTEGER := 0;
    v_max_chapters INTEGER := 1;
    v_current_ch INTEGER := 1;
    v_pct NUMERIC(5,2) := 0.0;
    v_advanced BOOLEAN := FALSE;
    v_loop_guard INTEGER := 0;
BEGIN
    SELECT * INTO v_circle
    FROM public.study_circles
    WHERE id = p_circle_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('error', 'Circle not found');
    END IF;

    v_current_ch := GREATEST(1, COALESCE(v_circle.current_group_chapter, 1));

    SELECT GREATEST(
        COALESCE((SELECT MAX(chapter_no) FROM public.chapters WHERE book_id = v_circle.book_id), 1),
        COALESCE((SELECT total_chapters FROM public.books WHERE id = v_circle.book_id), 1)
    )
    INTO v_max_chapters;

    SELECT COUNT(DISTINCT scm.user_id)::INTEGER
    INTO v_total_members
    FROM public.study_circle_members scm
    WHERE scm.circle_id = p_circle_id
      AND scm.invite_status = 'joined';

    IF p_force_unlock AND v_current_ch < v_max_chapters THEN
        v_current_ch := v_current_ch + 1;
        v_advanced := TRUE;
        UPDATE public.study_circles
        SET current_group_chapter = v_current_ch,
            next_session_announced_at = NOW()
        WHERE id = p_circle_id;
    END IF;

    -- Auto-advance while >= 80% of joined members completed Reading Practice on v_current_ch
    WHILE v_total_members > 0 AND v_current_ch < v_max_chapters AND v_loop_guard < 30 LOOP
        v_loop_guard := v_loop_guard + 1;

        SELECT COUNT(DISTINCT cp.user_id)::INTEGER
        INTO v_completed_members
        FROM public.chapter_progress cp
        JOIN public.study_circle_members scm
          ON scm.circle_id = cp.circle_id
         AND scm.user_id = cp.user_id
         AND scm.invite_status = 'joined'
        WHERE cp.circle_id = p_circle_id
          AND cp.chapter_no = v_current_ch
          AND cp.status IN ('Exercises Submitted', 'Learning Verified');

        v_pct := ROUND(((v_completed_members::NUMERIC / v_total_members::NUMERIC) * 100.0), 2);

        IF v_pct >= 80.0 THEN
            v_current_ch := v_current_ch + 1;
            v_advanced := TRUE;
        ELSE
            EXIT;
        END IF;
    END LOOP;

    -- Final count for the resulting active chapter
    IF v_total_members > 0 THEN
        SELECT COUNT(DISTINCT cp.user_id)::INTEGER
        INTO v_completed_members
        FROM public.chapter_progress cp
        JOIN public.study_circle_members scm
          ON scm.circle_id = cp.circle_id
         AND scm.user_id = cp.user_id
         AND scm.invite_status = 'joined'
        WHERE cp.circle_id = p_circle_id
          AND cp.chapter_no = v_current_ch
          AND cp.status IN ('Exercises Submitted', 'Learning Verified');

        v_pct := ROUND(((v_completed_members::NUMERIC / v_total_members::NUMERIC) * 100.0), 2);
    END IF;

    IF v_advanced OR (v_total_members > 0 AND v_pct >= 80.0) THEN
        UPDATE public.study_circles
        SET current_group_chapter = v_current_ch,
            next_session_announced_at = CASE
                WHEN v_advanced OR v_pct >= 80.0 THEN COALESCE(next_session_announced_at, NOW())
                ELSE next_session_announced_at
            END
        WHERE id = p_circle_id;
    END IF;

    RETURN jsonb_build_object(
        'circle_id', p_circle_id,
        'current_group_chapter', v_current_ch,
        'max_chapters', v_max_chapters,
        'total_members', v_total_members,
        'completed_members', v_completed_members,
        'completion_percent', v_pct,
        'threshold_percent', 80.0,
        'advanced', v_advanced
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.evaluate_circle_chapter_progression_rpc(
    p_circle_id UUID,
    p_force_unlock BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    IF p_force_unlock AND NOT public.is_circle_manager(p_circle_id, v_uid) THEN
        RAISE EXCEPTION 'শুধুমাত্র মেন্টর, অ্যাডমিন বা সার্কেল লিড জোরপূর্বক পরবর্তী অধ্যায় আনলক করতে পারেন।';
    END IF;

    RETURN public.evaluate_circle_chapter_progression_impl(p_circle_id, p_force_unlock);
END;
$$;

GRANT EXECUTE ON FUNCTION public.evaluate_circle_chapter_progression_rpc(UUID, BOOLEAN) TO authenticated;

-- Post-commit cohort gate evaluation trigger so NEW.status counts accurately
CREATE OR REPLACE FUNCTION public.fn_after_chapter_progress_cohort_gate()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_cid UUID;
BEGIN
    IF pg_trigger_depth() > 1 THEN
        RETURN COALESCE(NEW, OLD);
    END IF;

    v_cid := COALESCE(NEW.circle_id, OLD.circle_id);
    IF v_cid IS NOT NULL THEN
        PERFORM public.evaluate_circle_chapter_progression_impl(v_cid, FALSE);
    END IF;

    RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_after_chapter_progress_cohort_gate ON public.chapter_progress;
CREATE TRIGGER trg_after_chapter_progress_cohort_gate
AFTER INSERT OR UPDATE OR DELETE ON public.chapter_progress
FOR EACH ROW
EXECUTE FUNCTION public.fn_after_chapter_progress_cohort_gate();

CREATE OR REPLACE FUNCTION public.fn_after_circle_member_cohort_gate()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_cid UUID;
BEGIN
    IF pg_trigger_depth() > 1 THEN
        RETURN COALESCE(NEW, OLD);
    END IF;

    v_cid := COALESCE(NEW.circle_id, OLD.circle_id);
    IF v_cid IS NOT NULL THEN
        PERFORM public.evaluate_circle_chapter_progression_impl(v_cid, FALSE);
    END IF;

    RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_after_circle_member_cohort_gate ON public.study_circle_members;
CREATE TRIGGER trg_after_circle_member_cohort_gate
AFTER INSERT OR UPDATE OR DELETE ON public.study_circle_members
FOR EACH ROW
EXECUTE FUNCTION public.fn_after_circle_member_cohort_gate();

-- ----------------------------------------------------------------------------
-- 3. Unified Role Management RPC (Mentor / Circle Lead / Presenter / Peer Buddy / Platform Role)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.manage_circle_roles_rpc(
    p_circle_id UUID,
    p_action TEXT,
    p_target_user_id UUID,
    p_chapter_no INTEGER DEFAULT NULL,
    p_secondary_user_id UUID DEFAULT NULL,
    p_platform_role TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_circle public.study_circles%ROWTYPE;
    v_chapter public.chapters%ROWTYPE;
    v_ch_no INTEGER;
    v_session_id UUID;
    v_is_admin BOOLEAN := FALSE;
    v_is_manager BOOLEAN := FALSE;
    v_normalized_role TEXT;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    v_is_admin := public.is_real_admin();

    SELECT * INTO v_circle FROM public.study_circles WHERE id = p_circle_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'স্টাডি সার্কেল পাওয়া যায়নি।';
    END IF;

    v_is_manager := (
        v_is_admin
        OR v_circle.supervisor_id = v_uid
        OR v_circle.circle_lead_id = v_uid
        OR v_circle.created_by = v_uid
        OR EXISTS (
            SELECT 1 FROM public.profiles pr
            WHERE pr.id = v_uid
              AND (pr.role IN ('admin', 'supervisor') OR pr.base_role IN ('admin', 'supervisor'))
        )
    );

    v_ch_no := COALESCE(p_chapter_no, v_circle.current_group_chapter, 1);

    IF p_action = 'assign_platform_role' THEN
        IF NOT v_is_admin THEN
            RAISE EXCEPTION 'প্ল্যাটফর্ম রোল পরিবর্তন শুধুমাত্র অ্যাডমিন করতে পারবেন।';
        END IF;

        v_normalized_role := LOWER(TRIM(COALESCE(p_platform_role, 'entrepreneur')));
        IF v_normalized_role NOT IN ('entrepreneur', 'researcher', 'supervisor', 'sparc_rep', 'admin') THEN
            RAISE EXCEPTION 'অবৈধ রোল: %', p_platform_role;
        END IF;

        UPDATE public.profiles
        SET role = CASE WHEN v_normalized_role = 'supervisor' THEN 'supervisor' ELSE v_normalized_role END,
            base_role = CASE WHEN v_normalized_role IN ('entrepreneur', 'researcher') THEN v_normalized_role ELSE base_role END
        WHERE id = p_target_user_id;

        RETURN jsonb_build_object('updated', TRUE, 'action', p_action, 'target_user_id', p_target_user_id, 'role', v_normalized_role);

    ELSIF p_action = 'assign_mentor' THEN
        IF NOT v_is_admin AND NOT v_is_manager THEN
            RAISE EXCEPTION 'সার্কেল মেন্টর নিয়োগের অনুমতি নেই।';
        END IF;

        UPDATE public.study_circles
        SET supervisor_id = p_target_user_id,
            supervisor_assignment_type = 'admin_assigned'
        WHERE id = p_circle_id;

        RETURN jsonb_build_object('updated', TRUE, 'action', p_action, 'supervisor_id', p_target_user_id);

    ELSIF p_action = 'assign_circle_lead' THEN
        IF NOT v_is_manager THEN
            RAISE EXCEPTION 'শুধুমাত্র অ্যাডমিন, মেন্টর বা সার্কেল লিড নতুন লিড নিয়োগ করতে পারবেন।';
        END IF;

        UPDATE public.study_circles
        SET circle_lead_id = p_target_user_id
        WHERE id = p_circle_id;

        RETURN jsonb_build_object('updated', TRUE, 'action', p_action, 'circle_lead_id', p_target_user_id);

    ELSIF p_action = 'assign_presenter' THEN
        IF NOT v_is_manager THEN
            RAISE EXCEPTION 'শুধুমাত্র মেন্টর, অ্যাডমিন বা সার্কেল লিড উপস্থাপক (Presenter) নির্বাচন করতে পারবেন।';
        END IF;

        SELECT id INTO v_session_id
        FROM public.online_sessions
        WHERE circle_id = p_circle_id
          AND chapter_no = v_ch_no
          AND status <> 'cancelled'
        ORDER BY created_at DESC
        LIMIT 1;

        IF v_session_id IS NULL THEN
            INSERT INTO public.online_sessions (
                circle_id, chapter_no, part_no, is_research_clinic,
                title, scheduled_at, duration_minutes,
                presenter_user_id, video_provider, external_meeting_url, status
            ) VALUES (
                p_circle_id,
                v_ch_no,
                1,
                FALSE,
                COALESCE(v_circle.name, 'SPARC') || ' — অধ্যায় ' || v_ch_no || ' লাইভ সেশন',
                NOW(),
                45,
                p_target_user_id,
                'jitsi_in_app',
                v_circle.default_meeting_url,
                'scheduled'
            )
            RETURNING id INTO v_session_id;
        ELSE
            UPDATE public.online_sessions
            SET presenter_user_id = p_target_user_id
            WHERE id = v_session_id;
        END IF;

        RETURN jsonb_build_object('updated', TRUE, 'action', p_action, 'session_id', v_session_id, 'chapter_no', v_ch_no, 'presenter_user_id', p_target_user_id);

    ELSIF p_action = 'assign_peer_buddy' THEN
        IF NOT v_is_manager THEN
            RAISE EXCEPTION 'পিয়ার বাডি নির্ধারণের জন্য মেন্টর বা সার্কেল লিড অনুমতি প্রয়োজন।';
        END IF;

        SELECT * INTO v_chapter
        FROM public.chapters
        WHERE book_id = v_circle.book_id
          AND chapter_no = v_ch_no
        LIMIT 1;

        IF FOUND THEN
            INSERT INTO public.chapter_progress (
                circle_id, user_id, chapter_id, chapter_no, status, peer_buddy_id
            ) VALUES (
                p_circle_id, p_target_user_id, v_chapter.id, v_ch_no, 'Not Started', p_secondary_user_id
            )
            ON CONFLICT (circle_id, user_id, chapter_no)
            DO UPDATE SET
                peer_buddy_id = EXCLUDED.peer_buddy_id,
                updated_at = NOW();
        ELSE
            UPDATE public.chapter_progress
            SET peer_buddy_id = p_secondary_user_id,
                updated_at = NOW()
            WHERE circle_id = p_circle_id
              AND user_id = p_target_user_id
              AND chapter_no = v_ch_no;
        END IF;

        RETURN jsonb_build_object('updated', TRUE, 'action', p_action, 'target_user_id', p_target_user_id, 'peer_buddy_id', p_secondary_user_id);

    ELSE
        RAISE EXCEPTION 'অজানা অ্যাকশন: %', p_action;
    END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.manage_circle_roles_rpc(UUID, TEXT, UUID, INTEGER, UUID, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. Always-Available Live Session Slide Upsert RPC
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.upsert_live_session_slide_rpc(
    p_circle_id UUID,
    p_chapter_no INTEGER DEFAULT 1,
    p_slide_url TEXT DEFAULT NULL,
    p_presenter_user_id UUID DEFAULT NULL,
    p_title TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_circle public.study_circles%ROWTYPE;
    v_session public.online_sessions%ROWTYPE;
    v_ch_no INTEGER := GREATEST(1, COALESCE(p_chapter_no, 1));
    v_clean_slide TEXT := NULLIF(TRIM(COALESCE(p_slide_url, '')), '');
    v_clean_title TEXT := NULLIF(TRIM(COALESCE(p_title, '')), '');
    v_is_member BOOLEAN := FALSE;
    v_is_manager BOOLEAN := FALSE;
    v_target_presenter UUID;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    SELECT * INTO v_circle FROM public.study_circles WHERE id = p_circle_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'স্টাডি সার্কেল পাওয়া যায়নি।';
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.study_circle_members scm
        WHERE scm.circle_id = p_circle_id
          AND scm.user_id = v_uid
          AND scm.invite_status = 'joined'
    ) INTO v_is_member;

    v_is_manager := public.is_circle_manager(p_circle_id, v_uid);

    SELECT * INTO v_session
    FROM public.online_sessions
    WHERE circle_id = p_circle_id
      AND chapter_no = v_ch_no
      AND status <> 'cancelled'
    ORDER BY created_at DESC
    LIMIT 1;

    IF NOT v_is_member AND NOT v_is_manager THEN
        RAISE EXCEPTION 'এই সার্কেলের লাইভ সেশনে স্লাইড দেওয়ার অনুমতি নেই।';
    END IF;

    -- Allow Managers anytime, existing Presenter, OR first-time uploader when no presenter is assigned yet
    IF FOUND AND v_session.presenter_user_id IS NOT NULL
       AND v_session.presenter_user_id <> v_uid
       AND NOT v_is_manager THEN
        RAISE EXCEPTION 'এই অধ্যায়ের স্লাইড শুধুমাত্র নির্ধারিত উপস্থাপক, মেন্টর বা সার্কেল লিড পরিবর্তন করতে পারবেন।';
    END IF;

    IF p_presenter_user_id IS NOT NULL AND NOT v_is_manager AND p_presenter_user_id <> v_uid THEN
        RAISE EXCEPTION 'অন্য সদস্যকে উপস্থাপক বানাতে মেন্টর বা সার্কেল লিডের অনুমতি প্রয়োজন।';
    END IF;

    v_target_presenter := COALESCE(
        p_presenter_user_id,
        CASE WHEN FOUND THEN v_session.presenter_user_id ELSE NULL END,
        v_uid
    );

    IF FOUND THEN
        UPDATE public.online_sessions
        SET slide_upload_url = COALESCE(v_clean_slide, slide_upload_url),
            slide_uploaded_at = CASE WHEN v_clean_slide IS NOT NULL THEN NOW() ELSE slide_uploaded_at END,
            presenter_user_id = v_target_presenter,
            title = COALESCE(v_clean_title, title)
        WHERE id = v_session.id
        RETURNING * INTO v_session;
    ELSE
        INSERT INTO public.online_sessions (
            circle_id,
            chapter_no,
            part_no,
            is_research_clinic,
            title,
            scheduled_at,
            duration_minutes,
            presenter_user_id,
            slide_upload_url,
            slide_uploaded_at,
            video_provider,
            external_meeting_url,
            status
        ) VALUES (
            p_circle_id,
            v_ch_no,
            1,
            FALSE,
            COALESCE(v_clean_title, v_circle.name || ' — অধ্যায় ' || v_ch_no || ' লাইভ সেশন'),
            NOW(),
            45,
            v_target_presenter,
            v_clean_slide,
            CASE WHEN v_clean_slide IS NOT NULL THEN NOW() ELSE NULL END,
            'jitsi_in_app',
            v_circle.default_meeting_url,
            'live'
        )
        RETURNING * INTO v_session;
    END IF;

    RETURN to_jsonb(v_session);
END;
$$;

GRANT EXECUTE ON FUNCTION public.upsert_live_session_slide_rpc(UUID, INTEGER, TEXT, UUID, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. Real-Time Group Discussions Table, RLS, Publication & RPCs
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.circle_discussions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    circle_id UUID NOT NULL REFERENCES public.study_circles(id) ON DELETE CASCADE,
    chapter_no INTEGER NOT NULL DEFAULT 1,
    parent_id UUID REFERENCES public.circle_discussions(id) ON DELETE CASCADE,
    author_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    category TEXT NOT NULL DEFAULT 'general' CHECK (category IN ('general', 'question', 'takeaway', 'announcement')),
    page_ref INTEGER,
    body TEXT NOT NULL,
    upvoted_by UUID[] NOT NULL DEFAULT '{}',
    is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_circle_discussions_lookup
    ON public.circle_discussions(circle_id, chapter_no, is_pinned DESC, created_at DESC);

ALTER TABLE public.circle_discussions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS circle_discussions_select ON public.circle_discussions;
CREATE POLICY circle_discussions_select ON public.circle_discussions
    FOR SELECT TO authenticated
    USING (
        public.is_circle_manager(circle_id, auth.uid())
        OR EXISTS (
            SELECT 1 FROM public.study_circle_members scm
            WHERE scm.circle_id = circle_discussions.circle_id
              AND scm.user_id = auth.uid()
              AND scm.invite_status = 'joined'
        )
    );

DROP POLICY IF EXISTS circle_discussions_insert ON public.circle_discussions;
CREATE POLICY circle_discussions_insert ON public.circle_discussions
    FOR INSERT TO authenticated
    WITH CHECK (
        auth.uid() = author_id
        AND (
            public.is_circle_manager(circle_id, auth.uid())
            OR EXISTS (
                SELECT 1 FROM public.study_circle_members scm
                WHERE scm.circle_id = circle_discussions.circle_id
                  AND scm.user_id = auth.uid()
                  AND scm.invite_status = 'joined'
            )
        )
    );

DROP POLICY IF EXISTS circle_discussions_update ON public.circle_discussions;
CREATE POLICY circle_discussions_update ON public.circle_discussions
    FOR UPDATE TO authenticated
    USING (auth.uid() = author_id OR public.is_circle_manager(circle_id, auth.uid()))
    WITH CHECK (auth.uid() = author_id OR public.is_circle_manager(circle_id, auth.uid()));

DROP POLICY IF EXISTS circle_discussions_delete ON public.circle_discussions;
CREATE POLICY circle_discussions_delete ON public.circle_discussions
    FOR DELETE TO authenticated
    USING (auth.uid() = author_id OR public.is_circle_manager(circle_id, auth.uid()));

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.circle_discussions;
EXCEPTION
    WHEN duplicate_object THEN NULL;
    WHEN undefined_object THEN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.post_circle_discussion_rpc(
    p_circle_id UUID,
    p_chapter_no INTEGER DEFAULT 1,
    p_body TEXT DEFAULT '',
    p_category TEXT DEFAULT 'general',
    p_page_ref INTEGER DEFAULT NULL,
    p_parent_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_clean_body TEXT := TRIM(COALESCE(p_body, ''));
    v_cat TEXT := LOWER(TRIM(COALESCE(p_category, 'general')));
    v_row public.circle_discussions%ROWTYPE;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    IF LENGTH(v_clean_body) < 2 THEN
        RAISE EXCEPTION 'আলোচনার বার্তাটি খালি রাখা যাবে না।';
    END IF;

    IF NOT public.is_circle_manager(p_circle_id, v_uid) AND NOT EXISTS (
        SELECT 1 FROM public.study_circle_members scm
        WHERE scm.circle_id = p_circle_id
          AND scm.user_id = v_uid
          AND scm.invite_status = 'joined'
    ) THEN
        RAISE EXCEPTION 'আলোচনায় অংশ নিতে স্টাডি সার্কেলের সদস্য হতে হবে।';
    END IF;

    IF v_cat NOT IN ('general', 'question', 'takeaway', 'announcement') THEN
        v_cat := 'general';
    END IF;

    IF v_cat = 'announcement' AND NOT public.is_circle_manager(p_circle_id, v_uid) THEN
        v_cat := 'general';
    END IF;

    INSERT INTO public.circle_discussions (
        circle_id,
        chapter_no,
        parent_id,
        author_id,
        category,
        page_ref,
        body
    ) VALUES (
        p_circle_id,
        GREATEST(1, COALESCE(p_chapter_no, 1)),
        p_parent_id,
        v_uid,
        v_cat,
        CASE WHEN p_page_ref IS NOT NULL AND p_page_ref > 0 THEN p_page_ref ELSE NULL END,
        v_clean_body
    )
    RETURNING * INTO v_row;

    RETURN to_jsonb(v_row);
END;
$$;

GRANT EXECUTE ON FUNCTION public.post_circle_discussion_rpc(UUID, INTEGER, TEXT, TEXT, INTEGER, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.toggle_discussion_pin_or_upvote_rpc(
    p_post_id UUID,
    p_action TEXT DEFAULT 'upvote'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_post public.circle_discussions%ROWTYPE;
    v_act TEXT := LOWER(TRIM(COALESCE(p_action, 'upvote')));
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    SELECT * INTO v_post FROM public.circle_discussions WHERE id = p_post_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'আলোচনার পোস্টটি পাওয়া যায়নি।';
    END IF;

    IF v_act = 'upvote' THEN
        IF v_uid = ANY(v_post.upvoted_by) THEN
            UPDATE public.circle_discussions
            SET upvoted_by = array_remove(upvoted_by, v_uid),
                updated_at = NOW()
            WHERE id = p_post_id
            RETURNING * INTO v_post;
        ELSE
            UPDATE public.circle_discussions
            SET upvoted_by = array_append(upvoted_by, v_uid),
                updated_at = NOW()
            WHERE id = p_post_id
            RETURNING * INTO v_post;
        END IF;
        RETURN to_jsonb(v_post);

    ELSIF v_act = 'pin' THEN
        IF NOT public.is_circle_manager(v_post.circle_id, v_uid) THEN
            RAISE EXCEPTION 'শুধুমাত্র মেন্টর, অ্যাডমিন বা সার্কেল লিড পোস্ট পিন করতে পারেন।';
        END IF;

        UPDATE public.circle_discussions
        SET is_pinned = NOT is_pinned,
            updated_at = NOW()
        WHERE id = p_post_id
        RETURNING * INTO v_post;
        RETURN to_jsonb(v_post);

    ELSIF v_act = 'delete' THEN
        IF v_post.author_id <> v_uid AND NOT public.is_circle_manager(v_post.circle_id, v_uid) THEN
            RAISE EXCEPTION 'এই পোস্ট মুছে ফেলার অনুমতি নেই।';
        END IF;

        DELETE FROM public.circle_discussions WHERE id = p_post_id;
        RETURN jsonb_build_object('deleted', TRUE, 'id', p_post_id);

    ELSE
        RAISE EXCEPTION 'অজানা অ্যাকশন: %', p_action;
    END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.toggle_discussion_pin_or_upvote_rpc(UUID, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. Upgrade Single-RPC Workspace Bootstrap to include circle_discussions
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_full_workspace_bootstrap_rpc()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.study_circle_members scm
        WHERE scm.user_id = v_uid AND scm.invite_status = 'joined'
    ) THEN
        BEGIN
            PERFORM public.ensure_user_in_default_cohort();
        EXCEPTION WHEN OTHERS THEN
            NULL;
        END;
    END IF;

    RETURN jsonb_build_object(
        'synced_at', NOW(),
        'app_customization', (
            SELECT to_jsonb(ac)
            FROM public.app_customization ac
            WHERE ac.id = 'global'
            LIMIT 1
        ),
        'profiles', COALESCE((
            SELECT jsonb_agg(to_jsonb(p) ORDER BY p.gamification_points DESC, p.reading_streak_days DESC)
            FROM (
                SELECT *
                FROM public.profiles
                ORDER BY gamification_points DESC, reading_streak_days DESC
                LIMIT 250
            ) p
        ), '[]'::jsonb),
        'books', COALESCE((
            SELECT jsonb_agg(to_jsonb(b) ORDER BY b.created_at ASC)
            FROM public.books b
            WHERE b.is_published = TRUE
        ), '[]'::jsonb),
        'chapters', COALESCE((
            SELECT jsonb_agg(to_jsonb(c) ORDER BY c.chapter_no ASC)
            FROM public.chapters c
        ), '[]'::jsonb),
        'chapter_questions', COALESCE((
            SELECT jsonb_agg(to_jsonb(q) ORDER BY q.question_no ASC)
            FROM public.chapter_questions q
        ), '[]'::jsonb),
        'chapter_answer_keys', COALESCE((
            SELECT jsonb_agg(to_jsonb(ak))
            FROM public.chapter_answer_keys ak
        ), '[]'::jsonb),
        'study_circles', COALESCE((
            SELECT jsonb_agg(to_jsonb(sc) ORDER BY sc.created_at ASC)
            FROM public.study_circles sc
        ), '[]'::jsonb),
        'study_circle_members', COALESCE((
            SELECT jsonb_agg(to_jsonb(scm))
            FROM public.study_circle_members scm
            WHERE scm.invite_status = 'joined'
        ), '[]'::jsonb),
        'supervisor_votes', COALESCE((
            SELECT jsonb_agg(to_jsonb(sv))
            FROM public.supervisor_votes sv
        ), '[]'::jsonb),
        'circle_lead_votes', COALESCE((
            SELECT jsonb_agg(to_jsonb(clv))
            FROM public.circle_lead_votes clv
        ), '[]'::jsonb),
        'group_chapter_progress_public', COALESCE((
            SELECT jsonb_agg(to_jsonb(gcp))
            FROM public.group_chapter_progress_public gcp
        ), '[]'::jsonb),
        'chapter_progress', COALESCE((
            SELECT jsonb_agg(to_jsonb(cp))
            FROM public.chapter_progress cp
        ), '[]'::jsonb),
        'writing_submissions', COALESCE((
            SELECT jsonb_agg(to_jsonb(ws))
            FROM public.writing_submissions ws
        ), '[]'::jsonb),
        'exercise_submissions', COALESCE((
            SELECT jsonb_agg(to_jsonb(es) ORDER BY es.attempt_no ASC, es.created_at ASC)
            FROM public.exercise_submissions es
        ), '[]'::jsonb),
        'gamified_practice_runs', COALESCE((
            SELECT jsonb_agg(to_jsonb(gr) ORDER BY gr.created_at DESC)
            FROM (
                SELECT * FROM public.gamified_practice_runs ORDER BY created_at DESC LIMIT 120
            ) gr
        ), '[]'::jsonb),
        'quiz_duels', COALESCE((
            SELECT jsonb_agg(to_jsonb(qd) ORDER BY qd.created_at DESC)
            FROM (
                SELECT * FROM public.quiz_duels ORDER BY created_at DESC LIMIT 60
            ) qd
        ), '[]'::jsonb),
        'pokes', COALESCE((
            SELECT jsonb_agg(to_jsonb(pk) ORDER BY pk.created_at DESC)
            FROM (
                SELECT * FROM public.pokes ORDER BY created_at DESC LIMIT 50
            ) pk
        ), '[]'::jsonb),
        'poke_mute_settings', COALESCE((
            SELECT jsonb_agg(to_jsonb(pms))
            FROM public.poke_mute_settings pms
            WHERE pms.user_id = v_uid
        ), '[]'::jsonb),
        'chapter_polls', COALESCE((
            SELECT jsonb_agg(to_jsonb(cpoll) ORDER BY cpoll.created_at ASC)
            FROM public.chapter_polls cpoll
        ), '[]'::jsonb),
        'chapter_poll_votes', COALESCE((
            SELECT jsonb_agg(to_jsonb(cpv))
            FROM public.chapter_poll_votes cpv
        ), '[]'::jsonb),
        'debate_threads', COALESCE((
            SELECT jsonb_agg(to_jsonb(dt) ORDER BY dt.created_at ASC)
            FROM public.debate_threads dt
        ), '[]'::jsonb),
        'debate_comments', COALESCE((
            SELECT jsonb_agg(to_jsonb(dc) ORDER BY dc.created_at DESC)
            FROM (
                SELECT * FROM public.debate_comments ORDER BY created_at DESC LIMIT 80
            ) dc
        ), '[]'::jsonb),
        'circle_discussions', COALESCE((
            SELECT jsonb_agg(to_jsonb(cd) ORDER BY cd.is_pinned DESC, cd.created_at DESC)
            FROM (
                SELECT * FROM public.circle_discussions ORDER BY is_pinned DESC, created_at DESC LIMIT 150
            ) cd
        ), '[]'::jsonb),
        'member_messages', COALESCE((
            SELECT jsonb_agg(to_jsonb(mm) ORDER BY mm.created_at DESC)
            FROM (
                SELECT *
                FROM public.member_messages
                WHERE sender_id = v_uid OR receiver_id = v_uid
                ORDER BY created_at DESC
                LIMIT 80
            ) mm
        ), '[]'::jsonb),
        'reading_highlights', COALESCE((
            SELECT jsonb_agg(to_jsonb(rh) ORDER BY rh.created_at DESC)
            FROM (
                SELECT * FROM public.reading_highlights ORDER BY created_at DESC LIMIT 80
            ) rh
        ), '[]'::jsonb),
        'physical_book_orders', COALESCE((
            SELECT jsonb_agg(to_jsonb(pbo) ORDER BY pbo.created_at DESC)
            FROM (
                SELECT *
                FROM public.physical_book_orders
                WHERE user_id = v_uid
                ORDER BY created_at DESC
                LIMIT 30
            ) pbo
        ), '[]'::jsonb),
        'wallet_transactions', COALESCE((
            SELECT jsonb_agg(to_jsonb(wt) ORDER BY wt.created_at DESC)
            FROM (
                SELECT *
                FROM public.wallet_transactions
                WHERE user_id = v_uid
                ORDER BY created_at DESC
                LIMIT 40
            ) wt
        ), '[]'::jsonb),
        'online_sessions', COALESCE((
            SELECT jsonb_agg(to_jsonb(os) ORDER BY os.scheduled_at ASC)
            FROM public.online_sessions os
        ), '[]'::jsonb),
        'research_groups', COALESCE((
            SELECT jsonb_agg(to_jsonb(rg) ORDER BY rg.created_at ASC)
            FROM (
                SELECT * FROM public.research_groups ORDER BY created_at ASC LIMIT 10
            ) rg
        ), '[]'::jsonb),
        'research_group_members', COALESCE((
            SELECT jsonb_agg(jsonb_build_object('user_id', rgm.user_id))
            FROM public.research_group_members rgm
        ), '[]'::jsonb)
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_full_workspace_bootstrap_rpc() TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. Backfill cohort progression for existing circles
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN SELECT id FROM public.study_circles LOOP
        PERFORM public.evaluate_circle_chapter_progression_impl(r.id, FALSE);
    END LOOP;
END $$;
