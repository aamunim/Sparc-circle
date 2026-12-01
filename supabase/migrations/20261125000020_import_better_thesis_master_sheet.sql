-- ============================================================================
-- Migration 020: Direct Live Import of SPARC_Book_Upload_Template.xlsx
--   Book: "How to Write a Better Thesis" (Evans, Gruba, Zobel — 12 Chapters)
--   Imports all 7 sheets (Book Config, 12 Chapters, Reading Matrix, 40-min
--   Slide Plan, Key Terms, 6 Learning Objectives, 13 Questions + Locked Answer
--   Keys, Practical Tasks & Cohort 1 Study Circle) directly into live DB.
-- ============================================================================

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
    IF session_user NOT IN ('postgres', 'supabase_admin') THEN
        IF v_uid IS NULL THEN
            RAISE EXCEPTION 'Authentication required';
        END IF;
        IF NOT public.can_author_library_content() THEN
            RAISE EXCEPTION 'শুধুমাত্র অ্যাডমিন, SPARC প্রতিনিধি বা মেন্টর মাস্টার শিট ইমপোর্ট করতে পারেন।';
        END IF;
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
    IF p_create_default_circle AND v_uid IS NOT NULL THEN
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



DO $outer$
DECLARE
    v_admin_uid UUID;
    v_existing_book UUID;
    v_payload JSONB := $json$
{
  "book": {
    "title": "How to Write a Better Thesis",
    "subtitle": "1 chapter every 10-14 days (~6 months total)",
    "author": "David Evans, Paul Gruba, Justin Zobel",
    "publisher_info": "3rd Edition, Springer International Publishing, 2014",
    "isbn_doi": "ISBN 978-3-319-04286-2 | DOI 10.1007/978-3-319-04286-2",
    "category": "Research Methods",
    "pdf_url": "",
    "total_chapters": 12,
    "suggested_pace": "1 chapter every 10-14 days (~6 months total)",
    "ownership_type": "sparc_inhouse",
    "mentor_name": "SPARC Assigned Supervisor",
    "registration_fee_bdt": 1000,
    "commission_rate_percent": 0,
    "is_first_chapter_free": true,
    "circle_access": "closed",
    "min_members_to_start": 10,
    "max_members_limit": 20,
    "rules_config": {
      "progress_mode": "collective",
      "rules_source": "sparc_default",
      "pass_mark_percent": 60,
      "red_flag_percent": 50,
      "reattempt_wait_hours": 48,
      "group_threshold_percent": 80,
      "max_session_interval_days": 10,
      "poke_sender_limit_daily": 3,
      "quiet_hours": "22:00 - 07:00",
      "practical_submission_mode": "In-App Text / Google Drive",
      "mentor_name": "SPARC Assigned Supervisor"
    }
  },
  "chapters": [
    {
      "chapter_no": 1,
      "title": "থিসিস কী? (+ ভূমিকা ও পরিশিষ্ট)",
      "title_en": "What Is a Thesis? (+ Intro & Appendix)",
      "type": "standard",
      "printed_pages": "ix-x, 1-7, 153-155",
      "pdf_pages": "8-9, 14-20, 160-162",
      "total_pages": 12,
      "default_reading_minutes": 60,
      "sessions_req": 1,
      "sections": [
        {
          "id": "s-1-1",
          "title": "Introduction"
        },
        {
          "id": "s-1-2",
          "title": "Criteria & attributes"
        },
        {
          "id": "s-1-3",
          "title": "Guidelines for examiners"
        },
        {
          "id": "s-1-4",
          "title": "Types of thesis"
        },
        {
          "id": "s-1-5",
          "title": "Look at other theses"
        },
        {
          "id": "s-1-6",
          "title": "Examiners' reports & outcomes"
        },
        {
          "id": "s-1-7",
          "title": "Summary"
        },
        {
          "id": "s-1-8",
          "title": "Appendix"
        }
      ],
      "genuineness_q_nos": [
        3,
        8,
        9,
        12,
        15
      ],
      "unlock_condition": "Open on enrolment",
      "summary_bilingual": "Defines a thesis as an extended argument making an original contribution to pass an examination. বাংলা: থিসিস হলো একটি বর্ধিত যুক্তি যার মূল উদ্দেশ্য পরীক্ষায় উত্তীর্ণ হওয়া।",
      "reading_matrix": [
        {
          "seq_no": 1,
          "session_no": 1,
          "printed_pages": "pp. ix-x",
          "pdf_pages": "PDF 8-9",
          "duration_min": 10,
          "title": "Introduction; Using This Book",
          "focus_en": "Brian's example; chapter plan; start writing early",
          "focus_bn": "ভূমিকা ও আগেভাগে লেখা শুরু",
          "activity": "Qs: 9, 18"
        },
        {
          "seq_no": 2,
          "session_no": 1,
          "printed_pages": "p. 1",
          "pdf_pages": "PDF 14",
          "duration_min": 10,
          "title": "Definition; criteria",
          "focus_en": "Extended argument; get your university's examination guidelines",
          "focus_bn": "সংজ্ঞা ও নির্দেশিকা সংগ্রহ",
          "activity": "Qs: 1, 6, 10, 16, 23"
        },
        {
          "seq_no": 3,
          "session_no": 1,
          "printed_pages": "p. 2",
          "pdf_pages": "PDF 15",
          "duration_min": 10,
          "title": "Attributes; guidelines for examiners",
          "focus_en": "Attributes are about the candidate; primary purpose; eight examiner questions",
          "focus_bn": "সফলতার বৈশিষ্ট্য ও আট প্রশ্ন",
          "activity": "Qs: 2, 11, 17, 21, 23"
        },
        {
          "seq_no": 4,
          "session_no": 1,
          "printed_pages": "pp. 3-4",
          "pdf_pages": "PDF 16-17",
          "duration_min": 15,
          "title": "Types of thesis; look at other theses",
          "focus_en": "Honours (~10k), Masters by research (30-40k), PhD (~80-100k); read theses <=3 yrs old",
          "focus_bn": "থিসিসের ধরন ও অন্য থিসিস পড়া",
          "activity": "Qs: 3, 7, 12, 13, 19, 24"
        },
        {
          "seq_no": 5,
          "session_no": 1,
          "printed_pages": "pp. 153-155",
          "pdf_pages": "PDF 160-162",
          "duration_min": 15,
          "title": "Appendix: examiners' reports",
          "focus_en": "Quality determined in formative stages; high-quality vs poor thesis checklists",
          "focus_bn": "উচ্চমান বনাম দুর্বল থিসিসের চেকলিস্ট",
          "activity": "Qs: 5, 8, 20, 22, 28, 29, 30"
        }
      ],
      "slide_plan": [
        {
          "seq_no": 1,
          "session_no": 1,
          "printed_pages": "p. ix",
          "pdf_pages": "PDF 8",
          "duration_min": 3,
          "title": "Slide 1: Brian Passed",
          "focus_en": "Why some theses pass easily with minor corrections",
          "focus_bn": "ব্রায়ানের সাফল্য",
          "activity": "Intro hook"
        },
        {
          "seq_no": 2,
          "session_no": 1,
          "printed_pages": "pp. 1-2",
          "pdf_pages": "PDF 14-15",
          "duration_min": 4,
          "title": "Slide 2: A Thesis Is an Argument",
          "focus_en": "Definition; primary purpose = pass an examination",
          "focus_bn": "সংজ্ঞা ও উদ্দেশ্য",
          "activity": "Ask: What is the purpose of your thesis?"
        },
        {
          "seq_no": 3,
          "session_no": 1,
          "printed_pages": "pp. 2-3",
          "pdf_pages": "PDF 15-16",
          "duration_min": 6,
          "title": "Slide 3: Eight Examiner Questions",
          "focus_en": "From literature appraisal to substantive original contribution",
          "focus_bn": "পরীক্ষকের আট প্রশ্ন",
          "activity": "Poll: Which question worries you most?"
        },
        {
          "seq_no": 4,
          "session_no": 1,
          "printed_pages": "pp. 153-155",
          "pdf_pages": "PDF 160-162",
          "duration_min": 6,
          "title": "Slide 4: Strong vs Poor Theses",
          "focus_en": "McDonald's checklists; start writing early",
          "focus_bn": "উচ্চমান বনাম দুর্বল থিসিস",
          "activity": "Pick one strength to aim for"
        }
      ],
      "key_terms": [
        {
          "term": "Thesis",
          "meaning_en": "Extended argument making an original contribution, produced for assessment",
          "meaning_bn": "থিসিস / অভিসন্দর্ভ — বর্ধিত যুক্তি ও মৌলিক অবদান",
          "book_page": "p. 1"
        },
        {
          "term": "Critical appraisal",
          "meaning_en": "Evaluating, not just describing, previous work",
          "meaning_bn": "সমালোচনামূলক মূল্যায়ন",
          "book_page": "pp. 2-3"
        },
        {
          "term": "Microgarbling",
          "meaning_en": "Paragraphs and sections without a clear thread of ideas",
          "meaning_bn": "এলোমেলো ও ধারাবাহিকতাহীন লেখা",
          "book_page": "p. 155"
        }
      ],
      "flash_notes": [
        "📖 সারসংক্ষেপ: Defines a thesis as an extended argument making an original contribution to pass an examination. বাংলা: থিসিস হলো একটি বর্ধিত যুক্তি যার মূল উদ্দেশ্য পরীক্ষায় উত্তীর্ণ হওয়া।",
        "🔑 Thesis (p. 1): থিসিস / অভিসন্দর্ভ — বর্ধিত যুক্তি ও মৌলিক অবদান — Extended argument making an original contribution, produced for assessment",
        "🔑 Critical appraisal (pp. 2-3): সমালোচনামূলক মূল্যায়ন — Evaluating, not just describing, previous work",
        "🔑 Microgarbling (p. 155): এলোমেলো ও ধারাবাহিকতাহীন লেখা — Paragraphs and sections without a clear thread of ideas"
      ],
      "learning_outcomes": [
        "LO1 [Understand]: আমি থিসিসের সংজ্ঞা ও মূল উদ্দেশ্য ব্যাখ্যা করেছি। (I defined a thesis and its primary purpose.)",
        "LO2 [Understand]: আমি বৈশিষ্ট্য ও আট প্রশ্ন ব্যাখ্যা করেছি। (I explained the attributes and the eight examiner questions.)",
        "LO3 [Understand]: আমি থিসিসের ধরন তুলনা করেছি। (I compared types of thesis.)",
        "LO4 [Analyse]: আমি পরীক্ষকের মতো থিসিস বিশ্লেষণ করেছি। (I analysed other theses as an examiner would.)",
        "LO5 [Understand]: আমি পাঁচটি ফলাফল বর্ণনা করেছি। (I described the five examination outcomes.)",
        "LO6 [Evaluate]: আমি চেকলিস্ট দিয়ে থিসিস মূল্যায়ন করেছি। (I evaluated theses with the quality checklists.)"
      ],
      "questions": [
        {
          "question_no": 1,
          "section_code": "A",
          "category": "fill_blank",
          "question_type_label": "Fill in the Blank",
          "is_auto_scored": true,
          "is_genuineness_check": false,
          "max_marks": 1,
          "domain": "Theoretical",
          "difficulty": "Easy",
          "book_page_ref": "p. 1",
          "prompt_en": "Simply defined, a thesis is an extended __________.",
          "prompt_bn": "সহজভাবে, থিসিস হলো একটি বর্ধিত __________।\n(Simply defined, a thesis is an extended __________.) [p. 1]",
          "options": [],
          "correct_answer": "argument",
          "explanation_bn": "Extended argument (বর্ধিত যুক্তি)।",
          "explanation_en": "",
          "model_points": []
        },
        {
          "question_no": 3,
          "section_code": "A",
          "category": "fill_blank",
          "question_type_label": "Fill in the Blank",
          "is_auto_scored": true,
          "is_genuineness_check": true,
          "max_marks": 1,
          "domain": "Practical",
          "difficulty": "Moderate",
          "book_page_ref": "p. 4",
          "prompt_en": "When looking at other theses, choose ones that are no more than __________ years old.",
          "prompt_bn": "অন্য থিসিস দেখার সময় __________ বছরের বেশি পুরোনো নয় এমন থিসিস বেছে নিন।\n(When looking at other theses, choose ones that are no more than __________ years old.) [p. 4]",
          "options": [],
          "correct_answer": "3|three",
          "explanation_bn": "থিসিসের শৈলী দ্রুত বদলায়, তাই ৩ বছরের মধ্যে হতে হবে।",
          "explanation_en": "",
          "model_points": []
        },
        {
          "question_no": 6,
          "section_code": "B",
          "category": "one_word",
          "question_type_label": "One Word",
          "is_auto_scored": true,
          "is_genuineness_check": false,
          "max_marks": 1,
          "domain": "Theoretical",
          "difficulty": "Easy",
          "book_page_ref": "p. 1",
          "prompt_en": "Which university's examination guidelines does the book quote?",
          "prompt_bn": "বইয়ে কোন বিশ্ববিদ্যালয়ের পরীক্ষা নির্দেশিকা উদ্ধৃত?\n(Which university's examination guidelines does the book quote?) [p. 1]",
          "options": [],
          "correct_answer": "Melbourne",
          "explanation_bn": "University of Melbourne.",
          "explanation_en": "",
          "model_points": []
        },
        {
          "question_no": 8,
          "section_code": "B",
          "category": "one_word",
          "question_type_label": "One Word",
          "is_auto_scored": true,
          "is_genuineness_check": true,
          "max_marks": 1,
          "domain": "Theoretical",
          "difficulty": "Moderate",
          "book_page_ref": "p. 155",
          "prompt_en": "What term does the author use for sections and paragraphs that have no clear thread of ideas?",
          "prompt_bn": "স্পষ্ট ধারাবাহিকতাহীন এলোমেলো অনুচ্ছেদ বোঝাতে লেখক কোন শব্দ ব্যবহার করেন?\n(What term does the author use for sections and paragraphs that have no clear thread of ideas?) [p. 155]",
          "options": [],
          "correct_answer": "Microgarbling",
          "explanation_bn": "ধারাবাহিকতাহীন এলোমেলো লেখা।",
          "explanation_en": "",
          "model_points": []
        },
        {
          "question_no": 10,
          "section_code": "C",
          "category": "mcq",
          "question_type_label": "MCQ",
          "is_auto_scored": true,
          "is_genuineness_check": false,
          "max_marks": 1,
          "domain": "Theoretical",
          "difficulty": "Easy",
          "book_page_ref": "p. 1",
          "prompt_en": "Who, besides a select audience of specialists, carefully reads a given thesis?",
          "prompt_bn": "বিশেষজ্ঞ ছাড়া আর কারা একটি থিসিস মনোযোগ দিয়ে পড়েন?\n(Who, besides a select audience of specialists, carefully reads a given thesis?) [p. 1]",
          "options": [
            "The general public",
            "Journalists",
            "The project supervisors and the examiners",
            "Undergraduate students"
          ],
          "correct_answer": "The project supervisors and the examiners",
          "explanation_bn": "সুপারভাইজার ও পরীক্ষক (p. 1)।",
          "explanation_en": "",
          "model_points": []
        },
        {
          "question_no": 15,
          "section_code": "C",
          "category": "mcq",
          "question_type_label": "MCQ",
          "is_auto_scored": true,
          "is_genuineness_check": true,
          "max_marks": 1,
          "domain": "Practical",
          "difficulty": "Challenging",
          "book_page_ref": "p. 6",
          "prompt_en": "Which examination outcome requires the revised thesis to be sent back to the examiner for checking, though the degree is awarded?",
          "prompt_bn": "কোন ফলাফলে ডিগ্রি দেওয়া হলেও সংশোধিত থিসিস পরীক্ষকের কাছে ফেরত যায়?\n(Which examination outcome requires the revised thesis to be sent back to the examiner for checking, though the degree is awarded?) [p. 6]",
          "options": [
            "Award without amendment",
            "Award with minor corrections",
            "Award subject to revising part or parts of the thesis",
            "Fail without resubmission"
          ],
          "correct_answer": "Award subject to revising part or parts of the thesis",
          "explanation_bn": "তৃতীয় ফলাফল: এক বা একাধিক অংশ সংশোধন সাপেক্ষে।",
          "explanation_en": "",
          "model_points": []
        },
        {
          "question_no": 16,
          "section_code": "D",
          "category": "true_false",
          "question_type_label": "True/False",
          "is_auto_scored": true,
          "is_genuineness_check": false,
          "max_marks": 1,
          "domain": "Theoretical",
          "difficulty": "Easy",
          "book_page_ref": "p. 1",
          "prompt_en": "There are standard, generic constructions that all theses follow.",
          "prompt_bn": "সব থিসিস অনুসরণ করে এমন মানক কাঠামো আছে।\n(There are standard, generic constructions that all theses follow.) [p. 1]",
          "options": [
            "True",
            "False"
          ],
          "correct_answer": "False",
          "explanation_bn": "মিথ্যা — প্রতিটি থিসিস আলাদা (p. 1)।",
          "explanation_en": "",
          "model_points": []
        },
        {
          "question_no": 20,
          "section_code": "D",
          "category": "true_false",
          "question_type_label": "True/False",
          "is_auto_scored": true,
          "is_genuineness_check": false,
          "max_marks": 1,
          "domain": "Practical",
          "difficulty": "Moderate",
          "book_page_ref": "p. 154",
          "prompt_en": "A literature review that describes studies serially rather than interpretively is a characteristic of a poor thesis.",
          "prompt_bn": "ব্যাখ্যামূলক না হয়ে ধারাবাহিক বর্ণনামূলক সাহিত্য পর্যালোচনা দুর্বল থিসিসের বৈশিষ্ট্য।\n(A literature review that describes studies serially rather than interpretively is a characteristic of a poor thesis.) [p. 154]",
          "options": [
            "True",
            "False"
          ],
          "correct_answer": "True",
          "explanation_bn": "সত্য — পরিশিষ্ট অনুযায়ী (p. 154)।",
          "explanation_en": "",
          "model_points": []
        },
        {
          "question_no": 21,
          "section_code": "E",
          "category": "matching",
          "question_type_label": "Matching",
          "is_auto_scored": true,
          "is_genuineness_check": false,
          "max_marks": 4,
          "domain": "Theoretical",
          "difficulty": "Moderate",
          "book_page_ref": "pp. 2-3",
          "prompt_en": "Match each examiner question with what it checks: (1) literature appraisal (2) justified methods (3) literary quality (4) original contribution.",
          "prompt_bn": "পরীক্ষকের প্রশ্নকে যাচাইয়ের বিষয়ের সঙ্গে মেলান।\n(Match each examiner question with what it checks: (1) literature appraisal (2) justified methods (3) literary quality (4) original contribution.) [pp. 2-3]",
          "options": [
            "(a) write for international community",
            "(b) quality of work as a whole",
            "(c) critical approach to previous work",
            "(d) justifying methods suited to scope"
          ],
          "correct_answer": "1-c, 2-d, 3-a, 4-b",
          "explanation_bn": "প্রতিটি সঠিক জোড়ার জন্য ১ নম্বর (মোট ৪ নম্বর)।",
          "explanation_en": "",
          "model_points": []
        },
        {
          "question_no": 23,
          "section_code": "F",
          "category": "short_answer",
          "question_type_label": "Short Answer",
          "is_auto_scored": false,
          "is_genuineness_check": false,
          "max_marks": 3,
          "domain": "Theoretical",
          "difficulty": "Easy",
          "book_page_ref": "pp. 1-2",
          "prompt_en": "Explain the definition of a thesis and why the book says its primary purpose is to pass an examination.",
          "prompt_bn": "থিসিসের সংজ্ঞা এবং কেন এর মূল উদ্দেশ্য পরীক্ষায় উত্তীর্ণ হওয়া তা ব্যাখ্যা করুন।\n(Explain the definition of a thesis and why the book says its primary purpose is to pass an examination.) [pp. 1-2]",
          "options": [],
          "correct_answer": "",
          "explanation_bn": "বর্ধিত যুক্তি, প্রমাণ, মৌলিক অবদান; পণ্ডিত সমাজে প্রবেশের যোগ্যতা যাচাই (সুপারভাইজার ০-৩ নম্বর দেবেন)।",
          "explanation_en": "Extended argument: logical, structured, verifiable evidence, original contribution; examination paper judging admission to community of scholars.",
          "model_points": [
            "Extended argument: logical, structured, verifiable evidence, original contribution",
            "examination paper judging admission to community of scholars.",
            "বর্ধিত যুক্তি, প্রমাণ, মৌলিক অবদান; পণ্ডিত সমাজে প্রবেশের যোগ্যতা যাচাই (সুপারভাইজার ০-৩ নম্বর দেবেন)।"
          ]
        },
        {
          "question_no": 24,
          "section_code": "G",
          "category": "compare",
          "question_type_label": "Compare",
          "is_auto_scored": false,
          "is_genuineness_check": false,
          "max_marks": 3,
          "domain": "Theoretical",
          "difficulty": "Easy",
          "book_page_ref": "pp. 3-4",
          "prompt_en": "Compare an Honours minor thesis, a Masters by research thesis and a PhD thesis (length, time, supervision, examination).",
          "prompt_bn": "অনার্স ক্ষুদ্র থিসিস, গবেষণাভিত্তিক মাস্টার্স ও পিএইচডি থিসিসের তুলনা করুন।\n(Compare an Honours minor thesis, a Masters by research thesis and a PhD thesis (length, time, supervision, examination).) [pp. 3-4]",
          "options": [],
          "correct_answer": "",
          "explanation_bn": "দৈর্ঘ্য, সময়, তত্ত্বাবধান ও পরীক্ষকের পার্থক্য সঠিকভাবে উল্লেখ করতে হবে।",
          "explanation_en": "Honours: ~10k words, 1 yr, departmental; Masters by research: 30-40k, 1-2 yrs, external; PhD: 80-100k, ~3 yrs, two external examiners.",
          "model_points": [
            "Honours: ~10k words, 1 yr, departmental",
            "Masters by research: 30-40k, 1-2 yrs, external",
            "PhD: 80-100k, ~3 yrs, two external examiners.",
            "দৈর্ঘ্য, সময়, তত্ত্বাবধান ও পরীক্ষকের পার্থক্য সঠিকভাবে উল্লেখ করতে হবে।"
          ]
        },
        {
          "question_no": 29,
          "section_code": "H",
          "category": "scenario",
          "question_type_label": "Scenario",
          "is_auto_scored": false,
          "is_genuineness_check": false,
          "max_marks": 3,
          "domain": "Practical",
          "difficulty": "Challenging",
          "book_page_ref": "pp. 2-3, 153-155",
          "prompt_en": "A member says, 'My research is excellent, so the examiners will not care about writing quality.' Respond using examiner questions and Appendix.",
          "prompt_bn": "একজন সদস্য বলেন, 'আমার গবেষণা চমৎকার, তাই পরীক্ষক লেখার মান নিয়ে মাথা ঘামাবেন না।' জবাব দিন।\n(A member says, 'My research is excellent, so the examiners will not care about writing quality.' Respond using examiner questions and Appendix.) [pp. 2-3, 153-155]",
          "options": [],
          "correct_answer": "",
          "explanation_bn": "প্রশ্ন ৭ ও পরিশিষ্টের মানদণ্ড উল্লেখ করে লেখার মানের গুরুত্ব ব্যাখ্যা করতে হবে।",
          "explanation_en": "Examiner Q7 explicitly assesses literary quality; Appendix lists elegant expression & proofreading as high-quality; poor writing hides the argument.",
          "model_points": [
            "Examiner Q7 explicitly assesses literary quality",
            "Appendix lists elegant expression & proofreading as high-quality",
            "poor writing hides the argument.",
            "প্রশ্ন ৭ ও পরিশিষ্টের মানদণ্ড উল্লেখ করে লেখার মানের গুরুত্ব ব্যাখ্যা করতে হবে।"
          ]
        },
        {
          "question_no": 30,
          "section_code": "J",
          "category": "critical_thinking",
          "question_type_label": "Critical Thinking",
          "is_auto_scored": false,
          "is_genuineness_check": false,
          "max_marks": 3,
          "domain": "Practical",
          "difficulty": "Challenging",
          "book_page_ref": "p. 155",
          "prompt_en": "The authors write that most poor theses result from running out of time. Do you agree for part-time doctoral students in Bangladesh?",
          "prompt_bn": "বেশিরভাগ দুর্বল থিসিস সময় ফুরিয়ে যাওয়ার ফল। বাংলাদেশের খণ্ডকালীন ডক্টরাল শিক্ষার্থীদের জন্য কি একমত?\n(The authors write that most poor theses result from running out of time. Do you agree for part-time doctoral students in Bangladesh?) [p. 155]",
          "options": [],
          "correct_answer": "",
          "explanation_bn": "যুক্তিসংগত মতামত, সময়ের চাপের বাস্তবতা, অন্যান্য কারণ ও সমাধানের উপায়।",
          "explanation_en": "Any reasoned view: time pressure from jobs/family is real; also supervision/scope/skills; remedies: early regular writing, protected time, realistic scope.",
          "model_points": [
            "Any reasoned view: time pressure from jobs/family is real",
            "also supervision/scope/skills",
            "remedies: early regular writing, protected time, realistic scope.",
            "যুক্তিসংগত মতামত, সময়ের চাপের বাস্তবতা, অন্যান্য কারণ ও সমাধানের উপায়।"
          ]
        }
      ],
      "practical_task": {
        "title_en": "Exemplar Thesis Analysis",
        "title_bn": "আদর্শ থিসিস বিশ্লেষণ",
        "category": "Research Writing",
        "submission_type": "In-App Text / PDF",
        "connected_output": "Whole Thesis Foundation",
        "instructions_en": "(1) Find university thesis guidelines; (2) Pick 3 recent theses (<=3 yrs); (3) Write 1-page examiner-style review for each using 8 questions & Appendix; (4) List 5 features to adopt & 3 to avoid.",
        "instructions_bn": "বিশ্ববিদ্যালয়ের নির্দেশিকা সংগ্রহ; ৩টি সাম্প্রতিক থিসিসের পরীক্ষক-ধাঁচের পর্যালোচনা; গ্রহণ ও বর্জনের তালিকা জমা দিন।",
        "target_length": "1,000-1,200 words",
        "deadline_days": 10,
        "max_marks": 5,
        "grading_rubric": "Guidelines summarised (1); Suitable theses (1); Used 8 questions (1); Used Appendix checklist (1); Clear adopt/avoid list (1)",
        "private_to_mentor": false,
        "carries_forward_to": "Chapter 2: Thesis structure plan"
      },
      "writing_task_prompt": "আদর্শ থিসিস বিশ্লেষণ / Exemplar Thesis Analysis (1,000-1,200 words):\nবিশ্ববিদ্যালয়ের নির্দেশিকা সংগ্রহ; ৩টি সাম্প্রতিক থিসিসের পরীক্ষক-ধাঁচের পর্যালোচনা; গ্রহণ ও বর্জনের তালিকা জমা দিন।\n\n(1) Find university thesis guidelines; (2) Pick 3 recent theses (<=3 yrs); (3) Write 1-page examiner-style review for each using 8 questions & Appendix; (4) List 5 features to adopt & 3 to avoid.",
      "min_words": 1000,
      "max_words": 1200,
      "computed_total_marks": 24,
      "computed_pass_marks": 15
    },
    {
      "chapter_no": 2,
      "title": "থিসিসের কাঠামো",
      "title_en": "Thesis Structure",
      "type": "standard",
      "printed_pages": "9-16",
      "pdf_pages": "21-28",
      "total_pages": 8,
      "default_reading_minutes": 60,
      "sessions_req": 1,
      "sections": [
        {
          "id": "s-2-1",
          "title": "Karen's story"
        },
        {
          "id": "s-2-2",
          "title": "Trouble with new tasks"
        },
        {
          "id": "s-2-3",
          "title": "Structuring your thesis"
        },
        {
          "id": "s-2-4",
          "title": "Standard structure"
        },
        {
          "id": "s-2-5",
          "title": "Number of chapters"
        },
        {
          "id": "s-2-6",
          "title": "Narrative"
        },
        {
          "id": "s-2-7",
          "title": "Non-standard structures"
        },
        {
          "id": "s-2-8",
          "title": "Summary"
        }
      ],
      "genuineness_q_nos": [
        6,
        7,
        9,
        10,
        22
      ],
      "unlock_condition": "Chapter 1 completed",
      "summary_bilingual": "Explains the four-part standard structure (introduction, background, core, synthesis), narrative and audience. বাংলা: মানক চার অংশের কাঠামো, বর্ণনাধারা ও পাঠক।",
      "reading_matrix": [],
      "slide_plan": [],
      "key_terms": [],
      "flash_notes": [
        "📖 সারসংক্ষেপ: Explains the four-part standard structure (introduction, background, core, synthesis), narrative and audience. বাংলা: মানক চার অংশের কাঠামো, বর্ণনাধারা ও পাঠক।"
      ],
      "learning_outcomes": [],
      "questions": [],
      "practical_task": {
        "title_en": "Thesis Structure Plan",
        "title_bn": "থিসিসের কাঠামো পরিকল্পনা",
        "category": "Research Writing",
        "submission_type": "In-App Text / PDF",
        "connected_output": "Whole Thesis Structure",
        "instructions_en": "(1) Provisional title & 1-sentence aim; (2) 5-10 chapter list labelled Intro/Background/Core/Synthesis; (3) Link diagram; (4) 150-word narrative & audience statement.",
        "instructions_bn": "শিরোনাম ও এক বাক্যে লক্ষ্য; ৫-১০টি অধ্যায়ের তালিকা ও লেবেল; সংযোগ চিত্র; ১৫০ শব্দের বর্ণনাধারা।",
        "target_length": "500-800 words",
        "deadline_days": 7,
        "max_marks": 5,
        "grading_rubric": "Clear aim (1); Sensible chapter count (1); Correct labels (1); Links shown (1); Clear narrative & audience (1)",
        "private_to_mentor": false,
        "carries_forward_to": "Chapter 3: Style sheet & template"
      },
      "writing_task_prompt": "থিসিসের কাঠামো পরিকল্পনা / Thesis Structure Plan (500-800 words):\nশিরোনাম ও এক বাক্যে লক্ষ্য; ৫-১০টি অধ্যায়ের তালিকা ও লেবেল; সংযোগ চিত্র; ১৫০ শব্দের বর্ণনাধারা।\n\n(1) Provisional title & 1-sentence aim; (2) 5-10 chapter list labelled Intro/Background/Core/Synthesis; (3) Link diagram; (4) 150-word narrative & audience statement.",
      "min_words": 500,
      "max_words": 800,
      "computed_total_marks": 52,
      "computed_pass_marks": 32
    },
    {
      "chapter_no": 3,
      "title": "লেখার কৌশল ও রীতি",
      "title_en": "Mechanics of Writing",
      "type": "long",
      "printed_pages": "17-37",
      "pdf_pages": "29-49",
      "total_pages": 21,
      "default_reading_minutes": 120,
      "sessions_req": 2,
      "sections": [
        {
          "id": "s-3-1",
          "title": "Writing at a computer"
        },
        {
          "id": "s-3-2",
          "title": "Presentation"
        },
        {
          "id": "s-3-3",
          "title": "Writing tools & references"
        },
        {
          "id": "s-3-4",
          "title": "Tables & figures"
        },
        {
          "id": "s-3-5",
          "title": "Version management"
        },
        {
          "id": "s-3-6",
          "title": "Writing style & thesiese"
        },
        {
          "id": "s-3-7",
          "title": "Passive & first person"
        },
        {
          "id": "s-3-8",
          "title": "Tenses & punctuation"
        },
        {
          "id": "s-3-9",
          "title": "Appendices"
        },
        {
          "id": "s-3-10",
          "title": "Plagiarism"
        }
      ],
      "genuineness_q_nos": [
        8,
        9,
        10,
        14,
        26
      ],
      "unlock_condition": "Chapter 2 completed",
      "summary_bilingual": "Covers templates, bibliography tools, version control, avoiding thesiese, active voice and plagiarism rules. বাংলা: স্টাইল, টেমপ্লেট, সংস্করণ ব্যবস্থাপনা, স্পষ্ট শৈলী ও চৌর্যবৃত্তি।",
      "reading_matrix": [],
      "slide_plan": [],
      "key_terms": [],
      "flash_notes": [
        "📖 সারসংক্ষেপ: Covers templates, bibliography tools, version control, avoiding thesiese, active voice and plagiarism rules. বাংলা: স্টাইল, টেমপ্লেট, সংস্করণ ব্যবস্থাপনা, স্পষ্ট শৈলী ও চৌর্যবৃত্তি।"
      ],
      "learning_outcomes": [],
      "questions": [],
      "practical_task": {},
      "writing_task_prompt": "",
      "min_words": 500,
      "max_words": 700,
      "computed_total_marks": 61,
      "computed_pass_marks": 37
    },
    {
      "chapter_no": 4,
      "title": "দৃঢ় সূচনা করা",
      "title_en": "Making a Strong Start",
      "type": "long",
      "printed_pages": "39-59",
      "pdf_pages": "50-70",
      "total_pages": 21,
      "default_reading_minutes": 120,
      "sessions_req": 2,
      "sections": [
        {
          "id": "s-4-1",
          "title": "Introduction & structure"
        },
        {
          "id": "s-4-2",
          "title": "Initial efforts"
        },
        {
          "id": "s-4-3",
          "title": "Writing up at the end"
        },
        {
          "id": "s-4-4",
          "title": "Starting again"
        },
        {
          "id": "s-4-5",
          "title": "Creative process"
        },
        {
          "id": "s-4-6",
          "title": "Individual chapter"
        },
        {
          "id": "s-4-7",
          "title": "Literature"
        },
        {
          "id": "s-4-8",
          "title": "Working styles"
        },
        {
          "id": "s-4-9",
          "title": "Supervisor"
        }
      ],
      "genuineness_q_nos": [
        3,
        7,
        9,
        13,
        16,
        19
      ],
      "unlock_condition": "Chapter 3 completed",
      "summary_bilingual": "Write early alongside research, overcome writer's block, write formal chapter intros/conclusions, work honestly with supervisors.",
      "reading_matrix": [],
      "slide_plan": [],
      "key_terms": [],
      "flash_notes": [
        "📖 সারসংক্ষেপ: Write early alongside research, overcome writer's block, write formal chapter intros/conclusions, work honestly with supervisors."
      ],
      "learning_outcomes": [],
      "questions": [],
      "practical_task": {},
      "writing_task_prompt": "",
      "min_words": 500,
      "max_words": 700,
      "computed_total_marks": 61,
      "computed_pass_marks": 37
    },
    {
      "chapter_no": 5,
      "title": "ভূমিকা অধ্যায়",
      "title_en": "The Introductory Chapter",
      "type": "standard",
      "printed_pages": "61-72",
      "pdf_pages": "71-82",
      "total_pages": 12,
      "default_reading_minutes": 75,
      "sessions_req": 1,
      "sections": [
        {
          "id": "s-5-1",
          "title": "Context"
        },
        {
          "id": "s-5-2",
          "title": "Problem statement"
        },
        {
          "id": "s-5-3",
          "title": "Aim & scope"
        },
        {
          "id": "s-5-4",
          "title": "Significance"
        },
        {
          "id": "s-5-5",
          "title": "Overview"
        },
        {
          "id": "s-5-6",
          "title": "Research questions & hypotheses"
        },
        {
          "id": "s-5-7",
          "title": "Revising & aligning"
        }
      ],
      "genuineness_q_nos": [
        7,
        8,
        9,
        13,
        14
      ],
      "unlock_condition": "Chapter 4 completed",
      "summary_bilingual": "Five components of an introduction (7-10 pages), single paramount aim, aligning introduction and conclusion.",
      "reading_matrix": [],
      "slide_plan": [],
      "key_terms": [],
      "flash_notes": [
        "📖 সারসংক্ষেপ: Five components of an introduction (7-10 pages), single paramount aim, aligning introduction and conclusion."
      ],
      "learning_outcomes": [],
      "questions": [],
      "practical_task": {},
      "writing_task_prompt": "",
      "min_words": 500,
      "max_words": 700,
      "computed_total_marks": 52,
      "computed_pass_marks": 32
    },
    {
      "chapter_no": 6,
      "title": "পটভূমি অধ্যায়",
      "title_en": "Background Chapters",
      "type": "standard",
      "printed_pages": "73-82",
      "pdf_pages": "83-92",
      "total_pages": 10,
      "default_reading_minutes": 75,
      "sessions_req": 1,
      "sections": [
        {
          "id": "s-6-1",
          "title": "Four elements"
        },
        {
          "id": "s-6-2",
          "title": "Critical thinking"
        },
        {
          "id": "s-6-3",
          "title": "Context"
        },
        {
          "id": "s-6-4",
          "title": "95% syndrome"
        },
        {
          "id": "s-6-5",
          "title": "Theory & debates"
        },
        {
          "id": "s-6-6",
          "title": "Practices & baselines"
        },
        {
          "id": "s-6-7",
          "title": "Preliminary investigations"
        },
        {
          "id": "s-6-8",
          "title": "Revising"
        }
      ],
      "genuineness_q_nos": [
        6,
        7,
        8,
        9,
        21
      ],
      "unlock_condition": "Chapter 5 completed",
      "summary_bilingual": "Context and starting point for the old 'you'; avoiding the 95% syndrome; balanced engagement and gaps.",
      "reading_matrix": [],
      "slide_plan": [],
      "key_terms": [],
      "flash_notes": [
        "📖 সারসংক্ষেপ: Context and starting point for the old 'you'; avoiding the 95% syndrome; balanced engagement and gaps."
      ],
      "learning_outcomes": [],
      "questions": [],
      "practical_task": {},
      "writing_task_prompt": "",
      "min_words": 500,
      "max_words": 700,
      "computed_total_marks": 52,
      "computed_pass_marks": 32
    },
    {
      "chapter_no": 7,
      "title": "অবদান প্রতিষ্ঠা করা",
      "title_en": "Establishing Your Contribution",
      "type": "standard",
      "printed_pages": "83-95",
      "pdf_pages": "93-105",
      "total_pages": 13,
      "default_reading_minutes": 90,
      "sessions_req": 1,
      "sections": [
        {
          "id": "s-7-1",
          "title": "Kinds of contribution"
        },
        {
          "id": "s-7-2",
          "title": "Observation or innovation"
        },
        {
          "id": "s-7-3",
          "title": "Study or case study"
        },
        {
          "id": "s-7-4",
          "title": "Method & methodology"
        },
        {
          "id": "s-7-5",
          "title": "Triangulation & confounds"
        },
        {
          "id": "s-7-6",
          "title": "Measurement"
        },
        {
          "id": "s-7-7",
          "title": "Argument"
        },
        {
          "id": "s-7-8",
          "title": "Organization"
        }
      ],
      "genuineness_q_nos": [
        6,
        7,
        8,
        9,
        12
      ],
      "unlock_condition": "Chapter 6 completed",
      "summary_bilingual": "Positioning your core contribution, study vs case study, justifying methods/measures and ruling out confounds.",
      "reading_matrix": [],
      "slide_plan": [],
      "key_terms": [],
      "flash_notes": [
        "📖 সারসংক্ষেপ: Positioning your core contribution, study vs case study, justifying methods/measures and ruling out confounds."
      ],
      "learning_outcomes": [],
      "questions": [],
      "practical_task": {},
      "writing_task_prompt": "",
      "min_words": 500,
      "max_words": 700,
      "computed_total_marks": 52,
      "computed_pass_marks": 32
    },
    {
      "chapter_no": 8,
      "title": "ফলাফল ও উপাত্ত উপস্থাপন",
      "title_en": "Outcomes and Results",
      "type": "standard",
      "printed_pages": "97-112",
      "pdf_pages": "106-121",
      "total_pages": 16,
      "default_reading_minutes": 90,
      "sessions_req": 1,
      "sections": [
        {
          "id": "s-8-1",
          "title": "Quantitative or qualitative"
        },
        {
          "id": "s-8-2",
          "title": "What the data is"
        },
        {
          "id": "s-8-3",
          "title": "Presentation"
        },
        {
          "id": "s-8-4",
          "title": "Analysis"
        },
        {
          "id": "s-8-5",
          "title": "Reasoning from data (HEAT)"
        },
        {
          "id": "s-8-6",
          "title": "Reflection"
        },
        {
          "id": "s-8-7",
          "title": "Illustrations"
        }
      ],
      "genuineness_q_nos": [
        6,
        7,
        9,
        15,
        28
      ],
      "unlock_condition": "Chapter 7 completed",
      "summary_bilingual": "Organising data, representative summaries, HEAT reasoning (data to wisdom), and self-contained illustrations.",
      "reading_matrix": [],
      "slide_plan": [],
      "key_terms": [],
      "flash_notes": [
        "📖 সারসংক্ষেপ: Organising data, representative summaries, HEAT reasoning (data to wisdom), and self-contained illustrations."
      ],
      "learning_outcomes": [],
      "questions": [],
      "practical_task": {},
      "writing_task_prompt": "",
      "min_words": 500,
      "max_words": 700,
      "computed_total_marks": 52,
      "computed_pass_marks": 32
    },
    {
      "chapter_no": 9,
      "title": "আলোচনা ও ব্যাখ্যা",
      "title_en": "The Discussion or Interpretation",
      "type": "standard",
      "printed_pages": "113-119",
      "pdf_pages": "122-128",
      "total_pages": 7,
      "default_reading_minutes": 45,
      "sessions_req": 1,
      "sections": [
        {
          "id": "s-9-1",
          "title": "Phil's story"
        },
        {
          "id": "s-9-2",
          "title": "Task of the chapter"
        },
        {
          "id": "s-9-3",
          "title": "Structuring (4 steps)"
        },
        {
          "id": "s-9-4",
          "title": "Aim & scope"
        },
        {
          "id": "s-9-5",
          "title": "Writing with authority"
        },
        {
          "id": "s-9-6",
          "title": "Limitations & generalisation"
        }
      ],
      "genuineness_q_nos": [
        6,
        7,
        8,
        9,
        13
      ],
      "unlock_condition": "Chapter 8 completed",
      "summary_bilingual": "Bringing unconscious conclusions to surface, linking to framework, writing with authority on theory, practice and limitations.",
      "reading_matrix": [],
      "slide_plan": [],
      "key_terms": [],
      "flash_notes": [
        "📖 সারসংক্ষেপ: Bringing unconscious conclusions to surface, linking to framework, writing with authority on theory, practice and limitations."
      ],
      "learning_outcomes": [],
      "questions": [],
      "practical_task": {},
      "writing_task_prompt": "",
      "min_words": 500,
      "max_words": 700,
      "computed_total_marks": 52,
      "computed_pass_marks": 32
    },
    {
      "chapter_no": 10,
      "title": "উপসংহার অধ্যায়",
      "title_en": "The Conclusion",
      "type": "short",
      "printed_pages": "121-123",
      "pdf_pages": "129-131",
      "total_pages": 3,
      "default_reading_minutes": 30,
      "sessions_req": 1,
      "sections": [
        {
          "id": "s-10-1",
          "title": "Responding to aim"
        },
        {
          "id": "s-10-2",
          "title": "Summarising contribution"
        },
        {
          "id": "s-10-3",
          "title": "Implications & future work"
        }
      ],
      "genuineness_q_nos": [],
      "unlock_condition": "Chapter 9 completed",
      "summary_bilingual": "Concise conclusions responding directly to the stated aim without introducing new material.",
      "reading_matrix": [],
      "slide_plan": [],
      "key_terms": [],
      "flash_notes": [
        "📖 সারসংক্ষেপ: Concise conclusions responding directly to the stated aim without introducing new material."
      ],
      "learning_outcomes": [],
      "questions": [],
      "practical_task": {},
      "writing_task_prompt": "",
      "min_words": 500,
      "max_words": 700,
      "computed_total_marks": 30,
      "computed_pass_marks": 18
    },
    {
      "chapter_no": 11,
      "title": "জমা দেওয়ার আগে",
      "title_en": "Before You Submit",
      "type": "standard",
      "printed_pages": "125-136",
      "pdf_pages": "132-143",
      "total_pages": 12,
      "default_reading_minutes": 60,
      "sessions_req": 1,
      "sections": [
        {
          "id": "s-11-1",
          "title": "Final editing"
        },
        {
          "id": "s-11-2",
          "title": "Proofreading"
        },
        {
          "id": "s-11-3",
          "title": "Formatting checks"
        },
        {
          "id": "s-11-4",
          "title": "Examiner preparation"
        }
      ],
      "genuineness_q_nos": [],
      "unlock_condition": "Chapter 10 completed",
      "summary_bilingual": "Systematic proofreading, consistency checks, and preparing the final manuscript for examination.",
      "reading_matrix": [],
      "slide_plan": [],
      "key_terms": [],
      "flash_notes": [
        "📖 সারসংক্ষেপ: Systematic proofreading, consistency checks, and preparing the final manuscript for examination."
      ],
      "learning_outcomes": [],
      "questions": [],
      "practical_task": {},
      "writing_task_prompt": "",
      "min_words": 500,
      "max_words": 700,
      "computed_total_marks": 52,
      "computed_pass_marks": 32
    },
    {
      "chapter_no": 12,
      "title": "থিসিসের পরে (+ উপসংহার-কথা)",
      "title_en": "Beyond the Thesis (+ Afterword)",
      "type": "standard",
      "printed_pages": "137-152",
      "pdf_pages": "144-159",
      "total_pages": 16,
      "default_reading_minutes": 60,
      "sessions_req": 1,
      "sections": [
        {
          "id": "s-12-1",
          "title": "Examination process"
        },
        {
          "id": "s-12-2",
          "title": "Publishing papers"
        },
        {
          "id": "s-12-3",
          "title": "Career planning"
        },
        {
          "id": "s-12-4",
          "title": "Afterword"
        }
      ],
      "genuineness_q_nos": [],
      "unlock_condition": "Chapter 11 completed",
      "summary_bilingual": "Publishing from the thesis, handling examiners' reports, and planning a research career.",
      "reading_matrix": [],
      "slide_plan": [],
      "key_terms": [],
      "flash_notes": [
        "📖 সারসংক্ষেপ: Publishing from the thesis, handling examiners' reports, and planning a research career."
      ],
      "learning_outcomes": [],
      "questions": [],
      "practical_task": {},
      "writing_task_prompt": "",
      "min_words": 500,
      "max_words": 700,
      "computed_total_marks": 52,
      "computed_pass_marks": 32
    }
  ]
}
$json$::jsonb;
    v_res JSONB;
    v_ch_count INTEGER;
