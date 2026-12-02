-- ============================================================================
-- Migration 023: SPARC Exercise Studio 2.0 — Multi-Mode Quiz Release Engine
--   • Modes: 'instant_per_question' | 'instant_on_submit' | 'delayed_publish'
--   • Controls: answer_key_published, answer_publish_at, quiz_time_limit_minutes,
--               shuffle_options on public.chapters
--   • Strict PostgreSQL RLS lock on chapter_answer_keys until published/released
--   • RPCs: check_single_question_instant_rpc & set_chapter_quiz_settings_rpc
-- ============================================================================

-- 1. Add Quiz Mode & Answer Publish Columns to public.chapters
ALTER TABLE public.chapters
    ADD COLUMN IF NOT EXISTS quiz_mode TEXT NOT NULL DEFAULT 'instant_per_question',
    ADD COLUMN IF NOT EXISTS answer_key_published BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS answer_publish_at TIMESTAMPTZ DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS quiz_time_limit_minutes INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS shuffle_options BOOLEAN NOT NULL DEFAULT FALSE;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chapters_quiz_mode_chk'
    ) THEN
        ALTER TABLE public.chapters
            ADD CONSTRAINT chapters_quiz_mode_chk
            CHECK (quiz_mode IN ('instant_per_question', 'instant_on_submit', 'delayed_publish'));
    END IF;
END $$;

-- 2. Helper: Check whether a chapter's Answer Key & Auto-Scores are released to students
CREATE OR REPLACE FUNCTION public.is_chapter_answer_released(p_chapter_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.chapters c
        WHERE c.id = p_chapter_id
          AND (
              c.quiz_mode <> 'delayed_publish'
              OR c.answer_key_published = TRUE
              OR (c.answer_publish_at IS NOT NULL AND c.answer_publish_at <= NOW())
          )
    );
$$;

GRANT EXECUTE ON FUNCTION public.is_chapter_answer_released(UUID) TO anon, authenticated;

-- 3. Update RLS on chapter_questions (visible for all published books so Launchpad shows counts)
--    and chapter_answer_keys (strictly locked in delayed_publish mode until released!)
DROP POLICY IF EXISTS questions_select_unlocked ON public.chapter_questions;
DROP POLICY IF EXISTS questions_select_published ON public.chapter_questions;

CREATE POLICY questions_select_published ON public.chapter_questions
    FOR SELECT TO authenticated
    USING (
        public.can_author_library_content()
        OR EXISTS (
            SELECT 1 FROM public.chapters c
            JOIN public.books b ON b.id = c.book_id
            WHERE c.id = chapter_questions.chapter_id
              AND b.is_published = TRUE
        )
    );

DROP POLICY IF EXISTS guest_questions_ch1_select ON public.chapter_questions;
CREATE POLICY guest_questions_ch1_select ON public.chapter_questions
    FOR SELECT TO anon
    USING (
        EXISTS (
            SELECT 1 FROM public.chapters c
            JOIN public.books b ON b.id = c.book_id
            WHERE c.id = chapter_questions.chapter_id
              AND c.chapter_no = 1
              AND b.is_published = TRUE
              AND b.is_first_chapter_free = TRUE
        )
    );

DROP POLICY IF EXISTS answer_keys_strict_lock ON public.chapter_answer_keys;
CREATE POLICY answer_keys_strict_lock ON public.chapter_answer_keys
    FOR SELECT TO authenticated
    USING (
        public.can_author_library_content()
        OR EXISTS (
            SELECT 1 FROM public.chapter_questions cq
            JOIN public.chapters c ON c.id = cq.chapter_id
            JOIN public.study_circles sc ON sc.book_id = c.book_id
            WHERE cq.id = chapter_answer_keys.question_id
              AND sc.supervisor_id = auth.uid()
        )
        OR EXISTS (
            SELECT 1 FROM public.chapter_questions cq
            JOIN public.chapter_progress cp ON cp.chapter_id = cq.chapter_id
            WHERE cq.id = chapter_answer_keys.question_id
              AND cp.user_id = auth.uid()
              AND cp.status IN ('Exercises Submitted', 'Learning Verified')
              AND public.is_chapter_answer_released(cq.chapter_id)
        )
    );

