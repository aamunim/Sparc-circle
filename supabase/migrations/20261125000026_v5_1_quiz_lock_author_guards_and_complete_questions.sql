-- ============================================================================
-- Migration 026: SPARC Study Circle v5.1.0 — Corrections & Security Hardening
--   1. Server-side authoring guards (`can_author_library_content()`) on all
--      book/chapter/question/template RPCs so Researchers cannot alter content.
--   2. Hide answers before final submission: default `quiz_mode` = 'instant_on_submit'
--      and lock `check_single_question_instant_rpc` prior to final submission.
--   3. Per-question individual answer saving (`save_single_question_answer_rpc`)
--      without revealing scores or answer keys, plus auto-mark reading complete
--      on final `submit_chapter_exercises`.
--   4. Sequential `1..N` question numbering (no missing numbers in the middle)
--      and complete multi-type exercises for Chapters 2..12 of Better Thesis.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Hide Answer Keys Before Final Submit (Default Quiz Mode = instant_on_submit)
-- ----------------------------------------------------------------------------
ALTER TABLE public.chapters
    ALTER COLUMN quiz_mode SET DEFAULT 'instant_on_submit';

UPDATE public.chapters
SET quiz_mode = 'instant_on_submit'
WHERE quiz_mode = 'instant_per_question';

