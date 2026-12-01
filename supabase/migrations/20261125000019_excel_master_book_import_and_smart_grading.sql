-- ============================================================================
-- Migration 019: 7-Sheet Master Excel (.xlsx) Book Importer, Multi-Subject
-- Practical/Google Drive Tasks & Smart Auto-Grader
-- ============================================================================

-- 1. Support 'short' chapter_type alongside 'standard' and 'long'
ALTER TYPE chapter_type ADD VALUE IF NOT EXISTS 'short';

-- 2. Relax legacy rigid mark/poke check constraints so dynamic Excel mark formulas
--    (e.g. Pass 60%, Red-Flag <50%, Matching = 4 marks) work seamlessly
DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN
        SELECT c.conname, t.relname
        FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = 'public'
          AND c.contype = 'c'
          AND (
              (t.relname = 'chapters' AND (
                  pg_get_constraintdef(c.oid) ILIKE '%total_marks%'
                  OR pg_get_constraintdef(c.oid) ILIKE '%pass_marks%'
                  OR pg_get_constraintdef(c.oid) ILIKE '%red_flag_marks%'
              ))
              OR (t.relname = 'chapter_questions' AND pg_get_constraintdef(c.oid) ILIKE '%max_marks%')
              OR (t.relname = 'exercise_submissions' AND pg_get_constraintdef(c.oid) ILIKE '%awarded_marks%')
              OR (t.relname = 'pokes' AND (
                  pg_get_constraintdef(c.oid) ILIKE '%preset_message%'
                  OR pg_get_constraintdef(c.oid) ILIKE '%quick_reply%'
              ))
          )
    LOOP
        EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT IF EXISTS %I', r.relname, r.conname);
    END LOOP;
END $$;

ALTER TABLE public.chapters
    ADD CONSTRAINT chapters_marks_nonneg_chk
    CHECK (total_marks >= 0 AND pass_marks >= 0 AND red_flag_marks >= 0);

ALTER TABLE public.chapter_questions
    ADD CONSTRAINT chapter_questions_marks_range_chk
    CHECK (max_marks BETWEEN 1 AND 50);

ALTER TABLE public.exercise_submissions
    ADD CONSTRAINT exercise_submissions_marks_range_chk
    CHECK (awarded_marks IS NULL OR (awarded_marks BETWEEN 0 AND 50));

