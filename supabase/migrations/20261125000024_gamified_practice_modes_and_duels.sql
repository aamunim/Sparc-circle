-- ============================================================================
-- Migration 024: SPARC Gamified Practice Arcade & 1v1 Peer Quiz Duels (v4.8.0)
--   • Chapters: arcade_enabled toggle
--   • Tables: public.gamified_practice_runs, public.quiz_duels (with Realtime)
--   • Exam-Mode Integrity Guard: get_arcade_practice_deck_rpc blocks question
--     answer leakage when chapter is in locked 'delayed_publish' exam mode
--   • RPCs: complete_gamified_practice_rpc (daily 150 XP cap + badges),
--           create_quiz_duel_rpc, submit_quiz_duel_response_rpc
--   • Bootstrap: extends get_full_workspace_bootstrap_rpc with runs & duels
-- ============================================================================

-- 1. Chapter Arcade Toggle Column
ALTER TABLE public.chapters
    ADD COLUMN IF NOT EXISTS arcade_enabled BOOLEAN NOT NULL DEFAULT TRUE;

-- Extend set_chapter_quiz_settings_rpc with optional p_arcade_enabled (default TRUE)
DROP FUNCTION IF EXISTS public.set_chapter_quiz_settings_rpc(UUID, TEXT, BOOLEAN, TIMESTAMPTZ, INTEGER, BOOLEAN);

