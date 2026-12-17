-- ============================================================================
-- SPARC Study Circle Migration 029 (v5.3.0):
--   One-Stop Master Excel (.xlsx) Book Launchpad Upgrade
--   1. Upgrades `import_master_book_workbook_rpc` to support:
--      • Book Cover Thumbnail (`cover_url`), 2nd+ Book Unlock Fee (`batch_fee_bdt`),
--        and In-App Promotional Slider/Popup fields (`promo_badge_bn/en`, `promo_headline_bn/en`)
--      • Quiz Release Mode (`quiz_mode`) & Gamified Practice Arcade (`arcade_enabled`)
--      • Optional Sheet 7 Direct Chapter Reading Text (`full_text_content`, `content_mode`, `audio_summary_url`)
--      • Pure Bilingual Separation (`prompt_en` bold English first, `prompt_bn` pure Bangla second —
--        zero duplicate English or page brackets polluted into `prompt_bn`)
--      • Guaranteed `book_page_ref` on every imported question (auto-deriving from chapter
--        `printed_pages` + `pdf_pages` via `sparc_default_chapter_page_ref` when blank)
--      • Safe Chapter Append / Multi-Batch Upsert (existing chapters not in payload remain untouched)
--      • Automatic `Batch #1` Study Circle + Jitsi Live Session initialization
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
    v_cover_url TEXT := COALESCE(TRIM(v_book->>'cover_url'), '');
    v_pace TEXT := COALESCE(TRIM(v_book->>'suggested_pace'), '');
    v_ownership TEXT := COALESCE(NULLIF(TRIM(v_book->>'ownership_type'), ''), 'sparc_inhouse');
    v_reg_fee NUMERIC := GREATEST(COALESCE((v_book->>'registration_fee_bdt')::NUMERIC, 0), 0);
    v_batch_fee NUMERIC := GREATEST(COALESCE((v_book->>'batch_fee_bdt')::NUMERIC, 250), 0);
    v_free_batch BOOLEAN := COALESCE((v_book->>'is_free_batch_eligible')::BOOLEAN, TRUE);
    v_comm_pct NUMERIC := GREATEST(COALESCE((v_book->>'commission_rate_percent')::NUMERIC, 0), 0);
    v_free_ch1 BOOLEAN := COALESCE((v_book->>'is_first_chapter_free')::BOOLEAN, TRUE);
    v_min_mem INTEGER := GREATEST(COALESCE((v_book->>'min_members_to_start')::INTEGER, 10), 2);
    v_max_mem INTEGER := GREATEST(COALESCE((v_book->>'max_members_limit')::INTEGER, 25), v_min_mem);
    v_is_closed BOOLEAN := LOWER(COALESCE(v_book->>'circle_access', 'open')) = 'closed';

    v_promo_badge_bn TEXT := COALESCE(TRIM(v_book->>'promo_badge_bn'), '');
    v_promo_badge_en TEXT := COALESCE(TRIM(v_book->>'promo_badge_en'), '');
    v_promo_head_bn TEXT := COALESCE(TRIM(v_book->>'promo_headline_bn'), '');
    v_promo_head_en TEXT := COALESCE(TRIM(v_book->>'promo_headline_en'), '');

    v_rules_cfg JSONB := COALESCE(v_book->'rules_config', '{}'::jsonb);
    v_pass_pct NUMERIC := GREATEST(COALESCE((v_rules_cfg->>'pass_mark_percent')::NUMERIC, 60), 1);
    v_red_pct NUMERIC := GREATEST(COALESCE((v_rules_cfg->>'red_flag_percent')::NUMERIC, 50), 0);
    v_raw_quiz_mode TEXT := LOWER(TRIM(COALESCE(v_book->>'quiz_mode', v_rules_cfg->>'quiz_mode', 'instant_per_question')));
    v_quiz_mode TEXT := CASE
        WHEN v_raw_quiz_mode IN ('instant_per_question', 'instant_on_submit', 'delayed_publish')
            THEN v_raw_quiz_mode
        ELSE 'instant_per_question'
    END;
    v_arcade_on BOOLEAN := COALESCE((v_book->>'arcade_enabled')::BOOLEAN, (v_rules_cfg->>'arcade_enabled')::BOOLEAN, TRUE);
    v_decl_total_ch INTEGER := GREATEST(COALESCE((v_book->>'total_chapters')::INTEGER, jsonb_array_length(v_chapters), 1), 1);

    v_ch JSONB;
    v_ch_id UUID;
    v_ch_no INTEGER;
    v_ch_type_str TEXT;
    v_ch_type chapter_type;
    v_ch_text TEXT;
    v_ch_audio TEXT;
    v_ch_mode TEXT;
    v_ch_default_ref TEXT;
    v_ch_questions JSONB;
    v_q JSONB;
    v_q_id UUID;
    v_q_no INTEGER;
    v_sec_code CHAR(1);
    v_cat_str TEXT;
    v_cat question_category;
    v_is_auto BOOLEAN;
    v_max_marks INTEGER;
    v_q_en TEXT;
    v_q_bn TEXT;
    v_q_page_ref TEXT;
    v_sum_marks INTEGER;
    v_total_marks INTEGER;
    v_pass_marks INTEGER;
    v_red_marks INTEGER;
    v_sessions INTEGER;
    v_chapters_count INTEGER := 0;
    v_total_book_chapters INTEGER := 0;
    v_questions_count INTEGER := 0;
    v_circle_id UUID := NULL;
    v_batch_name TEXT := NULL;
    v_meeting_url TEXT := NULL;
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

    -- Auto-match existing book by ID if provided, else insert brand-new book
    IF v_book_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.books WHERE id = v_book_id) THEN
        UPDATE public.books
        SET
            title = v_title,
            subtitle = CASE WHEN v_subtitle <> '' THEN v_subtitle ELSE subtitle END,
            author = v_author,
            category = v_category,
            pdf_url = CASE WHEN v_pdf_url <> '' THEN v_pdf_url ELSE pdf_url END,
            cover_url = CASE WHEN v_cover_url <> '' THEN v_cover_url ELSE cover_url END,
            total_chapters = GREATEST(v_decl_total_ch, total_chapters),
            is_first_chapter_free = v_free_ch1,
            is_free_batch_eligible = v_free_batch,
            batch_fee_bdt = CASE WHEN v_book ? 'batch_fee_bdt' THEN v_batch_fee ELSE batch_fee_bdt END,
            promo_badge_bn = CASE WHEN v_promo_badge_bn <> '' THEN v_promo_badge_bn ELSE promo_badge_bn END,
            promo_badge_en = CASE WHEN v_promo_badge_en <> '' THEN v_promo_badge_en ELSE promo_badge_en END,
            promo_headline_bn = CASE WHEN v_promo_head_bn <> '' THEN v_promo_head_bn ELSE promo_headline_bn END,
            promo_headline_en = CASE WHEN v_promo_head_en <> '' THEN v_promo_head_en ELSE promo_headline_en END,
            min_members_default = v_min_mem,
            publisher_info = CASE WHEN v_publisher <> '' THEN v_publisher ELSE publisher_info END,
            isbn_doi = CASE WHEN v_isbn <> '' THEN v_isbn ELSE isbn_doi END,
            suggested_pace = CASE WHEN v_pace <> '' THEN v_pace ELSE suggested_pace END,
            ownership_type = v_ownership,
            registration_fee_bdt = v_reg_fee,
            commission_rate_percent = v_comm_pct,
            rules_config = v_rules_cfg,
            source_attribution = COALESCE(NULLIF(CONCAT_WS(' • ', NULLIF(v_publisher, ''), NULLIF(v_isbn, '')), ''), source_attribution)
        WHERE id = v_book_id;
    ELSE
        INSERT INTO public.books (
            title, subtitle, author, category, pdf_url, cover_url,
            physical_price_bdt, total_chapters, is_first_chapter_free,
            is_free_batch_eligible, batch_fee_bdt,
            promo_badge_bn, promo_badge_en, promo_headline_bn, promo_headline_en,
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
            NULLIF(v_cover_url, ''),
            0.00,
            v_decl_total_ch,
            v_free_ch1,
            v_free_batch,
            v_batch_fee,
            COALESCE(NULLIF(v_promo_badge_bn, ''), '🔥 নতুন ব্যাচে ভর্তি চলছে'),
            COALESCE(NULLIF(v_promo_badge_en, ''), '🔥 New Batch Enrolling'),
            COALESCE(
                NULLIF(v_promo_head_bn, ''),
                '“' || v_title || '” বইয়ের অধ্যায়ভিত্তিক অনুশীলনী, কুইজ ও লাইভ স্টাডি ব্যাচে যুক্ত হোন।'
            ),
            COALESCE(
                NULLIF(v_promo_head_en, ''),
                'Join the guided chapter-by-chapter study batch & practice arena for "' || v_title || '".'
            ),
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

    -- B. Upsert Chapters (Sheets 2, 3, 4, 5, 6, and optional Sheet 7)
    --    Chapters NOT included in `v_chapters` remain untouched (supports multi-batch append!).
    FOR v_ch IN SELECT * FROM jsonb_array_elements(v_chapters)
    LOOP
        v_ch_no := GREATEST(COALESCE((v_ch->>'chapter_no')::INTEGER, 1), 1);
        v_ch_type_str := LOWER(COALESCE(v_ch->>'type', 'standard'));
        v_ch_type := CASE
            WHEN v_ch_type_str = 'long' THEN 'long'::chapter_type
            WHEN v_ch_type_str = 'short' THEN 'short'::chapter_type
            ELSE 'standard'::chapter_type
        END;

        v_ch_text := COALESCE(TRIM(v_ch->>'full_text_content'), '');
        v_ch_audio := COALESCE(TRIM(v_ch->>'audio_summary_url'), '');
        v_ch_mode := LOWER(TRIM(COALESCE(v_ch->>'content_mode', '')));
        IF v_ch_mode NOT IN ('pdf', 'text', 'hybrid') THEN
            IF v_ch_text <> '' AND v_pdf_url <> '' THEN
                v_ch_mode := 'hybrid';
            ELSIF v_ch_text <> '' THEN
                v_ch_mode := 'text';
            ELSE
                v_ch_mode := 'pdf';
            END IF;
        END IF;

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
            content_mode, full_text_content, audio_summary_url,
            quiz_mode, answer_key_published, arcade_enabled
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
            v_ch_mode,
            v_ch_text,
            NULLIF(v_ch_audio, ''),
            v_quiz_mode,
            (v_quiz_mode <> 'delayed_publish'),
            v_arcade_on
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
            red_flag_marks = CASE WHEN v_sum_marks > 0 THEN EXCLUDED.red_flag_marks ELSE public.chapters.red_flag_marks END,
            content_mode = CASE WHEN v_ch_text <> '' THEN EXCLUDED.content_mode ELSE public.chapters.content_mode END,
            full_text_content = CASE WHEN v_ch_text <> '' THEN EXCLUDED.full_text_content ELSE public.chapters.full_text_content END,
            audio_summary_url = COALESCE(EXCLUDED.audio_summary_url, public.chapters.audio_summary_url),
            quiz_mode = EXCLUDED.quiz_mode,
            arcade_enabled = EXCLUDED.arcade_enabled
        RETURNING id INTO v_ch_id;

        v_chapters_count := v_chapters_count + 1;
        v_ch_default_ref := public.sparc_default_chapter_page_ref(v_ch_id);

        -- C. Import Questions & Answer Keys for this Chapter (Sheet 5)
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

                -- Pure bilingual separation (English first in UI, pure Bengali second — zero duplication)
                v_q_en := COALESCE(TRIM(v_q->>'prompt_en'), '');
                v_q_bn := COALESCE(NULLIF(TRIM(v_q->>'prompt_bn'), ''), NULLIF(v_q_en, ''), 'প্রশ্ন ' || v_q_no);
                v_q_page_ref := COALESCE(NULLIF(TRIM(v_q->>'book_page_ref'), ''), v_ch_default_ref);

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
                    v_q_bn,
                    v_q_en,
                    COALESCE(v_q->'options', '[]'::jsonb),
                    COALESCE(NULLIF(TRIM(v_q->>'domain'), ''), 'Theoretical'),
                    COALESCE(NULLIF(TRIM(v_q->>'difficulty'), ''), 'Moderate'),
                    v_q_page_ref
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

    -- Keep books.total_chapters synced across full & multi-batch appended imports
    SELECT COUNT(*)::INTEGER INTO v_total_book_chapters
    FROM public.chapters
    WHERE book_id = v_book_id;

    UPDATE public.books
    SET total_chapters = GREATEST(v_decl_total_ch, v_total_book_chapters, 1)
    WHERE id = v_book_id;

    -- D. Optionally create initial Study Circle Batch #1 + Chapter 1 Live Session Room
    IF p_create_default_circle AND v_uid IS NOT NULL THEN
        SELECT id, name, default_meeting_url
        INTO v_circle_id, v_batch_name, v_meeting_url
        FROM public.study_circles
        WHERE book_id = v_book_id
        ORDER BY created_at ASC
        LIMIT 1;

        IF v_circle_id IS NULL THEN
            v_invite_code := CASE
                WHEN v_is_closed THEN 'SPARC' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 4))
                ELSE NULL
            END;
            v_batch_name := v_title || ' — ব্যাচ ১ (Batch #1)';
            v_meeting_url := 'https://meet.jit.si/SPARC_Batch_' || UPPER(SUBSTRING(REPLACE(v_book_id::TEXT, '-', '') FROM 1 FOR 10));

            INSERT INTO public.study_circles (
                name, book_id, created_by, min_members_required, max_members,
                status, supervisor_id, supervisor_assignment_type, circle_lead_id,
                is_private, invite_code, session_schedule_label, default_meeting_url, circle_rules
            )
            VALUES (
                v_batch_name,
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
                v_meeting_url,
                'নিয়মিত অধ্যায় পড়া, নির্ধারিত অনুশীলনী সম্পন্ন করা এবং একাডেমিক আলোচনায় সক্রিয় অংশ নেওয়া।'
            )
            RETURNING id INTO v_circle_id;

            INSERT INTO public.study_circle_members (circle_id, user_id, invite_status)
            VALUES (v_circle_id, v_uid, 'joined')
            ON CONFLICT DO NOTHING;

            -- Seed initial Chapter 1 Live Session slot so room & PDF upload hub are immediately ready
            IF NOT EXISTS (
                SELECT 1 FROM public.online_sessions
                WHERE circle_id = v_circle_id AND chapter_no = 1 AND status <> 'cancelled'
            ) THEN
                INSERT INTO public.online_sessions (
                    circle_id, chapter_no, part_no, is_research_clinic,
                    title, scheduled_at, duration_minutes,
                    presenter_user_id, video_provider, external_meeting_url, status
                )
                VALUES (
                    v_circle_id,
                    1,
                    1,
                    FALSE,
                    v_batch_name || ' — অধ্যায় ১ লাইভ সেশন',
                    NOW() + INTERVAL '7 days',
                    45,
                    v_uid,
                    'jitsi_in_app',
                    v_meeting_url,
                    'scheduled'
                );
            END IF;
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'book_id', v_book_id,
        'book_title', v_title,
        'chapters_upserted', v_chapters_count,
        'total_book_chapters', GREATEST(v_decl_total_ch, v_total_book_chapters, 1),
        'questions_imported', v_questions_count,
        'circle_id', v_circle_id,
        'batch_name', v_batch_name,
        'meeting_url', v_meeting_url
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.import_master_book_workbook_rpc(JSONB, UUID, BOOLEAN, BOOLEAN) TO authenticated;