-- 3. Add Rich Sheet 1..6 Columns (100% Backward-Compatible Defaults)
ALTER TABLE public.books
    ADD COLUMN IF NOT EXISTS publisher_info TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS isbn_doi TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS suggested_pace TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS ownership_type TEXT NOT NULL DEFAULT 'sparc_inhouse',
    ADD COLUMN IF NOT EXISTS registration_fee_bdt NUMERIC(10,2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS commission_rate_percent NUMERIC(5,2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS rules_config JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.chapters
    ADD COLUMN IF NOT EXISTS title_en TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS printed_pages TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS pdf_pages TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS summary_bilingual TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS reading_matrix JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS slide_plan JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS key_terms JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS practical_task JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.chapter_questions
    ADD COLUMN IF NOT EXISTS domain TEXT NOT NULL DEFAULT 'Theoretical',
    ADD COLUMN IF NOT EXISTS difficulty TEXT NOT NULL DEFAULT 'Moderate',
    ADD COLUMN IF NOT EXISTS book_page_ref TEXT NOT NULL DEFAULT '';

ALTER TABLE public.writing_submissions
    ADD COLUMN IF NOT EXISTS submission_url TEXT NOT NULL DEFAULT '';

-- 4. Atomic 7-Sheet Master Workbook Importer RPC
CREATE OR REPLACE FUNCTION public.import_master_book_workbook_rpc(
    p_payload JSONB,
    p_target_book_id UUID DEFAULT NULL,
    p_create_default_circle BOOLEAN DEFAULT TRUE,
    p_replace_questions BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_book JSONB := COALESCE(p_payload->'book', '{}'::jsonb);
    v_chapters JSONB := COALESCE(p_payload->'chapters', '[]'::jsonb);
    v_book_id UUID := p_target_book_id;
    v_title TEXT := COALESCE(NULLIF(TRIM(v_book->>'title'), ''), 'SPARC Uploaded Book');
    v_subtitle TEXT := COALESCE(TRIM(v_book->>'subtitle'), '');
    v_author TEXT := COALESCE(NULLIF(TRIM(v_book->>'author'), ''), 'SPARC Author');
    v_category TEXT := COALESCE(NULLIF(TRIM(v_book->>'category'), ''), 'Research Methods');
    v_publisher TEXT := COALESCE(TRIM(v_book->>'publisher_info'), '');
    v_isbn TEXT := COALESCE(TRIM(v_book->>'isbn_doi'), '');
    v_pdf_url TEXT := COALESCE(TRIM(v_book->>'pdf_url'), '');
    v_pace TEXT := COALESCE(TRIM(v_book->>'suggested_pace'), '');
    v_ownership TEXT := COALESCE(NULLIF(TRIM(v_book->>'ownership_type'), ''), 'sparc_inhouse');
    v_reg_fee NUMERIC := GREATEST(COALESCE((v_book->>'registration_fee_bdt')::NUMERIC, 0), 0);
    v_comm_pct NUMERIC := GREATEST(COALESCE((v_book->>'commission_rate_percent')::NUMERIC, 0), 0);
    v_free_ch1 BOOLEAN := COALESCE((v_book->>'is_first_chapter_free')::BOOLEAN, TRUE);
    v_min_mem INTEGER := GREATEST(COALESCE((v_book->>'min_members_to_start')::INTEGER, 10), 2);
    v_max_mem INTEGER := GREATEST(COALESCE((v_book->>'max_members_limit')::INTEGER, 25), v_min_mem);
    v_is_closed BOOLEAN := LOWER(COALESCE(v_book->>'circle_access', 'open')) = 'closed';
    v_rules_cfg JSONB := COALESCE(v_book->'rules_config', '{}'::jsonb);
    v_pass_pct NUMERIC := GREATEST(COALESCE((v_rules_cfg->>'pass_mark_percent')::NUMERIC, 60), 1);
    v_red_pct NUMERIC := GREATEST(COALESCE((v_rules_cfg->>'red_flag_percent')::NUMERIC, 50), 0);
    v_decl_total_ch INTEGER := GREATEST(COALESCE((v_book->>'total_chapters')::INTEGER, jsonb_array_length(v_chapters), 1), 1);

    v_ch JSONB;
    v_ch_id UUID;
    v_ch_no INTEGER;
    v_ch_type_str TEXT;
    v_ch_type chapter_type;
    v_ch_questions JSONB;
    v_q JSONB;
    v_q_id UUID;
    v_q_no INTEGER;
    v_sec_code CHAR(1);
    v_cat_str TEXT;
    v_cat question_category;
    v_is_auto BOOLEAN;
    v_max_marks INTEGER;
    v_sum_marks INTEGER;
    v_total_marks INTEGER;
    v_pass_marks INTEGER;
    v_red_marks INTEGER;
    v_sessions INTEGER;
    v_chapters_count INTEGER := 0;
    v_questions_count INTEGER := 0;
    v_circle_id UUID := NULL;
    v_invite_code TEXT;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;
    IF NOT public.can_author_library_content() THEN
        RAISE EXCEPTION 'শুধুমাত্র অ্যাডমিন, SPARC প্রতিনিধি বা মেন্টর মাস্টার শিট ইমপোর্ট করতে পারেন।';
    END IF;

    -- A. Create or Update Book
    IF v_book_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.books WHERE id = v_book_id) THEN
        UPDATE public.books
        SET
            title = v_title,
            subtitle = CASE WHEN v_subtitle <> '' THEN v_subtitle ELSE subtitle END,
            author = v_author,
            category = v_category,
            pdf_url = CASE WHEN v_pdf_url <> '' THEN v_pdf_url ELSE pdf_url END,
            total_chapters = GREATEST(v_decl_total_ch, total_chapters),
            is_first_chapter_free = v_free_ch1,
            min_members_default = v_min_mem,
            publisher_info = v_publisher,
            isbn_doi = v_isbn,
            suggested_pace = v_pace,
            ownership_type = v_ownership,
            registration_fee_bdt = v_reg_fee,
            commission_rate_percent = v_comm_pct,
            rules_config = v_rules_cfg,
            source_attribution = COALESCE(NULLIF(CONCAT_WS(' • ', NULLIF(v_publisher, ''), NULLIF(v_isbn, '')), ''), source_attribution)
        WHERE id = v_book_id;
    ELSE
        INSERT INTO public.books (
            title, subtitle, author, category, pdf_url,
            physical_price_bdt, total_chapters, is_first_chapter_free,
            min_members_default, copyright_verified, is_published,
            source_attribution, permission_declared,
            publisher_info, isbn_doi, suggested_pace,
            ownership_type, registration_fee_bdt, commission_rate_percent, rules_config
        )
        VALUES (
            v_title,
            COALESCE(NULLIF(v_subtitle, ''), NULLIF(v_pace, ''), 'SPARC Study Circle Edition'),
            v_author,
            v_category,
            v_pdf_url,
            0.00,
            v_decl_total_ch,
            v_free_ch1,
            v_min_mem,
            TRUE,
            TRUE,
            CONCAT_WS(' • ', NULLIF(v_publisher, ''), NULLIF(v_isbn, '')),
            TRUE,
            v_publisher,
            v_isbn,
            v_pace,
            v_ownership,
            v_reg_fee,
            v_comm_pct,
            v_rules_cfg
        )
        RETURNING id INTO v_book_id;
    END IF;

    -- B. Loop through Chapters (Sheet 2 + merged Sheets 3, 4, 5, 6)
    FOR v_ch IN SELECT * FROM jsonb_array_elements(v_chapters)
    LOOP
        v_ch_no := GREATEST(COALESCE((v_ch->>'chapter_no')::INTEGER, 1), 1);
        v_ch_type_str := LOWER(COALESCE(v_ch->>'type', 'standard'));
        v_ch_type := CASE
            WHEN v_ch_type_str = 'long' THEN 'long'::chapter_type
            WHEN v_ch_type_str = 'short' THEN 'short'::chapter_type
            ELSE 'standard'::chapter_type
        END;

        v_ch_questions := COALESCE(v_ch->'questions', '[]'::jsonb);

        -- Calculate total marks dynamically from Sheet 5 questions if present, else sensible defaults
        SELECT COALESCE(SUM(GREATEST(COALESCE((q_el->>'max_marks')::INTEGER, 1), 1)), 0)::INTEGER
        INTO v_sum_marks
        FROM jsonb_array_elements(v_ch_questions) AS q_el;

        IF v_sum_marks > 0 THEN
            v_total_marks := v_sum_marks;
            v_pass_marks := CEIL(v_total_marks * (v_pass_pct / 100.0))::INTEGER;
            v_red_marks := FLOOR(v_total_marks * (v_red_pct / 100.0))::INTEGER;
        ELSE
            v_total_marks := CASE WHEN v_ch_type = 'long' THEN 61 WHEN v_ch_type = 'short' THEN 30 ELSE 52 END;
            v_pass_marks := CEIL(v_total_marks * (v_pass_pct / 100.0))::INTEGER;
            v_red_marks := FLOOR(v_total_marks * (v_red_pct / 100.0))::INTEGER;
        END IF;

        v_sessions := CASE
            WHEN COALESCE((v_ch->>'sessions_req')::INTEGER, 1) >= 2 THEN 2
            ELSE 1
        END;

        INSERT INTO public.chapters (
            book_id, chapter_no, title, title_en, type,
            printed_pages, pdf_pages, total_pages, default_reading_minutes,
            session_parts, sections, page_matrix, reading_matrix, slide_plan,
            key_terms, flash_notes, learning_outcomes,
            practical_task, writing_task_prompt, writing_min_words, writing_max_words,
            summary_bilingual, total_marks, pass_marks, red_flag_marks,
            content_mode
        )
        VALUES (
            v_book_id,
            v_ch_no,
            COALESCE(NULLIF(TRIM(v_ch->>'title'), ''), 'অধ্যায় ' || v_ch_no),
            COALESCE(TRIM(v_ch->>'title_en'), ''),
            v_ch_type,
            COALESCE(TRIM(v_ch->>'printed_pages'), ''),
            COALESCE(TRIM(v_ch->>'pdf_pages'), ''),
            GREATEST(COALESCE((v_ch->>'total_pages')::INTEGER, 12), 1),
            GREATEST(COALESCE((v_ch->>'default_reading_minutes')::INTEGER, 60), 5),
            v_sessions,
            COALESCE(v_ch->'sections', '[]'::jsonb),
            COALESCE(v_ch->'reading_matrix', '[]'::jsonb),
            COALESCE(v_ch->'reading_matrix', '[]'::jsonb),
            COALESCE(v_ch->'slide_plan', '[]'::jsonb),
            COALESCE(v_ch->'key_terms', '[]'::jsonb),
            COALESCE(v_ch->'flash_notes', '[]'::jsonb),
            COALESCE(v_ch->'learning_outcomes', '[]'::jsonb),
            COALESCE(v_ch->'practical_task', '{}'::jsonb),
            COALESCE(
                NULLIF(TRIM(v_ch->>'writing_task_prompt'), ''),
                'এই অধ্যায়ের মূল তাত্ত্বিক যুক্তি ও প্রয়োগ বিশ্লেষণ করে আপনার গবেষণা অনুচ্ছেদ লিখুন।'
            ),
            GREATEST(COALESCE((v_ch->>'min_words')::INTEGER, 500), 20),
            GREATEST(COALESCE((v_ch->>'max_words')::INTEGER, 700), 50),
            COALESCE(TRIM(v_ch->>'summary_bilingual'), ''),
            v_total_marks,
            v_pass_marks,
            v_red_marks,
            CASE WHEN v_pdf_url <> '' THEN 'pdf' ELSE 'text' END
        )
        ON CONFLICT (book_id, chapter_no) DO UPDATE SET
            title = EXCLUDED.title,
            title_en = CASE WHEN EXCLUDED.title_en <> '' THEN EXCLUDED.title_en ELSE public.chapters.title_en END,
            type = EXCLUDED.type,
            printed_pages = CASE WHEN EXCLUDED.printed_pages <> '' THEN EXCLUDED.printed_pages ELSE public.chapters.printed_pages END,
            pdf_pages = CASE WHEN EXCLUDED.pdf_pages <> '' THEN EXCLUDED.pdf_pages ELSE public.chapters.pdf_pages END,
            total_pages = EXCLUDED.total_pages,
            default_reading_minutes = EXCLUDED.default_reading_minutes,
            session_parts = EXCLUDED.session_parts,
            sections = CASE WHEN jsonb_array_length(EXCLUDED.sections) > 0 THEN EXCLUDED.sections ELSE public.chapters.sections END,
            page_matrix = CASE WHEN jsonb_array_length(EXCLUDED.reading_matrix) > 0 THEN EXCLUDED.reading_matrix ELSE public.chapters.page_matrix END,
            reading_matrix = CASE WHEN jsonb_array_length(EXCLUDED.reading_matrix) > 0 THEN EXCLUDED.reading_matrix ELSE public.chapters.reading_matrix END,
            slide_plan = CASE WHEN jsonb_array_length(EXCLUDED.slide_plan) > 0 THEN EXCLUDED.slide_plan ELSE public.chapters.slide_plan END,
            key_terms = CASE WHEN jsonb_array_length(EXCLUDED.key_terms) > 0 THEN EXCLUDED.key_terms ELSE public.chapters.key_terms END,
            flash_notes = CASE WHEN jsonb_array_length(EXCLUDED.flash_notes) > 0 THEN EXCLUDED.flash_notes ELSE public.chapters.flash_notes END,
            learning_outcomes = CASE WHEN jsonb_array_length(EXCLUDED.learning_outcomes) > 0 THEN EXCLUDED.learning_outcomes ELSE public.chapters.learning_outcomes END,
            practical_task = CASE WHEN EXCLUDED.practical_task <> '{}'::jsonb THEN EXCLUDED.practical_task ELSE public.chapters.practical_task END,
            writing_task_prompt = CASE WHEN TRIM(v_ch->>'writing_task_prompt') <> '' THEN EXCLUDED.writing_task_prompt ELSE public.chapters.writing_task_prompt END,
            writing_min_words = EXCLUDED.writing_min_words,
            writing_max_words = EXCLUDED.writing_max_words,
            summary_bilingual = CASE WHEN EXCLUDED.summary_bilingual <> '' THEN EXCLUDED.summary_bilingual ELSE public.chapters.summary_bilingual END,
            total_marks = CASE WHEN v_sum_marks > 0 THEN EXCLUDED.total_marks ELSE public.chapters.total_marks END,
            pass_marks = CASE WHEN v_sum_marks > 0 THEN EXCLUDED.pass_marks ELSE public.chapters.pass_marks END,
            red_flag_marks = CASE WHEN v_sum_marks > 0 THEN EXCLUDED.red_flag_marks ELSE public.chapters.red_flag_marks END
        RETURNING id INTO v_ch_id;

        v_chapters_count := v_chapters_count + 1;

        -- C. Import Questions & Answer Keys for this Chapter (if provided in Sheet 5)
        IF jsonb_array_length(v_ch_questions) > 0 THEN
            IF p_replace_questions THEN
                DELETE FROM public.chapter_questions WHERE chapter_id = v_ch_id;
            END IF;

            FOR v_q IN SELECT * FROM jsonb_array_elements(v_ch_questions)
            LOOP
                v_q_no := GREATEST(COALESCE((v_q->>'question_no')::INTEGER, 1), 1);
                v_is_auto := COALESCE((v_q->>'is_auto_scored')::BOOLEAN, TRUE);
                v_cat_str := LOWER(COALESCE(v_q->>'category', 'mcq'));
                v_cat := CASE
                    WHEN v_cat_str IN ('fill_blank', 'fill in the blank') THEN 'fill_blank'::question_category
                    WHEN v_cat_str IN ('one_word', 'one word') THEN 'one_word'::question_category
                    WHEN v_cat_str IN ('mcq', 'multiple choice') THEN 'mcq'::question_category
                    WHEN v_cat_str IN ('true_false', 'true/false', 'boolean') THEN 'true_false'::question_category
                    WHEN v_cat_str IN ('matching', 'match') THEN 'matching'::question_category
                    WHEN v_cat_str IN ('short_answer', 'short answer') THEN 'short_answer'::question_category
                    WHEN v_cat_str IN ('compare', 'comparison') THEN 'compare'::question_category
                    WHEN v_cat_str IN ('scenario', 'case') THEN 'scenario'::question_category
                    WHEN v_cat_str IN ('application', 'practical') THEN 'application'::question_category
                    WHEN v_cat_str IN ('critical_thinking', 'critical thinking') THEN 'critical_thinking'::question_category
                    WHEN v_is_auto THEN 'mcq'::question_category
                    ELSE 'short_answer'::question_category
                END;

                v_sec_code := UPPER(LEFT(COALESCE(NULLIF(TRIM(v_q->>'section_code'), ''), 'C'), 1));
                IF v_sec_code NOT IN ('A','B','C','D','E','F','G','H','I','J') THEN
                    v_sec_code := CASE WHEN v_is_auto THEN 'C' ELSE 'F' END;
                END IF;

                v_max_marks := GREATEST(COALESCE((v_q->>'max_marks')::INTEGER, CASE WHEN v_is_auto THEN 1 ELSE 3 END), 1);

                INSERT INTO public.chapter_questions (
                    chapter_id, question_no, section_code, category,
                    is_auto_scored, is_genuineness_check, max_marks,
                    prompt_bn, prompt_en, options,
                    domain, difficulty, book_page_ref
                )
                VALUES (
                    v_ch_id,
                    v_q_no,
                    v_sec_code,
                    v_cat,
                    v_is_auto,
                    COALESCE((v_q->>'is_genuineness_check')::BOOLEAN, FALSE),
                    v_max_marks,
                    COALESCE(NULLIF(TRIM(v_q->>'prompt_bn'), ''), COALESCE(TRIM(v_q->>'prompt_en'), 'প্রশ্ন ' || v_q_no)),
                    COALESCE(TRIM(v_q->>'prompt_en'), ''),
                    COALESCE(v_q->'options', '[]'::jsonb),
                    COALESCE(NULLIF(TRIM(v_q->>'domain'), ''), 'Theoretical'),
                    COALESCE(NULLIF(TRIM(v_q->>'difficulty'), ''), 'Moderate'),
                    COALESCE(TRIM(v_q->>'book_page_ref'), '')
                )
                ON CONFLICT (chapter_id, question_no) DO UPDATE SET
                    section_code = EXCLUDED.section_code,
                    category = EXCLUDED.category,
                    is_auto_scored = EXCLUDED.is_auto_scored,
                    is_genuineness_check = EXCLUDED.is_genuineness_check,
                    max_marks = EXCLUDED.max_marks,
                    prompt_bn = EXCLUDED.prompt_bn,
                    prompt_en = EXCLUDED.prompt_en,
                    options = EXCLUDED.options,
                    domain = EXCLUDED.domain,
                    difficulty = EXCLUDED.difficulty,
                    book_page_ref = EXCLUDED.book_page_ref
                RETURNING id INTO v_q_id;

                INSERT INTO public.chapter_answer_keys (
                    question_id, correct_answer, explanation_bn, explanation_en, supervisor_model_points
                )
                VALUES (
                    v_q_id,
                    to_jsonb(COALESCE(v_q->>'correct_answer', '')),
                    COALESCE(TRIM(v_q->>'explanation_bn'), ''),
                    COALESCE(TRIM(v_q->>'explanation_en'), ''),
                    COALESCE(v_q->'model_points', '[]'::jsonb)
                )
                ON CONFLICT (question_id) DO UPDATE SET
                    correct_answer = EXCLUDED.correct_answer,
                    explanation_bn = EXCLUDED.explanation_bn,
                    explanation_en = EXCLUDED.explanation_en,
                    supervisor_model_points = EXCLUDED.supervisor_model_points;

                v_questions_count := v_questions_count + 1;
            END LOOP;
        END IF;
    END LOOP;

    -- Keep books.total_chapters synced
    UPDATE public.books
    SET total_chapters = GREATEST(
        v_decl_total_ch,
        (SELECT COUNT(*)::INTEGER FROM public.chapters WHERE book_id = v_book_id),
        1
    )
    WHERE id = v_book_id;

    -- D. Optionally create initial Study Circle from Sheet 1 settings if none exists yet
    IF p_create_default_circle THEN
        SELECT id INTO v_circle_id
        FROM public.study_circles
        WHERE book_id = v_book_id
        ORDER BY created_at ASC
        LIMIT 1;

        IF v_circle_id IS NULL THEN
            v_invite_code := CASE
                WHEN v_is_closed THEN 'SPARC' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 4))
                ELSE NULL
            END;

            INSERT INTO public.study_circles (
                name, book_id, created_by, min_members_required, max_members,
                status, supervisor_id, supervisor_assignment_type, circle_lead_id,
                is_private, invite_code, session_schedule_label, circle_rules
            )
            VALUES (
                v_title || ' — কোহর্ট ১',
                v_book_id,
                v_uid,
                v_min_mem,
                v_max_mem,
                'forming',
                v_uid,
                'admin_assigned',
                v_uid,
                v_is_closed,
                v_invite_code,
                COALESCE(NULLIF(v_pace, ''), 'শুক্রবার রাত ৮:৩০'),
                'নিয়মিত অধ্যায় পড়া, নির্ধারিত অনুশীলনী সম্পন্ন করা এবং একাডেমিক আলোচনায় সক্রিয় অংশ নেওয়া।'
            )
            RETURNING id INTO v_circle_id;

            INSERT INTO public.study_circle_members (circle_id, user_id, invite_status)
            VALUES (v_circle_id, v_uid, 'joined')
            ON CONFLICT DO NOTHING;
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'book_id', v_book_id,
        'book_title', v_title,
        'chapters_upserted', v_chapters_count,
        'questions_imported', v_questions_count,
        'circle_id', v_circle_id
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.import_master_book_workbook_rpc(JSONB, UUID, BOOLEAN, BOOLEAN) TO authenticated;