CREATE OR REPLACE FUNCTION public.set_chapter_quiz_settings_rpc(
    p_chapter_id UUID,
    p_quiz_mode TEXT,
    p_answer_key_published BOOLEAN DEFAULT FALSE,
    p_answer_publish_at TIMESTAMPTZ DEFAULT NULL,
    p_time_limit_minutes INTEGER DEFAULT 0,
    p_shuffle_options BOOLEAN DEFAULT FALSE,
    p_arcade_enabled BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_ch public.chapters%ROWTYPE;
    v_mode TEXT := LOWER(TRIM(COALESCE(p_quiz_mode, 'instant_per_question')));
    v_is_circle_mentor BOOLEAN := FALSE;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    SELECT * INTO v_ch FROM public.chapters WHERE id = p_chapter_id;
    IF v_ch.id IS NULL THEN
        RAISE EXCEPTION 'অধ্যায়টি খুঁজে পাওয়া যায়নি।';
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.study_circles sc
        WHERE sc.book_id = v_ch.book_id AND sc.supervisor_id = v_uid
    ) INTO v_is_circle_mentor;

    IF NOT public.can_author_library_content() AND NOT v_is_circle_mentor THEN
        RAISE EXCEPTION 'শুধুমাত্র অ্যাডমিন, SPARC প্রতিনিধি বা মেন্টর কুইজ মোড ও উত্তরপত্র প্রকাশ নিয়ন্ত্রণ করতে পারেন।';
    END IF;

    IF v_mode NOT IN ('instant_per_question', 'instant_on_submit', 'delayed_publish') THEN
        v_mode := 'instant_per_question';
    END IF;

    UPDATE public.chapters
    SET
        quiz_mode = v_mode,
        answer_key_published = COALESCE(p_answer_key_published, FALSE),
        answer_publish_at = p_answer_publish_at,
        quiz_time_limit_minutes = GREATEST(COALESCE(p_time_limit_minutes, 0), 0),
        shuffle_options = COALESCE(p_shuffle_options, FALSE),
        arcade_enabled = COALESCE(p_arcade_enabled, TRUE)
    WHERE id = p_chapter_id;

    RETURN jsonb_build_object(
        'chapter_id', p_chapter_id,
        'quiz_mode', v_mode,
        'answer_key_published', COALESCE(p_answer_key_published, FALSE),
        'answer_publish_at', p_answer_publish_at,
        'quiz_time_limit_minutes', GREATEST(COALESCE(p_time_limit_minutes, 0), 0),
        'shuffle_options', COALESCE(p_shuffle_options, FALSE),
        'arcade_enabled', COALESCE(p_arcade_enabled, TRUE)
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.set_chapter_quiz_settings_rpc(UUID, TEXT, BOOLEAN, TIMESTAMPTZ, INTEGER, BOOLEAN, BOOLEAN) TO authenticated;

-- 2. Gamified Practice Runs Table
CREATE TABLE IF NOT EXISTS public.gamified_practice_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    circle_id UUID REFERENCES public.study_circles(id) ON DELETE SET NULL,
    chapter_id UUID NOT NULL REFERENCES public.chapters(id) ON DELETE CASCADE,
    mode TEXT NOT NULL CHECK (mode IN ('blitz', 'survival', 'boss_review', 'puzzle', 'flashcard', 'duel')),
    correct_count INTEGER NOT NULL DEFAULT 0,
    total_questions INTEGER NOT NULL DEFAULT 0,
    max_combo INTEGER NOT NULL DEFAULT 1,
    hearts_left INTEGER NOT NULL DEFAULT 3,
    duration_seconds INTEGER NOT NULL DEFAULT 0,
    xp_awarded INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_gamified_runs_chapter ON public.gamified_practice_runs(chapter_id, xp_awarded DESC);
CREATE INDEX IF NOT EXISTS idx_gamified_runs_circle ON public.gamified_practice_runs(circle_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_gamified_runs_user_day ON public.gamified_practice_runs(user_id, created_at DESC);

ALTER TABLE public.gamified_practice_runs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS gamified_runs_select_authed ON public.gamified_practice_runs;
CREATE POLICY gamified_runs_select_authed ON public.gamified_practice_runs
    FOR SELECT TO authenticated
    USING (TRUE);

DROP POLICY IF EXISTS gamified_runs_insert_own ON public.gamified_practice_runs;
CREATE POLICY gamified_runs_insert_own ON public.gamified_practice_runs
    FOR INSERT TO authenticated
    WITH CHECK (user_id = auth.uid());

-- 3. 1v1 Peer Quiz Duels Table
CREATE TABLE IF NOT EXISTS public.quiz_duels (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    circle_id UUID REFERENCES public.study_circles(id) ON DELETE CASCADE,
    chapter_id UUID NOT NULL REFERENCES public.chapters(id) ON DELETE CASCADE,
    challenger_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    opponent_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    question_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
    challenger_score INTEGER NOT NULL DEFAULT 0,
    challenger_time_sec INTEGER NOT NULL DEFAULT 0,
    opponent_score INTEGER DEFAULT NULL,
    opponent_time_sec INTEGER DEFAULT NULL,
    total_questions INTEGER NOT NULL DEFAULT 5,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed')),
    winner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ DEFAULT NULL
);

CREATE INDEX IF NOT EXISTS idx_quiz_duels_users ON public.quiz_duels(opponent_id, challenger_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_quiz_duels_circle ON public.quiz_duels(circle_id, created_at DESC);

ALTER TABLE public.quiz_duels ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS quiz_duels_select_authed ON public.quiz_duels;
CREATE POLICY quiz_duels_select_authed ON public.quiz_duels
    FOR SELECT TO authenticated
    USING (
        challenger_id = auth.uid()
        OR opponent_id = auth.uid()
        OR public.can_author_library_content()
        OR EXISTS (
            SELECT 1 FROM public.study_circle_members scm
            WHERE scm.circle_id = quiz_duels.circle_id
              AND scm.user_id = auth.uid()
              AND scm.invite_status = 'joined'
        )
    );

-- Add both tables to Realtime Publication
DO $$
DECLARE
    v_tbl TEXT;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        FOREACH v_tbl IN ARRAY ARRAY['gamified_practice_runs', 'quiz_duels']
        LOOP
            IF NOT EXISTS (
                SELECT 1 FROM pg_publication_tables
                WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = v_tbl
            ) THEN
                EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_tbl);
            END IF;
        END LOOP;
    END IF;
END $$;

-- 4. Safe Arcade Deck Loader RPC (Exam-Mode Integrity Guard!)
CREATE OR REPLACE FUNCTION public.get_arcade_practice_deck_rpc(p_chapter_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_ch public.chapters%ROWTYPE;
    v_released BOOLEAN;
BEGIN
    SELECT * INTO v_ch FROM public.chapters WHERE id = p_chapter_id;
    IF v_ch.id IS NULL THEN
        RAISE EXCEPTION 'অধ্যায়টি খুঁজে পাওয়া যায়নি।';
    END IF;

    v_released := public.is_chapter_answer_released(v_ch.id);

    -- If chapter is in locked 'delayed_publish' exam mode and answers are NOT yet released,
    -- guard exam integrity: return flash_notes & key_terms only, zero answer keys!
    IF NOT v_released THEN
        RETURN jsonb_build_object(
            'locked_for_exam', TRUE,
            'arcade_enabled', v_ch.arcade_enabled,
            'flash_notes', COALESCE(to_jsonb(v_ch.flash_notes), '[]'::jsonb),
            'key_terms', COALESCE(v_ch.key_terms, '[]'::jsonb),
            'questions', '[]'::jsonb
        );
    END IF;

    RETURN jsonb_build_object(
        'locked_for_exam', FALSE,
        'arcade_enabled', v_ch.arcade_enabled,
        'flash_notes', COALESCE(to_jsonb(v_ch.flash_notes), '[]'::jsonb),
        'key_terms', COALESCE(v_ch.key_terms, '[]'::jsonb),
        'questions', COALESCE((
            SELECT jsonb_agg(
                jsonb_build_object(
                    'id', q.id,
                    'question_no', q.question_no,
                    'section_code', q.section_code,
                    'category', q.category,
                    'max_marks', q.max_marks,
                    'prompt_bn', q.prompt_bn,
                    'prompt_en', q.prompt_en,
                    'book_page_ref', q.book_page_ref,
                    'options', q.options,
                    'correct_answer', COALESCE(
                        CASE
                            WHEN ak.correct_answer IS NULL THEN ''
                            WHEN jsonb_typeof(ak.correct_answer) = 'string' THEN ak.correct_answer#>>'{}'
                            ELSE ak.correct_answer::TEXT
                        END,
                        ''
                    ),
                    'explanation_bn', COALESCE(ak.explanation_bn, '')
                )
                ORDER BY q.question_no ASC
            )
            FROM public.chapter_questions q
            LEFT JOIN public.chapter_answer_keys ak ON ak.question_id = q.id
            WHERE q.chapter_id = v_ch.id
              AND q.is_auto_scored = TRUE
        ), '[]'::jsonb)
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_arcade_practice_deck_rpc(UUID) TO anon, authenticated;

-- 5. Complete Gamified Practice Run RPC (Daily 150 XP Fair-Play Cap + Badges)
CREATE OR REPLACE FUNCTION public.complete_gamified_practice_rpc(
    p_chapter_id UUID,
    p_circle_id UUID DEFAULT NULL,
    p_mode TEXT DEFAULT 'blitz',
    p_correct_count INTEGER DEFAULT 0,
    p_total_questions INTEGER DEFAULT 0,
    p_max_combo INTEGER DEFAULT 1,
    p_hearts_left INTEGER DEFAULT 3,
    p_duration_seconds INTEGER DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_safe_mode TEXT := LOWER(TRIM(COALESCE(p_mode, 'blitz')));
    v_raw_xp INTEGER;
    v_today_xp INTEGER;
    v_final_xp INTEGER;
    v_badge TEXT := NULL;
    v_run_id UUID;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    IF v_safe_mode NOT IN ('blitz', 'survival', 'boss_review', 'puzzle', 'flashcard', 'duel') THEN
        v_safe_mode := 'blitz';
    END IF;

    -- Base XP calculation
    v_raw_xp := GREATEST(COALESCE(p_correct_count, 0), 0) * 5
        + GREATEST(COALESCE(p_max_combo, 1) - 1, 0) * 3;

    IF v_safe_mode = 'survival' AND COALESCE(p_hearts_left, 0) >= 3 AND COALESCE(p_correct_count, 0) >= 3 THEN
        v_raw_xp := v_raw_xp + 25;
        v_badge := 'Flawless Scholar';
    ELSIF v_safe_mode = 'blitz' AND COALESCE(p_correct_count, 0) >= 5 THEN
        v_raw_xp := v_raw_xp + 15;
        v_badge := 'Blitz Star';
    ELSIF v_safe_mode = 'boss_review' AND COALESCE(p_correct_count, 0) >= GREATEST(COALESCE(p_total_questions, 1), 1) THEN
        v_raw_xp := v_raw_xp + 20;
        v_badge := 'Boss Slayer';
    ELSIF v_safe_mode = 'puzzle' AND COALESCE(p_correct_count, 0) >= 3 THEN
        v_raw_xp := v_raw_xp + 15;
        v_badge := 'Puzzle Master';
    ELSIF v_safe_mode = 'flashcard' AND COALESCE(p_total_questions, 0) >= 3 THEN
        v_raw_xp := GREATEST(v_raw_xp, 15);
    END IF;

    v_raw_xp := LEAST(GREATEST(v_raw_xp, 5), 80);

    -- Enforce daily 150 XP fair-play cap on Arcade Runs
    SELECT COALESCE(SUM(xp_awarded), 0)::INTEGER
    INTO v_today_xp
    FROM public.gamified_practice_runs
    WHERE user_id = v_uid
      AND created_at >= DATE_TRUNC('day', NOW());

    v_final_xp := GREATEST(LEAST(v_raw_xp, 150 - v_today_xp), 0);

    INSERT INTO public.gamified_practice_runs (
        user_id,
        circle_id,
        chapter_id,
        mode,
        correct_count,
        total_questions,
        max_combo,
        hearts_left,
        duration_seconds,
        xp_awarded
    )
    VALUES (
        v_uid,
        p_circle_id,
        p_chapter_id,
        v_safe_mode,
        GREATEST(COALESCE(p_correct_count, 0), 0),
        GREATEST(COALESCE(p_total_questions, 0), 0),
        GREATEST(COALESCE(p_max_combo, 1), 1),
        GREATEST(COALESCE(p_hearts_left, 0), 0),
        GREATEST(COALESCE(p_duration_seconds, 0), 0),
        v_final_xp
    )
    RETURNING id INTO v_run_id;

    UPDATE public.profiles
    SET
        gamification_points = gamification_points + v_final_xp,
        earned_badges = CASE
            WHEN v_badge IS NOT NULL AND NOT (v_badge = ANY(earned_badges))
            THEN array_append(earned_badges, v_badge)
            ELSE earned_badges
        END
    WHERE id = v_uid;

    RETURN jsonb_build_object(
        'run_id', v_run_id,
        'xp_awarded', v_final_xp,
        'daily_xp_used', v_today_xp + v_final_xp,
        'daily_xp_cap', 150,
        'unlocked_badge', v_badge
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.complete_gamified_practice_rpc(UUID, UUID, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER) TO authenticated;

-- 6. 1v1 Peer Quiz Duel Challenge & Response RPCs
CREATE OR REPLACE FUNCTION public.create_quiz_duel_rpc(
    p_chapter_id UUID,
    p_opponent_id UUID,
    p_circle_id UUID DEFAULT NULL,
    p_question_ids JSONB DEFAULT '[]'::jsonb,
    p_challenger_score INTEGER DEFAULT 0,
    p_challenger_time_sec INTEGER DEFAULT 0,
    p_total_questions INTEGER DEFAULT 5
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_duel_id UUID;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;
    IF p_opponent_id IS NULL OR p_opponent_id = v_uid THEN
        RAISE EXCEPTION 'অনুগ্রহ করে একজন সহপাঠীকে প্রতিপক্ষ হিসেবে নির্বাচন করুন।';
    END IF;

    INSERT INTO public.quiz_duels (
        circle_id,
        chapter_id,
        challenger_id,
        opponent_id,
        question_ids,
        challenger_score,
        challenger_time_sec,
        total_questions,
        status
    )
    VALUES (
        p_circle_id,
        p_chapter_id,
        v_uid,
        p_opponent_id,
        COALESCE(p_question_ids, '[]'::jsonb),
        GREATEST(COALESCE(p_challenger_score, 0), 0),
        GREATEST(COALESCE(p_challenger_time_sec, 0), 0),
        GREATEST(COALESCE(p_total_questions, 5), 1),
        'pending'
    )
    RETURNING id INTO v_duel_id;

    UPDATE public.profiles
    SET gamification_points = gamification_points + 10
    WHERE id = v_uid;

    RETURN jsonb_build_object(
        'duel_id', v_duel_id,
        'xp_awarded', 10
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_quiz_duel_rpc(UUID, UUID, UUID, JSONB, INTEGER, INTEGER, INTEGER) TO authenticated;

CREATE OR REPLACE FUNCTION public.submit_quiz_duel_response_rpc(
    p_duel_id UUID,
    p_score INTEGER,
    p_time_sec INTEGER
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_duel public.quiz_duels%ROWTYPE;
    v_winner UUID := NULL;
    v_bonus_xp INTEGER := 15;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    SELECT * INTO v_duel FROM public.quiz_duels WHERE id = p_duel_id;
    IF v_duel.id IS NULL THEN
        RAISE EXCEPTION 'ডুয়েল চ্যালেঞ্জটি খুঁজে পাওয়া যায়নি।';
    END IF;
    IF v_duel.opponent_id <> v_uid THEN
        RAISE EXCEPTION 'শুধুমাত্র আমন্ত্রিত প্রতিপক্ষ এই ডুয়েলের উত্তর জমা দিতে পারবেন।';
    END IF;
    IF v_duel.status = 'completed' THEN
        RETURN jsonb_build_object(
            'duel_id', v_duel.id,
            'winner_id', v_duel.winner_id,
            'already_completed', TRUE
        );
    END IF;

    IF p_score > v_duel.challenger_score THEN
        v_winner := v_uid;
    ELSIF p_score < v_duel.challenger_score THEN
        v_winner := v_duel.challenger_id;
    ELSE
        -- Tie-breaker: faster completion time wins
        IF p_time_sec < v_duel.challenger_time_sec THEN
            v_winner := v_uid;
        ELSIF p_time_sec > v_duel.challenger_time_sec THEN
            v_winner := v_duel.challenger_id;
        ELSE
            v_winner := NULL;
        END IF;
    END IF;

    UPDATE public.quiz_duels
    SET
        opponent_score = GREATEST(COALESCE(p_score, 0), 0),
        opponent_time_sec = GREATEST(COALESCE(p_time_sec, 0), 0),
        status = 'completed',
        winner_id = v_winner,
        completed_at = NOW()
    WHERE id = p_duel_id;

    -- Award winner +35 XP & 'Duel Champion' badge; opponent gets +15 participation XP
    IF v_winner IS NOT NULL THEN
        UPDATE public.profiles
        SET
            gamification_points = gamification_points + 35,
            earned_badges = CASE
                WHEN NOT ('Duel Champion' = ANY(earned_badges))
                THEN array_append(earned_badges, 'Duel Champion')
                ELSE earned_badges
            END
        WHERE id = v_winner;

        IF v_winner <> v_uid THEN
            UPDATE public.profiles
            SET gamification_points = gamification_points + 15
            WHERE id = v_uid;
        END IF;
    ELSE
        UPDATE public.profiles
        SET gamification_points = gamification_points + 20
        WHERE id IN (v_duel.challenger_id, v_duel.opponent_id);
    END IF;

    IF v_winner = v_uid THEN
        v_bonus_xp := 35;
    END IF;

    RETURN jsonb_build_object(
        'duel_id', v_duel.id,
        'winner_id', v_winner,
        'xp_awarded', v_bonus_xp
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.submit_quiz_duel_response_rpc(UUID, INTEGER, INTEGER) TO authenticated;

-- 7. Upgrade 1-Call Workspace Bootstrap RPC with Gamified Runs & Quiz Duels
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