-- Lock check_single_question_instant_rpc so students cannot peek answers before submitting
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
    v_uid UUID := auth.uid();
    v_q public.chapter_questions%ROWTYPE;
    v_ch public.chapters%ROWTYPE;
    v_ak public.chapter_answer_keys%ROWTYPE;
    v_is_submitted BOOLEAN := FALSE;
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

    IF v_uid IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1 FROM public.chapter_progress cp
            WHERE cp.chapter_id = v_ch.id
              AND cp.user_id = v_uid
              AND cp.status IN ('Exercises Submitted', 'Learning Verified')
        ) INTO v_is_submitted;
    END IF;

    -- Answers remain strictly hidden until final submission & release (unless Mentor/Admin)
    IF NOT public.can_author_library_content()
       AND (NOT v_is_submitted OR NOT public.is_chapter_answer_released(v_ch.id)) THEN
        RETURN jsonb_build_object(
            'locked', TRUE,
            'message', 'চূড়ান্ত অনুশীলনী জমা দেওয়ার আগে উত্তর গোপন রাখা হয়েছে।'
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

GRANT EXECUTE ON FUNCTION public.check_single_question_instant_rpc(UUID, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. Per-Question Individual Answer Save RPC (Never leaks correct answer!)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_single_question_answer_rpc(
    p_circle_id UUID,
    p_chapter_id UUID,
    p_question_id UUID,
    p_answer TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_q public.chapter_questions%ROWTYPE;
    v_ch public.chapters%ROWTYPE;
    v_circle_id UUID := p_circle_id;
    v_progress public.chapter_progress%ROWTYPE;
    v_attempt INTEGER := 1;
    v_clean_ans TEXT := TRIM(COALESCE(p_answer, ''));
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    SELECT * INTO v_q FROM public.chapter_questions WHERE id = p_question_id;
    IF v_q.id IS NULL THEN
        RAISE EXCEPTION 'Question not found';
    END IF;

    SELECT * INTO v_ch FROM public.chapters WHERE id = COALESCE(p_chapter_id, v_q.chapter_id);
    IF v_ch.id IS NULL OR v_q.chapter_id <> v_ch.id THEN
        RAISE EXCEPTION 'Chapter mismatch for question';
    END IF;

    IF v_circle_id IS NULL THEN
        SELECT sc.id INTO v_circle_id
        FROM public.study_circles sc
        JOIN public.study_circle_members scm ON scm.circle_id = sc.id
        WHERE sc.book_id = v_ch.book_id
          AND scm.user_id = v_uid
          AND scm.invite_status = 'joined'
        ORDER BY sc.created_at ASC
        LIMIT 1;
    END IF;

    IF v_circle_id IS NULL THEN
        SELECT sc.id INTO v_circle_id
        FROM public.study_circles sc
        WHERE sc.book_id = v_ch.book_id
        ORDER BY sc.created_at ASC
        LIMIT 1;
    END IF;

    IF v_circle_id IS NULL THEN
        SELECT sc.id INTO v_circle_id
        FROM public.study_circles sc
        ORDER BY sc.created_at ASC
        LIMIT 1;
    END IF;

    IF v_circle_id IS NULL THEN
        RAISE EXCEPTION 'No active study circle found for saving progress';
    END IF;

    SELECT * INTO v_progress
    FROM public.chapter_progress
    WHERE circle_id = v_circle_id
      AND user_id = v_uid
      AND chapter_no = v_ch.chapter_no
    LIMIT 1;

    IF v_progress.id IS NULL THEN
        INSERT INTO public.chapter_progress (
            circle_id,
            user_id,
            chapter_id,
            chapter_no,
            status,
            reading_started_at,
            target_days,
            daily_target_pages
        )
        VALUES (
            v_circle_id,
            v_uid,
            v_ch.id,
            v_ch.chapter_no,
            'Reading in Progress',
            NOW(),
            7,
            GREATEST(CEIL(COALESCE(v_ch.total_pages, 12) / 7.0), 1)
        )
        RETURNING * INTO v_progress;
    ELSIF v_progress.status = 'Not Started' THEN
        UPDATE public.chapter_progress
        SET status = 'Reading in Progress',
            reading_started_at = COALESCE(reading_started_at, NOW()),
            updated_at = NOW()
        WHERE id = v_progress.id
        RETURNING * INTO v_progress;
    END IF;

    IF v_progress.status IN ('Exercises Submitted', 'Learning Verified') THEN
        IF v_progress.reattempt_used THEN
            RAISE EXCEPTION 'উত্তরপত্র ইতোমধ্যে চূড়ান্তভাবে লক করা হয়েছে।';
        END IF;
        IF NOT v_q.is_auto_scored THEN
            RAISE EXCEPTION 'বিশ্লেষণী প্রশ্ন চূড়ান্ত জমার পর পরিবর্তনযোগ্য নয়।';
        END IF;
        v_attempt := 2;
    ELSE
        v_attempt := 1;
    END IF;

    INSERT INTO public.exercise_submissions (
        progress_id,
        question_id,
        attempt_no,
        answer_payload,
        is_locked,
        awarded_marks
    )
    VALUES (
        v_progress.id,
        v_q.id,
        v_attempt,
        to_jsonb(v_clean_ans),
        TRUE,
        NULL
    )
    ON CONFLICT (progress_id, question_id, attempt_no) DO UPDATE SET
        answer_payload = EXCLUDED.answer_payload,
        is_locked = TRUE,
        submitted_at = NOW();

    RETURN jsonb_build_object(
        'saved', TRUE,
        'progress_id', v_progress.id,
        'question_id', v_q.id,
        'attempt_no', v_attempt
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_single_question_answer_rpc(UUID, UUID, UUID, TEXT) TO authenticated;

-- Allow seamless final exercise submission even if student didn't manually click 'Reading Completed' first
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

    IF p_is_reattempt THEN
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

                IF v_marks = 0 AND NOT v_matched THEN
                    FOREACH v_token IN ARRAY string_to_array(v_correct_str, '|')
                    LOOP
                        v_norm_tok := public.sparc_norm_answer(v_token);
                        IF v_norm_tok = '' THEN
                            CONTINUE;
                        END IF;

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
            awarded_marks = EXCLUDED.awarded_marks,
            is_locked = TRUE,
            submitted_at = NOW();
    END LOOP;

    IF NOT p_is_reattempt THEN
        UPDATE public.chapter_progress
        SET status = CASE WHEN status = 'Learning Verified' THEN 'Learning Verified'::progress_status ELSE 'Exercises Submitted'::progress_status END,
            reading_started_at = COALESCE(reading_started_at, NOW()),
            reading_completed_at = COALESCE(reading_completed_at, NOW()),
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
            reattempt_at = NOW(),
            genuineness_passed = v_genuineness_ok,
            updated_at = NOW()
        WHERE id = p_progress_id;
    END IF;

    IF public.is_chapter_answer_released(v_progress.chapter_id) THEN
        RETURN jsonb_build_object(
            'auto_score', v_auto_total,
            'genuineness_passed', v_genuineness_ok,
            'attempt_no', v_attempt,
            'awarded_by_question', v_awarded_map
        );
    ELSE
        RETURN jsonb_build_object(
            'auto_score', 0,
            'locked', TRUE,
            'genuineness_passed', TRUE,
            'attempt_no', v_attempt,
            'awarded_by_question', '{}'::jsonb
        );
    END IF;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Server-Side Authoring Security Lockdown (`can_author_library_content()`)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.publish_new_book_with_media_rpc(
    p_title TEXT,
    p_author TEXT,
    p_category TEXT DEFAULT 'Research & Pedagogy',
    p_price_bdt NUMERIC DEFAULT 0.00,
    p_chapter_title TEXT DEFAULT 'অধ্যায় ১: সূচনা ও মূল ধারণা',
    p_total_pages INTEGER DEFAULT 24,
    p_pdf_url TEXT DEFAULT '',
    p_audio_url TEXT DEFAULT NULL,
    p_source_attribution TEXT DEFAULT '',
    p_permission_declared BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_book_id UUID;
    v_ch1_id UUID;
    v_q1_id UUID;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;
    IF NOT public.can_author_library_content() THEN
        RAISE EXCEPTION 'শুধুমাত্র অ্যাডমিন, SPARC প্রতিনিধি বা মেন্টর নতুন বই বা PDF আপলোড করতে পারেন।';
    END IF;
    IF p_title IS NULL OR TRIM(p_title) = '' THEN
        RAISE EXCEPTION 'Book or paper title is required';
    END IF;

    INSERT INTO public.books (
        title, subtitle, author, category, pdf_url,
        physical_price_bdt, total_chapters, is_first_chapter_free,
        min_members_default, copyright_verified, is_published,
        source_attribution, permission_declared
    )
    VALUES (
        TRIM(p_title),
        CASE
            WHEN COALESCE(TRIM(p_source_attribution), '') <> '' THEN TRIM(p_source_attribution)
            ELSE '১ম অধ্যায় ও অডিও সামারি ফ্রি'
        END,
        COALESCE(NULLIF(TRIM(p_author), ''), 'Author'),
        COALESCE(NULLIF(TRIM(p_category), ''), 'Research & Pedagogy'),
        COALESCE(TRIM(p_pdf_url), ''),
        GREATEST(COALESCE(p_price_bdt, 0), 0),
        1,
        TRUE,
        5,
        COALESCE(p_permission_declared, TRUE),
        TRUE,
        COALESCE(TRIM(p_source_attribution), ''),
        COALESCE(p_permission_declared, TRUE)
    )
    RETURNING id INTO v_book_id;

    INSERT INTO public.chapters (
        book_id, chapter_no, title, type, total_pages, default_reading_minutes,
        audio_summary_url, total_marks, pass_marks, red_flag_marks,
        flash_notes, learning_outcomes, writing_task_prompt, quiz_mode
    )
    VALUES (
        v_book_id,
        1,
        COALESCE(NULLIF(TRIM(p_chapter_title), ''), 'অধ্যায় ১: সূচনা ও মূল ধারণা'),
        'standard',
        GREATEST(COALESCE(p_total_pages, 24), 1),
        90,
        NULLIF(TRIM(COALESCE(p_audio_url, '')), ''),
        52,
        32,
        26,
        '["প্রবন্ধ বা অধ্যায়ের মূল যুক্তি চিহ্নিত করুন", "নিজের গবেষণা ক্ষেত্রের সাথে তুলনা করুন"]'::jsonb,
        '["মূল গবেষণা ধারণা ব্যাখ্যা করতে পারা", "নিজের গবেষণা প্রপোজালে প্রয়োগ করতে পারা"]'::jsonb,
        'এই প্রবন্ধ/অধ্যায়ের আলোকে ৪০০–৬০০ শব্দে আপনার সমালোচনামূলক পাঠ-প্রতিক্রিয়া লিখুন।',
        'instant_on_submit'
    )
    RETURNING id INTO v_ch1_id;

    INSERT INTO public.chapter_questions (
        chapter_id, question_no, section_code, category, is_auto_scored,
        is_genuineness_check, max_marks, prompt_bn, prompt_en, options
    )
    VALUES (
        v_ch1_id, 1, 'C', 'mcq', TRUE, FALSE, 1,
        'এই পাঠটির প্রধান একাডেমিক উদ্দেশ্য কী?',
        'What is the primary academic objective of this reading?',
        '["তাত্ত্বিক ধারণা বুঝে গবেষণায় প্রয়োগ করা", "শুধু মুখস্থ করা", "কোনোটিই নয়"]'::jsonb
    )
    RETURNING id INTO v_q1_id;

    INSERT INTO public.chapter_answer_keys (question_id, correct_answer, explanation_bn, explanation_en)
    VALUES (
        v_q1_id,
        '"তাত্ত্বিক ধারণা বুঝে গবেষণায় প্রয়োগ করা"'::jsonb,
        'পাঠের মূল ধারণা বুঝে মানব মেন্টরের সহায়তায় গবেষণায় প্রয়োগ করাই লক্ষ্য।',
        'Applying core concepts to research with mentor guidance is the goal.'
    );

    RETURN jsonb_build_object(
        'book_id', v_book_id,
        'chapter_id', v_ch1_id
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.upsert_chapter_text_and_sync_rpc(
    p_book_id UUID,
    p_chapter_no INTEGER,
    p_title TEXT DEFAULT NULL,
    p_content_mode TEXT DEFAULT 'text',
    p_full_text_content TEXT DEFAULT '',
    p_audio_url TEXT DEFAULT NULL,
    p_audio_duration_seconds INTEGER DEFAULT NULL,
    p_word_timestamps JSONB DEFAULT '[]'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_safe_ch INTEGER := GREATEST(COALESCE(p_chapter_no, 1), 1);
    v_mode TEXT := CASE
        WHEN LOWER(COALESCE(p_content_mode, 'text')) IN ('pdf', 'text', 'hybrid')
            THEN LOWER(p_content_mode)
        ELSE 'text'
    END;
    v_clean_text TEXT := COALESCE(p_full_text_content, '');
    v_word_count INTEGER;
    v_est_pages INTEGER;
    v_est_minutes INTEGER;
    v_ch_id UUID;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;
    IF NOT public.can_author_library_content() THEN
        RAISE EXCEPTION 'শুধুমাত্র অ্যাডমিন, SPARC প্রতিনিধি বা মেন্টর অধ্যায়ের টেক্সট সম্পাদনা করতে পারেন।';
    END IF;

    v_word_count := CASE
        WHEN TRIM(v_clean_text) = '' THEN 0
        ELSE COALESCE(array_length(regexp_split_to_array(TRIM(v_clean_text), '\s+'), 1), 0)
    END;
    v_est_pages := GREATEST(CEIL(GREATEST(v_word_count, 250) / 250.0)::INTEGER, 1);
    v_est_minutes := GREATEST(CEIL(GREATEST(v_word_count, 260) / 130.0)::INTEGER, 5);

    INSERT INTO public.chapters (
        book_id, chapter_no, title, type, total_pages, default_reading_minutes,
        audio_summary_url, audio_duration_seconds, total_marks, pass_marks, red_flag_marks,
        flash_notes, learning_outcomes, writing_task_prompt, content_mode, full_text_content, word_timestamps
    )
    VALUES (
        p_book_id, v_safe_ch,
        COALESCE(NULLIF(TRIM(p_title), ''), 'অধ্যায় ' || v_safe_ch),
        'standard', v_est_pages, v_est_minutes,
        NULLIF(TRIM(COALESCE(p_audio_url, '')), ''),
        GREATEST(COALESCE(p_audio_duration_seconds, 360), 1),
        52, 32, 26,
        '["অধ্যায়ের মূল যুক্তি চিহ্নিত করুন", "অডিওর সাথে মিলিয়ে মূল ধারণা নোট করুন"]'::jsonb,
        '["মূল ধারণা বিশ্লেষণ করতে পারা", "নিজের গবেষণায় প্রয়োগ করতে পারা"]'::jsonb,
        'এই অধ্যায়ের আলোকে ৪০০–৬০০ শব্দে আপনার বিশ্লেষণমূলক প্রতিক্রিয়া লিখুন।',
        v_mode, v_clean_text, COALESCE(p_word_timestamps, '[]'::jsonb)
    )
    ON CONFLICT (book_id, chapter_no) DO UPDATE SET
        title = COALESCE(NULLIF(TRIM(p_title), ''), public.chapters.title),
        content_mode = v_mode,
        full_text_content = v_clean_text,
        total_pages = CASE WHEN v_word_count > 0 THEN v_est_pages ELSE public.chapters.total_pages END,
        default_reading_minutes = CASE WHEN v_word_count > 0 THEN v_est_minutes ELSE public.chapters.default_reading_minutes END,
        audio_summary_url = COALESCE(NULLIF(TRIM(COALESCE(p_audio_url, '')), ''), public.chapters.audio_summary_url),
        audio_duration_seconds = COALESCE(NULLIF(p_audio_duration_seconds, 0), public.chapters.audio_duration_seconds),
        word_timestamps = CASE
            WHEN p_word_timestamps IS NOT NULL THEN p_word_timestamps
            ELSE public.chapters.word_timestamps
        END
    RETURNING id INTO v_ch_id;

    UPDATE public.books
    SET total_chapters = GREATEST(total_chapters, v_safe_ch)
    WHERE id = p_book_id;

    RETURN jsonb_build_object(
        'chapter_id', v_ch_id,
        'chapter_no', v_safe_ch,
        'word_count', v_word_count,
        'cue_count', jsonb_array_length(COALESCE(p_word_timestamps, '[]'::jsonb))
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.upsert_chapter_curriculum_rpc(
    p_book_id UUID,
    p_chapter_no INTEGER,
    p_title TEXT,
    p_type TEXT DEFAULT 'standard',
    p_total_pages INTEGER DEFAULT 24,
    p_flash_notes JSONB DEFAULT '[]'::jsonb,
    p_learning_outcomes JSONB DEFAULT '[]'::jsonb,
    p_writing_prompt TEXT DEFAULT '',
    p_min_words INTEGER DEFAULT 500,
    p_max_words INTEGER DEFAULT 700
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
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;
    IF NOT public.can_author_library_content() THEN
        RAISE EXCEPTION 'শুধুমাত্র অ্যাডমিন, SPARC প্রতিনিধি বা মেন্টর অধ্যায় কারিকুলাম সম্পাদনা করতে পারেন।';
    END IF;

    v_ch_type := CASE WHEN LOWER(COALESCE(p_type, 'standard')) = 'long' THEN 'long'::chapter_type ELSE 'standard'::chapter_type END;
    v_tot_marks := CASE WHEN v_ch_type = 'long' THEN 61 ELSE 52 END;
    v_pass_marks := CASE WHEN v_ch_type = 'long' THEN 37 ELSE 32 END;
    v_red_marks := CASE WHEN v_ch_type = 'long' THEN 31 ELSE 26 END;

    INSERT INTO public.chapters (
        book_id, chapter_no, title, type, total_pages, default_reading_minutes,
        total_marks, pass_marks, red_flag_marks,
        flash_notes, learning_outcomes,
        writing_task_prompt, writing_min_words, writing_max_words
    )
    VALUES (
        p_book_id,
        GREATEST(COALESCE(p_chapter_no, 1), 1),
        COALESCE(NULLIF(TRIM(p_title), ''), 'অধ্যায় ' || GREATEST(COALESCE(p_chapter_no, 1), 1)),
        v_ch_type,
        GREATEST(COALESCE(p_total_pages, 24), 1),
        GREATEST(COALESCE(p_total_pages, 24) * 4, 30),
        v_tot_marks,
        v_pass_marks,
        v_red_marks,
        COALESCE(p_flash_notes, '[]'::jsonb),
        COALESCE(p_learning_outcomes, '[]'::jsonb),
        COALESCE(NULLIF(TRIM(p_writing_prompt), ''), 'এই অধ্যায়ের মূল ধারণার আলোকে একাডেমিক রাইটিং ড্রাফট লিখুন।'),
        GREATEST(COALESCE(p_min_words, 500), 50),
        GREATEST(COALESCE(p_max_words, 700), GREATEST(COALESCE(p_min_words, 500), 50) + 50)
    )
    ON CONFLICT (book_id, chapter_no) DO UPDATE SET
        title = EXCLUDED.title,
        type = EXCLUDED.type,
        total_pages = EXCLUDED.total_pages,
        flash_notes = EXCLUDED.flash_notes,
        learning_outcomes = EXCLUDED.learning_outcomes,
        writing_task_prompt = EXCLUDED.writing_task_prompt,
        writing_min_words = EXCLUDED.writing_min_words,
        writing_max_words = EXCLUDED.writing_max_words
    RETURNING id INTO v_ch_id;

    UPDATE public.books
    SET total_chapters = GREATEST(total_chapters, GREATEST(COALESCE(p_chapter_no, 1), 1))
    WHERE id = p_book_id;

    RETURN jsonb_build_object(
        'chapter_id', v_ch_id,
        'book_id', p_book_id,
        'chapter_no', GREATEST(COALESCE(p_chapter_no, 1), 1)
    );
END;
$$;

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
    IF NOT public.can_author_library_content() THEN
        RAISE EXCEPTION 'শুধুমাত্র অ্যাডমিন, SPARC প্রতিনিধি বা মেন্টর প্রশ্ন যুক্ত বা সম্পাদনা করতে পারেন।';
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
        v_ch_id, v_next_qno, v_sec, v_cat,
        COALESCE(p_is_auto_scored, TRUE), FALSE, v_marks,
        TRIM(p_prompt_bn), '',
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

    UPDATE public.chapters c
    SET
        total_marks = GREATEST((SELECT COALESCE(SUM(max_marks), 0)::INTEGER FROM public.chapter_questions WHERE chapter_id = v_ch_id), 1),
        pass_marks = CEIL(GREATEST((SELECT COALESCE(SUM(max_marks), 0)::INTEGER FROM public.chapter_questions WHERE chapter_id = v_ch_id), 1) * 0.60)::INTEGER
    WHERE c.id = v_ch_id;

    RETURN jsonb_build_object('question_id', v_qid, 'question_no', v_next_qno, 'category', v_cat::TEXT);
END;
$$;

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
    IF NOT public.can_author_library_content() THEN
        RAISE EXCEPTION 'শুধুমাত্র অ্যাডমিন, SPARC প্রতিনিধি বা মেন্টর অনুশীলনী টেমপ্লেট ইমপোর্ট করতে পারেন।';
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
            v_ch_id, v_next_qno, v_sec, v_cat,
            v_is_auto, FALSE, GREATEST(v_marks, 1),
            COALESCE(v_q->>'prompt_bn', 'প্রশ্ন'), '',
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

-- ----------------------------------------------------------------------------
-- 4. Fix Missing / Gapped Exercise Question Numbers & Populate Chapters 2..12
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_ch RECORD;
    v_qid UUID;
BEGIN
    -- Phase A: Offset existing question_no to avoid UNIQUE(chapter_id, question_no) collisions,
    -- then renumber contiguously 1..N per chapter ordered by question_no, id.
    UPDATE public.chapter_questions
    SET question_no = question_no + 100000
    WHERE question_no < 100000;

    WITH ranked AS (
        SELECT id, ROW_NUMBER() OVER (PARTITION BY chapter_id ORDER BY question_no ASC, id ASC) AS seq_no
        FROM public.chapter_questions
    )
    UPDATE public.chapter_questions cq
    SET question_no = ranked.seq_no
    FROM ranked
    WHERE cq.id = ranked.id;

    -- Phase B: Populate complete multi-type sequential exercises (Q1..Q6) for any chapter of
    -- "How to Write a Better Thesis" that currently has 0 questions (Chapters 2..12).
    FOR v_ch IN
        SELECT c.id AS chapter_id, c.chapter_no, c.title, c.title_en, c.summary_bilingual
        FROM public.chapters c
        JOIN public.books b ON b.id = c.book_id
        WHERE b.title ILIKE '%Better Thesis%'
          AND NOT EXISTS (SELECT 1 FROM public.chapter_questions cq WHERE cq.chapter_id = c.id)
        ORDER BY c.chapter_no ASC
    LOOP
        -- Q1: Section A — Fill in the Blank (1 mark)
        INSERT INTO public.chapter_questions (
            chapter_id, question_no, section_code, category, is_auto_scored, is_genuineness_check, max_marks,
            prompt_bn, prompt_en, options, domain, difficulty
        )
        VALUES (
            v_ch.chapter_id, 1, 'A', 'fill_blank', TRUE, TRUE, 1,
            CASE v_ch.chapter_no
                WHEN 2 THEN 'একটি আদর্শ থিসিসের প্রচলিত কাঠামো সাধারণত ____ টি প্রধান অংশে বিভক্ত। (A standard thesis structure typically consists of ____ main parts.)'
                WHEN 3 THEN 'অন্যের লেখা বা ধারণা যথাযথ সূত্র ছাড়া নিজের নামে ব্যবহার করাকে ____ বলে। (Using another author''s words or ideas without acknowledgement is called ____.)'
                WHEN 4 THEN 'গবেষণার শুরু থেকেই নিয়মিত লেখার অভ্যাস ____ দূর করতে সবচেয়ে কার্যকর। (Writing early alongside research helps overcome writer''s ____.)'
                WHEN 5 THEN 'ভূমিকা অধ্যায়ে পুরো গবেষণার একটি সুনির্দিষ্ট ও প্রধান ____ স্পষ্টভাবে উল্লেখ থাকতে হয়। (The introductory chapter must state a single paramount ____.)'
                WHEN 6 THEN 'পটভূমি বা লিটারেচার রিভিউ অধ্যায়ে কেবল বর্ণনা না করে পূর্ববর্তী কাজের ____ মূল্যায়ন জরুরি। (Background chapters require ____ appraisal rather than mere description.)'
                WHEN 7 THEN 'গবেষণার মূল অবদান প্রতিষ্ঠা করতে নির্বাচিত পদ্ধতি বা মেথডের ____ যৌক্তিকতা দেখাতে হয়। (Establishing your contribution requires ____ your chosen research methods.)'
                WHEN 8 THEN 'ফলাফল অধ্যায়ে প্রতিটি সারণি ও চিত্র এমনভাবে সাজাতে হয় যেন তা ____ হয়। (Illustrations and tables in results chapters should be self-____.)'
                WHEN 9 THEN 'আলোচনা অধ্যায়ে প্রাপ্ত ফলাফলকে তাত্ত্বিক কাঠামো ও গবেষণার ____-এর সাথে যুক্ত করতে হয়। (The discussion chapter links findings back to theory and ____.)'
                WHEN 10 THEN 'উপসংহার অধ্যায়ে সম্পূর্ণ নতুন কোনো ____ বা অপ্রাসঙ্গিক উপাত্ত যোগ করা উচিত নয়। (A conclusion chapter must not introduce new ____.)'
                WHEN 11 THEN 'চূড়ান্ত থিসিস জমা দেওয়ার আগে ধারাবাহিকতা ও বানান যাচাইয়ের প্রক্রিয়াকে ____ বলা হয়। (Systematic checking of text before submission is called ____.)'
                ELSE 'থিসিস সম্পন্ন করার পর গবেষণার ফলাফল ____ প্রবন্ধ আকারে প্রকাশ করা একাডেমিক ক্যারিয়ারের গুরুত্বপূর্ণ ধাপ। (Publishing ____ articles from a completed thesis builds an academic career.)'
            END,
            CASE v_ch.chapter_no
                WHEN 2 THEN 'A standard thesis structure typically consists of ____ main parts.'
                WHEN 3 THEN 'Using another author''s words or ideas without acknowledgement is called ____.'
                WHEN 4 THEN 'Writing early alongside research helps overcome writer''s ____.'
                WHEN 5 THEN 'The introductory chapter must state a single paramount ____.'
                WHEN 6 THEN 'Background chapters require ____ appraisal rather than mere description.'
                WHEN 7 THEN 'Establishing your contribution requires ____ your chosen research methods.'
                WHEN 8 THEN 'Illustrations and tables in results chapters should be self-____.'
                WHEN 9 THEN 'The discussion chapter links findings back to theory and ____.'
                WHEN 10 THEN 'A conclusion chapter must not introduce new ____.'
                WHEN 11 THEN 'Systematic checking of text before submission is called ____.'
                ELSE 'Publishing ____ articles from a completed thesis builds an academic career.'
            END,
            '[]'::jsonb, 'Theoretical', 'Easy'
        ) RETURNING id INTO v_qid;

        INSERT INTO public.chapter_answer_keys (question_id, correct_answer, explanation_bn, explanation_en)
        VALUES (
            v_qid,
            to_jsonb(CASE v_ch.chapter_no
                WHEN 2 THEN '4|four|চার|৪'
                WHEN 3 THEN 'plagiarism|কুম্ভীলকবৃত্তি|প্লেজারিজম'
                WHEN 4 THEN 'block|জড়তা|ব্লক'
                WHEN 5 THEN 'aim|লক্ষ্য|উদ্দেশ্য|goal'
                WHEN 6 THEN 'critical|সমালোচনামূলক'
                WHEN 7 THEN 'justifying|যৌক্তিক|justification'
                WHEN 8 THEN 'contained|স্বয়ংসম্পূর্ণ|explanatory'
                WHEN 9 THEN 'limitations|সীমাবদ্ধতা|practice'
                WHEN 10 THEN 'material|তথ্য|উপাত্ত|data'
                WHEN 11 THEN 'proofreading|প্রুফরিডিং|সম্পাদনা'
                ELSE 'journal|জার্নাল|research|গবেষণা'
            END),
            'অধ্যায়ের মূল ধারণা অনুযায়ী সঠিক পারিভাষিক শব্দ।',
            'Key academic term directly aligned with the chapter core argument.'
        );

        -- Q2: Section B — One Word / Short Term (1 mark)
        INSERT INTO public.chapter_questions (
            chapter_id, question_no, section_code, category, is_auto_scored, is_genuineness_check, max_marks,
            prompt_bn, prompt_en, options, domain, difficulty
        )
        VALUES (
            v_ch.chapter_id, 2, 'B', 'one_word', TRUE, FALSE, 1,
            CASE v_ch.chapter_no
                WHEN 2 THEN 'থিসিসের শুরু থেকে শেষ পর্যন্ত যুক্তির অবিচ্ছিন্ন প্রবাহকে এক শব্দে কী বলে? (What single term describes the continuous storyline linking a thesis?)'
                WHEN 3 THEN 'রেফারেন্স ও বিবলিওগ্রাফি স্বয়ংক্রিয়ভাবে ব্যবস্থাপনার সফটওয়্যারকে কী ধরনের টুল বলা হয়? (What tool manages references automatically — e.g. EndNote/Zotero/BibTeX?)'
                WHEN 4 THEN 'প্রতিটি অধ্যায়ের শুরুতে ও শেষে কোন দুটি আনুষ্ঠানিক অংশ থাকা আবশ্যক — তার প্রথমটি কী? (What formal opening section should every chapter begin with?)'
                WHEN 5 THEN 'ভূমিকা অধ্যায়ের সাথে কোন অধ্যায়ের সরাসরি সামঞ্জস্য বা মেলবন্ধন থাকতে হয়? (Which final chapter must directly align with the introductory chapter?)'
                WHEN 6 THEN 'পূর্ববর্তী গবেষণায় যে অমীমাংসিত শূন্যস্থান খুঁজে বের করা হয় তাকে ইংরেজিতে এক শব্দে কী বলে? (What single word refers to the unexplored space identified in prior literature?)'
                WHEN 7 THEN 'বিকল্প ব্যাখ্যা বা বিভ্রান্তিকর চলক দূর করাকে গবেষণায় কী নিয়ন্ত্রণ বলা হয়? (What unwanted variables must a study rule out to establish validity?)'
                WHEN 8 THEN 'কাঁচা উপাত্ত (Data) থেকে ক্রমান্বয়ে তথ্য ও প্রজ্ঞায় পৌঁছানোর যুক্তিক্রমকে লেখক কী সংক্ষিপ্ত নামে চিহ্নিত করেছেন? (What acronym do the authors use for reasoning from data to wisdom?)'
                WHEN 9 THEN 'আলোচনা অধ্যায়ে গবেষকের কণ্ঠস্বর কেমন হওয়া উচিত — দ্বিধাগ্রস্ত নাকি প্রামাণিক (Authoritative)? (Should the researcher''s voice in discussion be authoritative?)'
                WHEN 10 THEN 'উপসংহার অধ্যায়ের আয়তন কেমন হওয়া উচিত — দীর্ঘ নাকি সংক্ষিপ্ত (Concise)? (What single adjective best describes an effective conclusion''s length?)'
                WHEN 11 THEN 'জমা দেওয়ার আগে শিরোনাম, পরিভাষা ও ফরম্যাটিংয়ের কোন গুণটি পুরো থিসিসে অভিন্ন থাকা চাই? (What quality ensures headings, terms, and styles match throughout?)'
                ELSE 'থিসিস মূল্যায়নের পর পরীক্ষকদের লিখিত মতামতকে কী বলা হয়? (What written document do thesis examiners provide after assessment?)'
            END,
            CASE v_ch.chapter_no
                WHEN 2 THEN 'What single term describes the continuous storyline linking a thesis?'
                WHEN 3 THEN 'What type of tool manages citations automatically (e.g., Zotero/BibTeX)?'
                WHEN 4 THEN 'What formal opening section should every chapter begin with?'
                WHEN 5 THEN 'Which final chapter must directly align with the introductory chapter?'
                WHEN 6 THEN 'What single word refers to the unexplored space identified in prior literature?'
                WHEN 7 THEN 'What unwanted variables must a study rule out to establish validity?'
                WHEN 8 THEN 'What acronym do the authors use for reasoning from data to wisdom?'
                WHEN 9 THEN 'What single word describes writing with confident scholarly command (authoritative)?'
                WHEN 10 THEN 'What single adjective best describes an effective conclusion''s length (concise)?'
                WHEN 11 THEN 'What quality ensures headings, terms, and styles match throughout (consistency)?'
                ELSE 'What written document do thesis examiners provide after assessment (report)?'
            END,
            '[]'::jsonb, 'Theoretical', 'Moderate'
        ) RETURNING id INTO v_qid;

        INSERT INTO public.chapter_answer_keys (question_id, correct_answer, explanation_bn, explanation_en)
        VALUES (
            v_qid,
            to_jsonb(CASE v_ch.chapter_no
                WHEN 2 THEN 'narrative|আখ্যান|ন্যারেটিভ|thread|argument'
                WHEN 3 THEN 'bibliography|citation|রেফারেন্স|zotero|endnote|bibtex'
                WHEN 4 THEN 'introduction|ভূমিকা|intro'
                WHEN 5 THEN 'conclusion|উপসংহার'
                WHEN 6 THEN 'gap|গ্যাপ|শূন্যস্থান|gaps'
                WHEN 7 THEN 'confounds|confound|কনফাউন্ড|bias'
                WHEN 8 THEN 'heat|HEAT'
                WHEN 9 THEN 'authoritative|প্রামাণিক|authority'
                WHEN 10 THEN 'concise|সংক্ষিপ্ত|brief'
                WHEN 11 THEN 'consistency|ধারাবাহিকতা|সামঞ্জস্য'
                ELSE 'report|reports|প্রতিবেদন|রিপোর্ট'
            END),
            'সংক্ষিপ্ত পারিভাষিক উত্তর।',
            'Concise chapter terminology answer.'
        );

        -- Q3: Section C — Multiple Choice MCQ (1 mark)
        INSERT INTO public.chapter_questions (
            chapter_id, question_no, section_code, category, is_auto_scored, is_genuineness_check, max_marks,
            prompt_bn, prompt_en, options, domain, difficulty
        )
        VALUES (
            v_ch.chapter_id, 3, 'C', 'mcq', TRUE, TRUE, 1,
            'অধ্যায় ' || v_ch.chapter_no || ' (' || v_ch.title || ')-এর মূল একাডেমিক শিক্ষা কোনটি?',
            'Which statement best captures the core academic principle of Chapter ' || v_ch.chapter_no || ' (' || COALESCE(NULLIF(v_ch.title_en, ''), v_ch.title) || ')?',
            jsonb_build_array(
                CASE v_ch.chapter_no
                    WHEN 2 THEN 'চার ভাগের সুসংহত কাঠামো ও পাঠক-সচেতন ধারাবাহিক যুক্তি বজায় রাখা (Maintaining a four-part structure and clear reader-focused narrative)'
                    WHEN 3 THEN 'স্পষ্ট সক্রিয় বাক্য (Active voice), ভার্সন কন্ট্রোল ও সঠিক রেফারেন্সিং অনুসরণ করা (Using clear active voice, version control, and rigorous referencing)'
                    WHEN 4 THEN 'গবেষণার শুরু থেকেই খসড়া লেখা এবং সুপারভাইজারের সাথে স্বচ্ছভাবে কাজ করা (Writing early alongside research and working transparently with supervisors)'
                    WHEN 5 THEN '৭–১০ পৃষ্ঠার মধ্যে প্রেক্ষাপট, মূল লক্ষ্য, পরিধি ও অধ্যায়-পরিকল্পনা স্পষ্ট করা (Clarifying context, single paramount aim, scope, and thesis outline)'
                    WHEN 6 THEN '৯৫% সিনড্রোম এড়িয়ে ভারসাম্যপূর্ণ সমালোচনামূলক সাহিত্য পর্যালোচনা ও গ্যাপ চিহ্নিত করা (Avoiding the 95% syndrome through balanced critical review and gap identification)'
                    WHEN 7 THEN 'পদ্ধতি ও পরিমাপের যৌক্তিকতা দেখিয়ে নিজস্ব মৌলিক অবদান সুপ্রতিষ্ঠিত করা (Justifying methods and measures while ruling out confounds)'
                    WHEN 8 THEN 'প্রতিনিধিত্বশীল সারসংক্ষেপ ও স্বয়ংসম্পূর্ণ চিত্রের মাধ্যমে উপাত্ত থেকে যুক্তিতে পৌঁছানো (Organising representative data summaries and self-contained figures)'
                    WHEN 9 THEN 'ফলাফলকে তাত্ত্বিক কাঠামো, ব্যবহারিক তাৎপর্য ও সীমাবদ্ধতার আলোকে বিশ্লেষণ করা (Interpreting findings against theory, practice, and limitations with authority)'
                    WHEN 10 THEN 'নতুন উপাত্ত না এনে মূল গবেষণা-লক্ষ্যের সরাসরি ও সংক্ষিপ্ত উত্তর প্রদান করা (Responding concisely and directly to the stated aim without new material)'
                    WHEN 11 THEN 'জমা দেওয়ার আগে পূর্ণাঙ্গ প্রুফরিডিং, কাঠামোগত সামঞ্জস্য ও পরীক্ষা-প্রস্তুতি সম্পন্ন করা (Completing systematic proofreading and structural consistency checks)'
                    ELSE 'থিসিস থেকে জার্নাল প্রবন্ধ প্রকাশ ও পরীক্ষকের মতামত দক্ষতার সাথে মোকাবিলা করা (Publishing peer-reviewed papers and addressing examiners'' reports constructively)'
                END,
                'কোনো পরিকল্পনা ছাড়াই একেবারে শেষ সপ্তাহে সব অধ্যায় একসাথে লেখা (Writing everything in the final week without structure)',
                'পূর্ববর্তী গবেষণার কোনো সূত্র উল্লেখ না করে দীর্ঘ জটিল বাক্য ব্যবহার করা (Omitting citations and using overly ornate jargon)',
                'গবেষণার মূল লক্ষ্য ও উপসংহারের মধ্যে কোনো সংযোগ না রাখা (Keeping the conclusion disconnected from the research aim)'
            ),
            'Practical', 'Moderate'
        ) RETURNING id INTO v_qid;

        INSERT INTO public.chapter_answer_keys (question_id, correct_answer, explanation_bn, explanation_en)
        VALUES (
            v_qid,
            to_jsonb('A'::TEXT),
            'প্রথম বিকল্পটি অধ্যায়ের মূল একাডেমিক যুক্তির সাথে সরাসরি সামঞ্জস্যপূর্ণ।',
            'Option A accurately states the chapter''s central scholarly recommendation.'
        );

        -- Q4: Section D — True / False (1 mark)
        INSERT INTO public.chapter_questions (
            chapter_id, question_no, section_code, category, is_auto_scored, is_genuineness_check, max_marks,
            prompt_bn, prompt_en, options, domain, difficulty
        )
        VALUES (
            v_ch.chapter_id, 4, 'D', 'true_false', TRUE, FALSE, 1,
            'অধ্যায় ' || v_ch.chapter_no || '-এর নির্দেশনা অনুযায়ী: অস্পষ্ট ও অতিরঞ্জিত জটিল ভাষা ("thesiese") পরিহার করে স্পষ্ট ও যুক্তিনিষ্ঠ একাডেমিক গদ্যে লেখা পরীক্ষকের কাছে অধিক গ্রহণযোগ্য। (Clear, reasoned academic prose is preferred over obscure jargon.)',
            'According to Chapter ' || v_ch.chapter_no || ', clear and well-structured academic prose is preferred by examiners over obscure, uncritical writing.',
            '["True","False"]'::jsonb,
            'Theoretical', 'Easy'
        ) RETURNING id INTO v_qid;

        INSERT INTO public.chapter_answer_keys (question_id, correct_answer, explanation_bn, explanation_en)
        VALUES (
            v_qid,
            to_jsonb('True'::TEXT),
            'সত্য — স্পষ্টতা, যুক্তির ধারাবাহিকতা এবং প্রামাণিক উপস্থাপনাই উন্নত থিসিসের মূল ভিত্তি।',
            'True — clarity, coherence, and rigorous argumentation are prized by examiners.'
        );

        -- Q5: Section E — Matching Pairs (4 marks)
        INSERT INTO public.chapter_questions (
            chapter_id, question_no, section_code, category, is_auto_scored, is_genuineness_check, max_marks,
            prompt_bn, prompt_en, options, domain, difficulty
        )
        VALUES (
            v_ch.chapter_id, 5, 'E', 'matching', TRUE, FALSE, 4,
            'বাম কলামের একাডেমিক ধাপগুলোর সাথে ডান কলামের সঠিক উদ্দেশ্য মিল করুন: (1) সুস্পষ্ট লক্ষ্য (Aim) | (2) সমালোচনামূলক পর্যালোচনা (Critical Review) | (3) পদ্ধতিগত যৌক্তিকতা (Method Justification) | (4) সংক্ষিপ্ত উপসংহার (Concise Conclusion)',
            'Match each thesis element with its purpose: (1) Paramount Aim | (2) Critical Review | (3) Method Justification | (4) Concise Conclusion',
            '["(a) গবেষণার প্রধান প্রশ্নের দিকনির্দেশনা দেয় (Guides the central research question)", "(b) পূর্ববর্তী কাজের শক্তি ও শূন্যস্থান চিহ্নিত করে (Identifies strengths and gaps in prior work)", "(c) উপাত্ত ও বিশ্লেষণের বিশ্বাসযোগ্যতা নিশ্চিত করে (Establishes validity of evidence)", "(d) নতুন তথ্য না এনে মূল লক্ষ্যের চূড়ান্ত উত্তর দেয় (Synthesises final answer without new data)"]'::jsonb,
            'Practical', 'Moderate'
        ) RETURNING id INTO v_qid;

        INSERT INTO public.chapter_answer_keys (question_id, correct_answer, explanation_bn, explanation_en)
        VALUES (
            v_qid,
            to_jsonb('1-a, 2-b, 3-c, 4-d'::TEXT),
            'সঠিক মিল: 1-a, 2-b, 3-c, 4-d।',
            'Correct matching pairs: 1-a, 2-b, 3-c, 4-d.'
        );

        -- Q6: Section F — Analytical / Short Answer (3 marks, Mentor Evaluated)
        INSERT INTO public.chapter_questions (
            chapter_id, question_no, section_code, category, is_auto_scored, is_genuineness_check, max_marks,
            prompt_bn, prompt_en, options, domain, difficulty
        )
        VALUES (
            v_ch.chapter_id, 6, 'F', 'short_answer', FALSE, FALSE, 3,
            'অধ্যায় ' || v_ch.chapter_no || ' (' || v_ch.title || ')-এর মূল শিক্ষা আপনার নিজের চলমান গবেষণা বা থিসিস লেখার ক্ষেত্রে কীভাবে প্রয়োগ করবেন? ৩–৫ বাক্যে উদাহরণসহ লিখুন।',
            'How will you apply the core lessons of Chapter ' || v_ch.chapter_no || ' (' || COALESCE(NULLIF(v_ch.title_en, ''), v_ch.title) || ') to your own thesis or research project? Explain in 3–5 sentences.',
            '[]'::jsonb,
            'Practical', 'Challenging'
        ) RETURNING id INTO v_qid;

        INSERT INTO public.chapter_answer_keys (question_id, correct_answer, explanation_bn, explanation_en, supervisor_model_points)
        VALUES (
            v_qid,
            to_jsonb(''::TEXT),
            'নিজের গবেষণা বিষয়ের সাথে অধ্যায়ের মূল নীতির সুনির্দিষ্ট সংযোগ ও বাস্তব প্রয়োগ দেখাতে হবে।',
            'Connect the chapter''s core principles concretely to the researcher''s own topic and structure.',
            '["অধ্যায়ের মূল তাত্ত্বিক/ব্যবহারিক নীতির সঠিক উল্লেখ", "নিজের গবেষণা বা থিসিসের সুনির্দিষ্ট উদাহরণ প্রদান", "পরবর্তী লেখার ধাপের বাস্তবসম্মত কর্মপরিকল্পনা"]'::jsonb
        );

        -- Sync chapter marks dynamically (1+1+1+1+4+3 = 11 marks -> pass 7, red_flag 5)
        UPDATE public.chapters c
        SET
            total_marks = GREATEST((SELECT COALESCE(SUM(max_marks), 0)::INTEGER FROM public.chapter_questions WHERE chapter_id = v_ch.chapter_id), 1),
            pass_marks = CEIL(GREATEST((SELECT COALESCE(SUM(max_marks), 0)::INTEGER FROM public.chapter_questions WHERE chapter_id = v_ch.chapter_id), 1) * 0.60)::INTEGER,
            red_flag_marks = FLOOR(GREATEST((SELECT COALESCE(SUM(max_marks), 0)::INTEGER FROM public.chapter_questions WHERE chapter_id = v_ch.chapter_id), 1) * 0.50)::INTEGER
        WHERE c.id = v_ch.chapter_id;
    END LOOP;
END $$;