-- 5. Smart Auto-Grader Upgrade: Pipe Synonyms ('3|three'), Case-Insensitive,
--    MCQ Option Letter ('A'/'B'/'C'/'D' <-> Option Text), & Dynamic Max Marks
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
    v_student_str TEXT;
    v_token TEXT;
    v_matched BOOLEAN;
    v_opt_idx INTEGER;
    v_auto_total INTEGER := 0;
    v_genuineness_ok BOOLEAN := TRUE;
    v_attempt INTEGER := 1;
    v_marks INTEGER;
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

        v_marks := NULL;
        IF v_q.is_auto_scored THEN
            SELECT correct_answer INTO v_correct
            FROM public.chapter_answer_keys
            WHERE question_id = v_q.id;

            v_student_str := LOWER(REGEXP_REPLACE(TRIM(COALESCE(v_item->>'answer', '')), '\s+', ' ', 'g'));
            v_correct_str := COALESCE(
                CASE
                    WHEN jsonb_typeof(v_correct) = 'string' THEN v_correct#>>'{}'
                    ELSE v_correct::TEXT
                END,
                ''
            );

            v_matched := FALSE;
            IF v_student_str <> '' AND TRIM(v_correct_str) <> '' THEN
                -- Check each pipe-separated acceptable answer (e.g. '3|three')
                FOREACH v_token IN ARRAY string_to_array(v_correct_str, '|')
                LOOP
                    v_token := LOWER(REGEXP_REPLACE(TRIM(v_token), '\s+', ' ', 'g'));
                    IF v_token = '' THEN
                        CONTINUE;
                    END IF;

                    IF v_student_str = v_token THEN
                        v_matched := TRUE;
                        EXIT;
                    END IF;

                    -- MCQ letter mapping: 'a'->0, 'b'->1, 'c'->2, 'd'->3
                    IF v_token IN ('a', 'b', 'c', 'd') AND jsonb_typeof(v_q.options) = 'array' THEN
                        v_opt_idx := ASCII(v_token) - ASCII('a');
                        IF v_opt_idx >= 0 AND v_opt_idx < jsonb_array_length(v_q.options) THEN
                            IF v_student_str = LOWER(REGEXP_REPLACE(TRIM(COALESCE(v_q.options->>v_opt_idx, '')), '\s+', ' ', 'g')) THEN
                                v_matched := TRUE;
                                EXIT;
                            END IF;
                        END IF;
                    END IF;
                END LOOP;
            END IF;

            IF v_matched THEN
                v_marks := GREATEST(COALESCE(v_q.max_marks, 1), 1);
                v_auto_total := v_auto_total + v_marks;
            ELSE
                v_marks := 0;
                IF v_q.is_genuineness_check THEN
                    v_genuineness_ok := FALSE;
                END IF;
            END IF;
        END IF;

        INSERT INTO public.exercise_submissions (
            progress_id, question_id, attempt_no, answer_payload, is_locked, awarded_marks
        )
        VALUES (
            p_progress_id, v_q.id, v_attempt, v_item->'answer', TRUE, v_marks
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
        'attempt_no', v_attempt
    );