BEGIN
    SELECT id INTO v_admin_uid
    FROM public.profiles
    WHERE LOWER(COALESCE(email, '')) = 'abamunim@gmail.com'
       OR role = 'admin'
       OR base_role = 'admin'
    ORDER BY (CASE WHEN LOWER(COALESCE(email, '')) = 'abamunim@gmail.com' THEN 0 ELSE 1 END), created_at ASC
    LIMIT 1;

    IF v_admin_uid IS NULL THEN
        SELECT id INTO v_admin_uid FROM public.profiles ORDER BY created_at ASC LIMIT 1;
    END IF;

    IF v_admin_uid IS NOT NULL THEN
        PERFORM set_config(
            'request.jwt.claims',
            json_build_object('sub', v_admin_uid::text, 'role', 'authenticated')::text,
            true
        );
        PERFORM set_config('request.jwt.claim.sub', v_admin_uid::text, true);
    END IF;

    SELECT id INTO v_existing_book
    FROM public.books
    WHERE LOWER(TRIM(title)) = LOWER('How to Write a Better Thesis')
    ORDER BY created_at ASC
    LIMIT 1;

    v_res := public.import_master_book_workbook_rpc(
        v_payload,
        v_existing_book,
        TRUE,
        TRUE
    );

    SELECT COUNT(*)::INTEGER INTO v_ch_count
    FROM public.chapters c
    JOIN public.books b ON b.id = c.book_id
    WHERE LOWER(TRIM(b.title)) = LOWER('How to Write a Better Thesis');

    IF v_ch_count < 12 THEN
        RAISE EXCEPTION 'Expected 12 chapters imported, found %', v_ch_count;
    END IF;

    RAISE NOTICE 'Successfully imported SPARC_Book_Upload_Template.xlsx: %', v_res;
END;
$outer$;