-- 4. Instant Single-Question Check RPC (for 'instant_per_question' Practice Mode)
CREATE OR REPLACE FUNCTION public.check_single_question_instant_rpc(
    p_question_id UUID,
    p_answer TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_q public.chapter_questions%ROWTYPE;
    v_ch public.chapters%ROWTYPE;
    v_ak public.chapter_answer_keys%ROWTYPE;
    v_raw_student TEXT := TRIM(COALESCE(p_answer, ''));
    v_student_str TEXT;
    v_correct_str TEXT;
    v_token TEXT;
    v_norm_tok TEXT;
    v_opt_idx INTEGER;
    v_matched BOOLEAN := FALSE;
    v_marks INTEGER := 0;
    v_expected_pairs JSONB;
    v_student_pairs JSONB;
    v_pair_rec RECORD;
    v_pair_total INTEGER;
    v_pair_hits INTEGER;
BEGIN
    SELECT * INTO v_q FROM public.chapter_questions WHERE id = p_question_id;
    IF v_q.id IS NULL THEN
        RAISE EXCEPTION 'Question not found';
    END IF;

    SELECT * INTO v_ch FROM public.chapters WHERE id = v_q.chapter_id;
    IF v_ch.id IS NULL THEN
        RAISE EXCEPTION 'Chapter not found';
    END IF;

    -- Enforce quiz_mode security: only allow instant check when quiz_mode = 'instant_per_question'
    -- (or if answer key is already publicly released)
    IF v_ch.quiz_mode <> 'instant_per_question' AND NOT public.is_chapter_answer_released(v_ch.id) THEN
        RETURN jsonb_build_object(
            'locked', TRUE,
            'message', 'এই অনুশীলনীর উত্তর নির্ধারিত সময়ে প্রকাশিত হবে।'
        );
    END IF;

    SELECT * INTO v_ak FROM public.chapter_answer_keys WHERE question_id = v_q.id;
    v_correct_str := COALESCE(
        CASE
            WHEN v_ak.correct_answer IS NULL THEN ''
            WHEN jsonb_typeof(v_ak.correct_answer) = 'string' THEN v_ak.correct_answer#>>'{}'
            ELSE v_ak.correct_answer::TEXT
        END,
        ''
    );

    IF NOT v_q.is_auto_scored THEN
        RETURN jsonb_build_object(
            'locked', FALSE,
            'is_auto_scored', FALSE,
            'is_correct', TRUE,
            'awarded_marks', NULL,
            'max_marks', v_q.max_marks,
            'correct_answer', '',
            'explanation_bn', COALESCE(v_ak.explanation_bn, ''),
            'explanation_en', COALESCE(v_ak.explanation_en, ''),
            'model_points', COALESCE(v_ak.supervisor_model_points, '[]'::jsonb)
        );
    END IF;

    v_student_str := public.sparc_norm_answer(v_raw_student);

    IF v_student_str <> '' AND TRIM(v_correct_str) <> '' THEN
        IF v_q.category = 'matching' THEN
            SELECT COALESCE(jsonb_object_agg(m[1], LOWER(m[2])), '{}'::jsonb)
            INTO v_expected_pairs
            FROM regexp_matches(
                TRANSLATE(v_correct_str, '০১২৩৪৫৬৭৮৯', '0123456789'),
                '([0-9]+)\s*[-:=–>.)]+\s*([a-zA-Z])',
                'g'
            ) AS m;

            SELECT COUNT(*)::INTEGER INTO v_pair_total FROM jsonb_object_keys(v_expected_pairs);
            IF v_pair_total > 0 THEN
                SELECT COALESCE(jsonb_object_agg(sm[1], LOWER(sm[2])), '{}'::jsonb)
                INTO v_student_pairs
                FROM regexp_matches(
                    TRANSLATE(v_raw_student, '০১২৩৪৫৬৭৮৯', '0123456789'),
                    '([0-9]+)\s*[-:=–>.)]+\s*([a-zA-Z])',
                    'g'
                ) AS sm;

                v_pair_hits := 0;
                FOR v_pair_rec IN SELECT key, value FROM jsonb_each_text(v_expected_pairs)
                LOOP
                    IF COALESCE(v_student_pairs->>v_pair_rec.key, '') = v_pair_rec.value THEN
                        v_pair_hits := v_pair_hits + 1;
                    END IF;
                END LOOP;

                v_marks := ROUND((v_pair_hits::NUMERIC / v_pair_total::NUMERIC) * GREATEST(COALESCE(v_q.max_marks, 1), 1))::INTEGER;
                v_matched := (v_pair_hits = v_pair_total);
            END IF;
        END IF;

        IF v_marks = 0 AND NOT v_matched THEN
            FOREACH v_token IN ARRAY string_to_array(v_correct_str, '|')
            LOOP
                v_norm_tok := public.sparc_norm_answer(v_token);
                IF v_norm_tok = '' THEN CONTINUE; END IF;

                IF v_student_str = v_norm_tok THEN
                    v_matched := TRUE;
                    EXIT;
                END IF;

                IF v_q.category = 'true_false'
                   AND public.sparc_norm_bool_token(v_raw_student) = public.sparc_norm_bool_token(v_token) THEN
                    v_matched := TRUE;
                    EXIT;
                END IF;

                IF v_norm_tok IN ('a', 'b', 'c', 'd') AND jsonb_typeof(v_q.options) = 'array' THEN
                    v_opt_idx := ASCII(v_norm_tok) - ASCII('a');
                    IF v_opt_idx >= 0 AND v_opt_idx < jsonb_array_length(v_q.options) THEN
                        IF v_student_str = public.sparc_norm_answer(COALESCE(v_q.options->>v_opt_idx, '')) THEN
                            v_matched := TRUE;
                            EXIT;
                        END IF;
                    END IF;
                END IF;
            END LOOP;

            IF v_matched THEN
                v_marks := GREATEST(COALESCE(v_q.max_marks, 1), 1);
            END IF;
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'locked', FALSE,
        'is_auto_scored', TRUE,
        'is_correct', v_matched,
        'awarded_marks', v_marks,
        'max_marks', v_q.max_marks,
        'correct_answer', v_correct_str,
        'explanation_bn', COALESCE(v_ak.explanation_bn, ''),
        'explanation_en', COALESCE(v_ak.explanation_en, ''),
        'model_points', COALESCE(v_ak.supervisor_model_points, '[]'::jsonb)
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.check_single_question_instant_rpc(UUID, TEXT) TO anon, authenticated;

-- 5. Admin & Mentor Quiz Mode + 1-Click Live Answer Key Publish RPC
CREATE OR REPLACE FUNCTION public.set_chapter_quiz_settings_rpc(
    p_chapter_id UUID,
    p_quiz_mode TEXT,
    p_answer_key_published BOOLEAN DEFAULT FALSE,
    p_answer_publish_at TIMESTAMPTZ DEFAULT NULL,
    p_time_limit_minutes INTEGER DEFAULT 0,
    p_shuffle_options BOOLEAN DEFAULT FALSE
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
        shuffle_options = COALESCE(p_shuffle_options, FALSE)
    WHERE id = p_chapter_id;

    RETURN jsonb_build_object(
        'chapter_id', p_chapter_id,
        'quiz_mode', v_mode,
        'answer_key_published', COALESCE(p_answer_key_published, FALSE),
        'answer_publish_at', p_answer_publish_at,
        'quiz_time_limit_minutes', GREATEST(COALESCE(p_time_limit_minutes, 0), 0),
        'shuffle_options', COALESCE(p_shuffle_options, FALSE)
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.set_chapter_quiz_settings_rpc(UUID, TEXT, BOOLEAN, TIMESTAMPTZ, INTEGER, BOOLEAN) TO authenticated;

-- 6. Include Chapter 1 questions in Guest Catalog Bootstrap RPC so Guest Preview also sees Exercise Studio 2.0!
CREATE OR REPLACE FUNCTION public.get_guest_catalog_bootstrap_rpc()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
    SELECT jsonb_build_object(
        'app_customization', (
            SELECT to_jsonb(ac) FROM public.app_customization ac WHERE ac.id = 'global' LIMIT 1
        ),
        'books', COALESCE((
            SELECT jsonb_agg(to_jsonb(b) ORDER BY b.created_at ASC)
            FROM public.books b
            WHERE b.is_published = TRUE
        ), '[]'::jsonb),
        'chapters', COALESCE((
            SELECT jsonb_agg(to_jsonb(c) ORDER BY c.chapter_no ASC)
            FROM public.chapters c
            WHERE c.chapter_no = 1
        ), '[]'::jsonb),
        'chapter_questions', COALESCE((
            SELECT jsonb_agg(to_jsonb(q) ORDER BY q.question_no ASC)
            FROM public.chapter_questions q
            JOIN public.chapters c ON c.id = q.chapter_id
            WHERE c.chapter_no = 1
        ), '[]'::jsonb)
    );
$$;

GRANT EXECUTE ON FUNCTION public.get_guest_catalog_bootstrap_rpc() TO anon, authenticated;
