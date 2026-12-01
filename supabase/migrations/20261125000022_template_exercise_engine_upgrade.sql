-- ============================================================================
-- Migration 022: Full 10-Type SPARC Template Exercise Engine & Partial-Credit
--                Matching / Bilingual Fill-in-the-Blank Auto-Grader
-- ============================================================================

-- 1. Add exercise_submissions to supabase_realtime so per-question scores push live
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
       AND NOT EXISTS (
           SELECT 1 FROM pg_publication_tables
           WHERE pubname = 'supabase_realtime'
             AND schemaname = 'public'
             AND tablename = 'exercise_submissions'
       ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.exercise_submissions;
    END IF;
END $$;

-- 2. Helper: Normalize text token (Bengali digits -> ASCII digits, trim punctuation/spaces)
CREATE OR REPLACE FUNCTION public.sparc_norm_answer(p_raw TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT LOWER(
        TRIM(
            BOTH ' .,;:!?"''()[]{}' FROM
            REGEXP_REPLACE(
                TRANSLATE(COALESCE(p_raw, ''), '০১২৩৪৫৬৭৮৯', '0123456789'),
                '\s+', ' ', 'g'
            )
        )
    );
$$;

-- 3. Helper: Normalize True/False token across English & Bengali
CREATE OR REPLACE FUNCTION public.sparc_norm_bool_token(p_raw TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v TEXT := public.sparc_norm_answer(p_raw);
BEGIN
    IF v IN ('true', 't', 'yes', '1', 'সত্য', 'হ্যাঁ', 'ঠিক', 'সত্য true', '✓ সত্য true') THEN
        RETURN 'true';
    END IF;
    IF v IN ('false', 'f', 'no', '0', 'মিথ্যা', 'না', 'ভুল', 'মিথ্যা false', '✗ মিথ্যা false') THEN
        RETURN 'false';
    END IF;
    RETURN v;
END;
$$;

-- 4. Upgrade submit_chapter_exercises for all 10 SPARC Template Question Types:
--    A: fill_blank (pipe synonyms, Bengali/English digits, punctuation-tolerant)
--    B: one_word   (case/punctuation-insensitive, pipe synonyms)
--    C: mcq        (exact option text OR A/B/C/D letter mapping)
--    D: true_false (True/সত্য <-> False/মিথ্যা bilingual equivalence)
--    E: matching   (order-independent pair parsing '1-c, 2-d, 3-a, 4-b' with partial credit!)
--    F..J: short_answer, compare, scenario, application, critical_thinking (Mentor-graded)
CREATE OR REPLACE FUNCTION public.submit_chapter_exercises(
    p_progress_id UUID,
    p_answers JSONB,
    p_is_reattempt BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_progress public.chapter_progress%ROWTYPE;
    v_item JSONB;
    v_q public.chapter_questions%ROWTYPE;
    v_correct JSONB;
    v_correct_str TEXT;
    v_raw_student TEXT;
    v_student_str TEXT;
    v_token TEXT;
    v_norm_tok TEXT;
    v_matched BOOLEAN;
    v_opt_idx INTEGER;
    v_auto_total INTEGER := 0;
    v_genuineness_ok BOOLEAN := TRUE;
    v_attempt INTEGER := 1;
    v_marks INTEGER;
    v_expected_pairs JSONB;
    v_student_pairs JSONB;
    v_pair_rec RECORD;
    v_pair_total INTEGER;
    v_pair_hits INTEGER;
    v_awarded_map JSONB := '{}'::jsonb;
BEGIN
    SELECT * INTO v_progress
    FROM public.chapter_progress
    WHERE id = p_progress_id AND user_id = auth.uid();

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Progress record not found';
    END IF;

    IF NOT p_is_reattempt THEN
        IF v_progress.status NOT IN ('Reading Completed', 'Exercises Submitted', 'Learning Verified') THEN
            RAISE EXCEPTION 'অনুশীলনী জমা দেওয়ার আগে পড়া শেষের ঘোষণা দিন।';
        END IF;
    ELSE
        IF v_progress.reattempt_used THEN
            RAISE EXCEPTION 'অটো-স্কোরড অংশে শুধুমাত্র একবার রি-অ্যাটেম্পট করা যায়।';
        END IF;
        v_attempt := 2;
    END IF;

    FOR v_item IN SELECT * FROM jsonb_array_elements(p_answers)
    LOOP
        SELECT * INTO v_q
        FROM public.chapter_questions
        WHERE id = (v_item->>'question_id')::UUID
          AND chapter_id = v_progress.chapter_id;

        IF v_q.id IS NULL THEN
            CONTINUE;
        END IF;

        IF p_is_reattempt AND NOT v_q.is_auto_scored THEN
            CONTINUE;
        END IF;

        v_raw_student := TRIM(COALESCE(v_item->>'answer', ''));
        v_marks := NULL;

        IF v_q.is_auto_scored THEN
            SELECT correct_answer INTO v_correct
            FROM public.chapter_answer_keys
            WHERE question_id = v_q.id;

            v_correct_str := COALESCE(
                CASE
                    WHEN jsonb_typeof(v_correct) = 'string' THEN v_correct#>>'{}'
                    ELSE v_correct::TEXT
                END,
                ''
            );

            v_student_str := public.sparc_norm_answer(v_raw_student);
            v_matched := FALSE;
            v_marks := 0;

            IF v_student_str <> '' AND TRIM(v_correct_str) <> '' THEN
                -- Special Case 1: Matching (Section E) — Partial Credit per Matched Pair!
                IF v_q.category = 'matching' THEN
                    SELECT COALESCE(jsonb_object_agg(m[1], LOWER(m[2])), '{}'::jsonb)
                    INTO v_expected_pairs
                    FROM regexp_matches(
                        TRANSLATE(v_correct_str, '০১২৩৪৫৬৭৮৯', '0123456789'),
                        '([0-9]+)\s*[-:=–>.)]+\s*([a-zA-Z])',
                        'g'
                    ) AS m;

                    SELECT COUNT(*)::INTEGER
                    INTO v_pair_total
                    FROM jsonb_object_keys(v_expected_pairs);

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

                -- General Pipe-Synonym, True/False & MCQ Letter Matching (used for A..D, or fallback for E)
                IF v_marks = 0 AND NOT v_matched THEN
                    FOREACH v_token IN ARRAY string_to_array(v_correct_str, '|')
                    LOOP
                        v_norm_tok := public.sparc_norm_answer(v_token);
                        IF v_norm_tok = '' THEN
                            CONTINUE;
                        END IF;

                        -- Direct normalized match (Fill in Blank, One Word, MCQ text)
                        IF v_student_str = v_norm_tok THEN
                            v_matched := TRUE;
                            EXIT;
                        END IF;

                        -- True/False bilingual match ('True' == 'সত্য', 'False' == 'মিথ্যা')
                        IF v_q.category = 'true_false'
                           AND public.sparc_norm_bool_token(v_raw_student) = public.sparc_norm_bool_token(v_token) THEN
                            v_matched := TRUE;
                            EXIT;
                        END IF;

                        -- MCQ option letter match ('a'->0, 'b'->1, 'c'->2, 'd'->3)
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

            v_auto_total := v_auto_total + COALESCE(v_marks, 0);
            IF COALESCE(v_marks, 0) = 0 AND v_q.is_genuineness_check THEN
                v_genuineness_ok := FALSE;
            END IF;
            v_awarded_map := v_awarded_map || jsonb_build_object(v_q.id::TEXT, COALESCE(v_marks, 0));
        END IF;

        INSERT INTO public.exercise_submissions (
            progress_id, question_id, attempt_no, answer_payload, is_locked, awarded_marks
        )
        VALUES (
            p_progress_id, v_q.id, v_attempt, to_jsonb(v_raw_student), TRUE, v_marks
        )
        ON CONFLICT (progress_id, question_id, attempt_no) DO UPDATE SET
            answer_payload = EXCLUDED.answer_payload,
            awarded_marks = EXCLUDED.awarded_marks;
    END LOOP;

    IF NOT p_is_reattempt THEN
        UPDATE public.chapter_progress
        SET status = CASE WHEN status = 'Learning Verified' THEN 'Learning Verified'::progress_status ELSE 'Exercises Submitted'::progress_status END,
            exercises_submitted_at = COALESCE(exercises_submitted_at, NOW()),
            first_auto_score = COALESCE(first_auto_score, v_auto_total),
            auto_score = v_auto_total,
            genuineness_passed = v_genuineness_ok,
            updated_at = NOW()
        WHERE id = p_progress_id;
    ELSE
        UPDATE public.chapter_progress
        SET auto_score = v_auto_total,
            reattempt_used = TRUE,
            genuineness_passed = v_genuineness_ok,
            updated_at = NOW()
        WHERE id = p_progress_id;
    END IF;

    RETURN jsonb_build_object(
        'auto_score', v_auto_total,
        'genuineness_passed', v_genuineness_ok,
        'attempt_no', v_attempt,
        'awarded_by_question', v_awarded_map
    );
END;
$$;

-- 5. Ensure get_full_workspace_bootstrap_rpc orders exercise_submissions by attempt_no ASC
--    so latest reattempt answers & awarded_marks always take precedence on client hydration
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
            SELECT jsonb_agg(to_jsonb(es) ORDER BY es.attempt_no ASC, es.submitted_at ASC)
            FROM public.exercise_submissions es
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

-- 6. Upgrade upsert_chapter_question_rpc so Sections A..J map to all 10 SPARC Template Categories
CREATE OR REPLACE FUNCTION public.upsert_chapter_question_rpc(
    p_book_id UUID,
    p_chapter_no INTEGER,
    p_is_auto_scored BOOLEAN,
    p_section_code TEXT,
    p_prompt_bn TEXT,
    p_options JSONB DEFAULT '[]'::jsonb,
    p_correct_answer TEXT DEFAULT '',
    p_explanation_bn TEXT DEFAULT '',
    p_model_points JSONB DEFAULT '[]'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_ch_id UUID;
    v_next_qno INTEGER;
    v_sec CHAR(1);
    v_cat question_category;
    v_marks INTEGER;
    v_qid UUID;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;
    IF p_prompt_bn IS NULL OR TRIM(p_prompt_bn) = '' THEN
        RAISE EXCEPTION 'Question prompt is required';
    END IF;

    SELECT id INTO v_ch_id
    FROM public.chapters
    WHERE book_id = p_book_id AND chapter_no = GREATEST(COALESCE(p_chapter_no, 1), 1)
    LIMIT 1;

    IF v_ch_id IS NULL THEN
        RAISE EXCEPTION 'Chapter not found for book';
    END IF;

    SELECT COALESCE(MAX(question_no), 0) + 1 INTO v_next_qno
    FROM public.chapter_questions
    WHERE chapter_id = v_ch_id;

    IF COALESCE(p_is_auto_scored, TRUE) THEN
        v_sec := CASE WHEN UPPER(LEFT(COALESCE(p_section_code, 'C'), 1)) IN ('A','B','C','D','E')
                      THEN UPPER(LEFT(p_section_code, 1))
                      ELSE 'C' END;
        v_cat := CASE v_sec
            WHEN 'A' THEN 'fill_blank'::question_category
            WHEN 'B' THEN 'one_word'::question_category
            WHEN 'D' THEN 'true_false'::question_category
            WHEN 'E' THEN 'matching'::question_category
            ELSE 'mcq'::question_category
        END;
        v_marks := CASE WHEN v_sec = 'E' THEN 4 ELSE 1 END;
    ELSE
        v_sec := CASE WHEN UPPER(LEFT(COALESCE(p_section_code, 'H'), 1)) IN ('F','G','H','I','J')
                      THEN UPPER(LEFT(p_section_code, 1))
                      ELSE 'H' END;
        v_cat := CASE v_sec
            WHEN 'F' THEN 'short_answer'::question_category
            WHEN 'G' THEN 'compare'::question_category
            WHEN 'I' THEN 'application'::question_category
            WHEN 'J' THEN 'critical_thinking'::question_category
            ELSE 'scenario'::question_category
        END;
        v_marks := 3;
    END IF;

    INSERT INTO public.chapter_questions (
        chapter_id, question_no, section_code, category,
        is_auto_scored, is_genuineness_check, max_marks,
        prompt_bn, prompt_en, options
    )
    VALUES (
        v_ch_id,
        v_next_qno,
        v_sec,
        v_cat,
        COALESCE(p_is_auto_scored, TRUE),
        FALSE,
        v_marks,
        TRIM(p_prompt_bn),
        '',
        CASE
            WHEN v_sec = 'D' AND jsonb_array_length(COALESCE(p_options, '[]'::jsonb)) = 0
            THEN '["True","False"]'::jsonb
            ELSE COALESCE(p_options, '[]'::jsonb)
        END
    )
    RETURNING id INTO v_qid;

    INSERT INTO public.chapter_answer_keys (
        question_id, correct_answer, explanation_bn, explanation_en, supervisor_model_points
    )
    VALUES (
        v_qid,
        to_jsonb(COALESCE(p_correct_answer, '')),
        COALESCE(p_explanation_bn, ''),
        '',
        COALESCE(p_model_points, '[]'::jsonb)
    )
    ON CONFLICT (question_id) DO UPDATE SET
        correct_answer = EXCLUDED.correct_answer,
        explanation_bn = EXCLUDED.explanation_bn,
        supervisor_model_points = EXCLUDED.supervisor_model_points;

    -- Recalculate chapter total_marks & pass_marks dynamically
    UPDATE public.chapters c
    SET
        total_marks = GREATEST((SELECT COALESCE(SUM(max_marks), 0)::INTEGER FROM public.chapter_questions WHERE chapter_id = v_ch_id), 1),
        pass_marks = CEIL(GREATEST((SELECT COALESCE(SUM(max_marks), 0)::INTEGER FROM public.chapter_questions WHERE chapter_id = v_ch_id), 1) * 0.60)::INTEGER
    WHERE c.id = v_ch_id;

    RETURN jsonb_build_object('question_id', v_qid, 'question_no', v_next_qno, 'category', v_cat::TEXT);
END;
$$;

GRANT EXECUTE ON FUNCTION public.upsert_chapter_question_rpc(UUID, INTEGER, BOOLEAN, TEXT, TEXT, JSONB, TEXT, TEXT, JSONB) TO authenticated;

-- 7. Upgrade import_exercise_template_rpc to map Sections A..J to all 10 SPARC Template Categories
CREATE OR REPLACE FUNCTION public.import_exercise_template_rpc(
    p_book_id UUID,
    p_chapter_no INTEGER,
    p_title TEXT,
    p_type TEXT DEFAULT 'standard',
    p_total_pages INTEGER DEFAULT 24,
    p_flash_notes JSONB DEFAULT '[]'::jsonb,
    p_learning_outcomes JSONB DEFAULT '[]'::jsonb,
    p_writing_prompt TEXT DEFAULT '',
    p_min_words INTEGER DEFAULT 400,
    p_max_words INTEGER DEFAULT 600,
    p_questions JSONB DEFAULT '[]'::jsonb,
    p_replace_questions BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_ch_type chapter_type;
    v_tot_marks INTEGER;
    v_pass_marks INTEGER;
    v_red_marks INTEGER;
    v_ch_id UUID;
    v_next_qno INTEGER;
    v_q JSONB;
    v_is_auto BOOLEAN;
    v_sec CHAR(1);
    v_cat question_category;
    v_marks INTEGER;
    v_qid UUID;
    v_imported INTEGER := 0;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    v_ch_type := CASE
        WHEN LOWER(COALESCE(p_type, 'standard')) = 'long' THEN 'long'::chapter_type
        WHEN LOWER(COALESCE(p_type, 'standard')) = 'short' THEN 'short'::chapter_type
        ELSE 'standard'::chapter_type
    END;
    v_tot_marks := CASE WHEN v_ch_type = 'long' THEN 61 WHEN v_ch_type = 'short' THEN 30 ELSE 52 END;
    v_pass_marks := CEIL(v_tot_marks * 0.60)::INTEGER;
    v_red_marks := FLOOR(v_tot_marks * 0.50)::INTEGER;

    INSERT INTO public.chapters (
        book_id, chapter_no, title, type, total_pages, default_reading_minutes,
        total_marks, pass_marks, red_flag_marks, flash_notes, learning_outcomes,
        writing_task_prompt, writing_min_words, writing_max_words
    )
    VALUES (
        p_book_id,
        GREATEST(COALESCE(p_chapter_no, 1), 1),
        COALESCE(NULLIF(TRIM(p_title), ''), 'অধ্যায় ' || GREATEST(COALESCE(p_chapter_no, 1), 1)),
        v_ch_type,
        GREATEST(COALESCE(p_total_pages, 24), 1),
        GREATEST(COALESCE(p_total_pages, 24) * 5, 30),
        v_tot_marks,
        v_pass_marks,
        v_red_marks,
        COALESCE(p_flash_notes, '[]'::jsonb),
        COALESCE(p_learning_outcomes, '[]'::jsonb),
        COALESCE(NULLIF(TRIM(p_writing_prompt), ''), 'এই পাঠের আলোকে আপনার বিশ্লেষণমূলক অনুচ্ছেদ লিখুন।'),
        GREATEST(COALESCE(p_min_words, 400), 50),
        GREATEST(COALESCE(p_max_words, 600), GREATEST(COALESCE(p_min_words, 400), 50) + 50)
    )
    ON CONFLICT (book_id, chapter_no) DO UPDATE SET
        title = EXCLUDED.title,
        type = EXCLUDED.type,
        total_pages = EXCLUDED.total_pages,
        flash_notes = CASE WHEN jsonb_array_length(EXCLUDED.flash_notes) > 0 THEN EXCLUDED.flash_notes ELSE public.chapters.flash_notes END,
        learning_outcomes = CASE WHEN jsonb_array_length(EXCLUDED.learning_outcomes) > 0 THEN EXCLUDED.learning_outcomes ELSE public.chapters.learning_outcomes END,
        writing_task_prompt = CASE WHEN TRIM(COALESCE(p_writing_prompt, '')) <> '' THEN EXCLUDED.writing_task_prompt ELSE public.chapters.writing_task_prompt END,
        writing_min_words = EXCLUDED.writing_min_words,
        writing_max_words = EXCLUDED.writing_max_words
    RETURNING id INTO v_ch_id;

    UPDATE public.books
    SET total_chapters = GREATEST(total_chapters, GREATEST(COALESCE(p_chapter_no, 1), 1))
    WHERE id = p_book_id;

    IF COALESCE(p_replace_questions, FALSE) THEN
        DELETE FROM public.chapter_questions WHERE chapter_id = v_ch_id;
    END IF;

    SELECT COALESCE(MAX(question_no), 0) INTO v_next_qno
    FROM public.chapter_questions
    WHERE chapter_id = v_ch_id;

    FOR v_q IN SELECT * FROM jsonb_array_elements(COALESCE(p_questions, '[]'::jsonb))
    LOOP
        v_next_qno := v_next_qno + 1;
        v_is_auto := COALESCE((v_q->>'is_auto_scored')::BOOLEAN, TRUE);

        IF v_is_auto THEN
            v_sec := CASE WHEN UPPER(LEFT(COALESCE(v_q->>'section_code', 'C'), 1)) IN ('A','B','C','D','E')
                          THEN UPPER(LEFT(v_q->>'section_code', 1))
                          ELSE 'C' END;
            v_cat := CASE v_sec
                WHEN 'A' THEN 'fill_blank'::question_category
                WHEN 'B' THEN 'one_word'::question_category
                WHEN 'D' THEN 'true_false'::question_category
                WHEN 'E' THEN 'matching'::question_category
                ELSE 'mcq'::question_category
            END;
            v_marks := COALESCE((v_q->>'max_marks')::INTEGER, CASE WHEN v_sec = 'E' THEN 4 ELSE 1 END);
        ELSE
            v_sec := CASE WHEN UPPER(LEFT(COALESCE(v_q->>'section_code', 'H'), 1)) IN ('F','G','H','I','J')
                          THEN UPPER(LEFT(v_q->>'section_code', 1))
                          ELSE 'H' END;
            v_cat := CASE v_sec
                WHEN 'F' THEN 'short_answer'::question_category
                WHEN 'G' THEN 'compare'::question_category
                WHEN 'I' THEN 'application'::question_category
                WHEN 'J' THEN 'critical_thinking'::question_category
                ELSE 'scenario'::question_category
            END;
            v_marks := COALESCE((v_q->>'max_marks')::INTEGER, 3);
        END IF;

        INSERT INTO public.chapter_questions (
            chapter_id, question_no, section_code, category,
            is_auto_scored, is_genuineness_check, max_marks,
            prompt_bn, prompt_en, options
        )
        VALUES (
            v_ch_id,
            v_next_qno,
            v_sec,
            v_cat,
            v_is_auto,
            FALSE,
            GREATEST(v_marks, 1),
            COALESCE(v_q->>'prompt_bn', 'প্রশ্ন'),
            '',
            CASE
                WHEN v_sec = 'D' AND jsonb_array_length(COALESCE(v_q->'options', '[]'::jsonb)) = 0
                THEN '["True","False"]'::jsonb
                ELSE COALESCE(v_q->'options', '[]'::jsonb)
            END
        )
        RETURNING id INTO v_qid;

        INSERT INTO public.chapter_answer_keys (
            question_id, correct_answer, explanation_bn, explanation_en, supervisor_model_points
        )
        VALUES (
            v_qid,
            to_jsonb(COALESCE(v_q->>'correct_answer', '')),
            COALESCE(v_q->>'explanation_bn', ''),
            '',
            COALESCE(v_q->'model_points', '[]'::jsonb)
        )
        ON CONFLICT (question_id) DO UPDATE SET
            correct_answer = EXCLUDED.correct_answer,
            explanation_bn = EXCLUDED.explanation_bn,
            supervisor_model_points = EXCLUDED.supervisor_model_points;

        v_imported := v_imported + 1;
    END LOOP;

    -- Sync dynamic chapter total_marks & pass_marks from actual questions
    IF v_imported > 0 THEN
        UPDATE public.chapters c
        SET
            total_marks = GREATEST((SELECT COALESCE(SUM(max_marks), 0)::INTEGER FROM public.chapter_questions WHERE chapter_id = v_ch_id), 1),
            pass_marks = CEIL(GREATEST((SELECT COALESCE(SUM(max_marks), 0)::INTEGER FROM public.chapter_questions WHERE chapter_id = v_ch_id), 1) * 0.60)::INTEGER,
            red_flag_marks = FLOOR(GREATEST((SELECT COALESCE(SUM(max_marks), 0)::INTEGER FROM public.chapter_questions WHERE chapter_id = v_ch_id), 1) * 0.50)::INTEGER
        WHERE c.id = v_ch_id;
    END IF;

    RETURN jsonb_build_object(
        'chapter_id', v_ch_id,
        'imported_questions', v_imported
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.import_exercise_template_rpc(UUID, INTEGER, TEXT, TEXT, INTEGER, JSONB, JSONB, TEXT, INTEGER, INTEGER, JSONB, BOOLEAN) TO authenticated;

-- 8. Backfill any existing questions whose category was previously saved as 'mcq'/'scenario'
UPDATE public.chapter_questions
SET category = CASE section_code
    WHEN 'A' THEN 'fill_blank'::question_category
    WHEN 'B' THEN 'one_word'::question_category
    WHEN 'D' THEN 'true_false'::question_category
    WHEN 'E' THEN 'matching'::question_category
    ELSE category
END
WHERE is_auto_scored = TRUE
  AND category = 'mcq'::question_category
  AND section_code IN ('A', 'B', 'D', 'E');

UPDATE public.chapter_questions
SET options = '["True","False"]'::jsonb
WHERE category = 'true_false'::question_category
  AND jsonb_array_length(COALESCE(options, '[]'::jsonb)) = 0;