END;
$$;

-- 6. Upgrade submit_writing_task_rpc to support Google Drive / Practical Links
--    and auto-initialize chapter_progress if needed
CREATE OR REPLACE FUNCTION public.submit_writing_task_rpc(
    p_circle_id UUID,
    p_chapter_no INTEGER,
    p_content TEXT,
    p_language TEXT DEFAULT 'bn',
    p_ai_feedback JSONB DEFAULT NULL,
    p_submission_url TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_prog public.chapter_progress%ROWTYPE;
    v_book_id UUID;
    v_ch_id UUID;
    v_words INTEGER;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    SELECT * INTO v_prog
    FROM public.chapter_progress
    WHERE circle_id = p_circle_id AND user_id = v_uid AND chapter_no = p_chapter_no;

    IF NOT FOUND THEN
        SELECT c.book_id, ch.id INTO v_book_id, v_ch_id
        FROM public.study_circles c
        JOIN public.chapters ch ON ch.book_id = c.book_id AND ch.chapter_no = p_chapter_no
        WHERE c.id = p_circle_id
        LIMIT 1;

        IF v_ch_id IS NULL THEN
            RAISE EXCEPTION 'এই সার্কেলে নির্বাচিত অধ্যায়টি পাওয়া যায়নি।';
        END IF;

        INSERT INTO public.chapter_progress (
            circle_id, user_id, chapter_id, chapter_no, status, reading_completed_at
        )
        VALUES (
            p_circle_id, v_uid, v_ch_id, p_chapter_no, 'Reading Completed', NOW()
        )
        RETURNING * INTO v_prog;
    ELSE
        SELECT book_id INTO v_book_id FROM public.chapters WHERE id = v_prog.chapter_id;
    END IF;

    v_words := CASE
        WHEN TRIM(COALESCE(p_content, '')) = '' THEN 0
        ELSE COALESCE(array_length(regexp_split_to_array(TRIM(p_content), '\s+'), 1), 0)
    END;

    INSERT INTO public.writing_submissions (
        progress_id, user_id, book_id, chapter_no, title,
        content, word_count, language, ai_feedback, submission_url
    )
    VALUES (
        v_prog.id, v_uid, v_book_id, p_chapter_no,
        'Chapter ' || p_chapter_no || ' Practical / Research Submission',
        COALESCE(TRIM(p_content), ''),
        v_words,
        CASE WHEN p_language = 'en' THEN 'en' ELSE 'bn' END,
        p_ai_feedback,
        COALESCE(TRIM(p_submission_url), '')
    )
    ON CONFLICT (progress_id) DO UPDATE SET
        content = EXCLUDED.content,
        word_count = EXCLUDED.word_count,
        language = EXCLUDED.language,
        ai_feedback = COALESCE(EXCLUDED.ai_feedback, public.writing_submissions.ai_feedback),
        submission_url = EXCLUDED.submission_url,
        updated_at = NOW();

    UPDATE public.chapter_progress
    SET writing_task_submitted = TRUE,
        updated_at = NOW()
    WHERE id = v_prog.id;

    RETURN jsonb_build_object(
        'submitted', TRUE,
        'word_count', v_words,
        'status', v_prog.status
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.submit_writing_task_rpc(UUID, INTEGER, TEXT, TEXT, JSONB, TEXT) TO authenticated;
