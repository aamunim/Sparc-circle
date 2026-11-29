-- ============================================================================
-- Migration 017: Complete Multi-Chapter Admin Library Management
-- ----------------------------------------------------------------------------
-- 1. Adds `chapter_pdf_url` to `public.chapters` so chapters 1, 2, 3...N can
--    each carry their own dedicated PDF file (or fall back to `books.pdf_url`).
-- 2. Adds `upsert_full_chapter_admin_rpc` for creating/editing ANY chapter
--    (1..N) with Text, Chapter PDF, Hybrid, MP3 Audio, Word Timestamps,
--    Standard/Long type, Flash Notes, and Writing Task Prompt.
-- 3. Adds `update_book_metadata_admin_rpc`, `delete_chapter_admin_rpc`, and
--    `delete_book_admin_rpc` so Admins have full CRUD in the Web Admin Panel.
-- ============================================================================

ALTER TABLE public.chapters
    ADD COLUMN IF NOT EXISTS chapter_pdf_url TEXT NOT NULL DEFAULT '';

-- Helper check: Admin, SPARC Rep, or Mentor for chapter authoring
CREATE OR REPLACE FUNCTION public.can_author_library_content()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = auth.uid()
          AND (
              p.role IN ('admin', 'sparc_rep', 'supervisor')
              OR p.base_role IN ('admin', 'sparc_rep', 'supervisor')
          )
    );
$$;

-- 1. Create or Update ANY Chapter (Chapter 1, 2, 3 ... N)
CREATE OR REPLACE FUNCTION public.upsert_full_chapter_admin_rpc(
    p_book_id UUID,
    p_chapter_no INTEGER,
    p_title TEXT DEFAULT NULL,
    p_type TEXT DEFAULT 'standard',
    p_content_mode TEXT DEFAULT 'text',
    p_full_text_content TEXT DEFAULT '',
    p_chapter_pdf_url TEXT DEFAULT NULL,
    p_total_pages INTEGER DEFAULT NULL,
    p_audio_url TEXT DEFAULT NULL,
    p_audio_duration_seconds INTEGER DEFAULT NULL,
    p_word_timestamps JSONB DEFAULT '[]'::jsonb,
    p_flash_notes JSONB DEFAULT NULL,
    p_writing_prompt TEXT DEFAULT NULL,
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
    v_safe_ch INTEGER := GREATEST(COALESCE(p_chapter_no, 1), 1);
    v_is_long BOOLEAN := LOWER(COALESCE(p_type, 'standard')) = 'long';
    v_ch_type chapter_type := CASE WHEN v_is_long THEN 'long'::chapter_type ELSE 'standard'::chapter_type END;
    v_total_marks INTEGER := CASE WHEN v_is_long THEN 61 ELSE 52 END;
    v_pass_marks INTEGER := CASE WHEN v_is_long THEN 37 ELSE 32 END;
    v_red_marks INTEGER := CASE WHEN v_is_long THEN 31 ELSE 26 END;
    v_sessions INTEGER := CASE WHEN v_is_long THEN 2 ELSE 1 END;
    v_mode TEXT := CASE
        WHEN LOWER(COALESCE(p_content_mode, 'text')) IN ('pdf', 'text', 'hybrid')
            THEN LOWER(p_content_mode)
        ELSE 'text'
    END;
    v_clean_text TEXT := COALESCE(p_full_text_content, '');
    v_word_count INTEGER;
    v_pages INTEGER;
    v_minutes INTEGER;
    v_ch_id UUID;
    v_new_total INTEGER;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;
    IF NOT public.can_author_library_content() THEN
        RAISE EXCEPTION 'শুধুমাত্র অ্যাডমিন, SPARC প্রতিনিধি বা মেন্টর অধ্যায় যুক্ত বা সম্পাদনা করতে পারেন।';
    END IF;

    v_word_count := CASE
        WHEN TRIM(v_clean_text) = '' THEN 0
        ELSE COALESCE(array_length(regexp_split_to_array(TRIM(v_clean_text), '\s+'), 1), 0)
    END;

    v_pages := GREATEST(
        COALESCE(
            NULLIF(p_total_pages, 0),
            CASE WHEN v_word_count > 0 THEN CEIL(v_word_count / 250.0)::INTEGER ELSE 12 END
        ),
        1
    );
    v_minutes := GREATEST(
        CASE WHEN v_word_count > 0 THEN CEIL(v_word_count / 130.0)::INTEGER ELSE v_pages * 4 END,
        5
    );

    INSERT INTO public.chapters (
        book_id,
        chapter_no,
        title,
        type,
        total_pages,
        default_reading_minutes,
        audio_summary_url,
        audio_duration_seconds,
        total_marks,
        pass_marks,
        red_flag_marks,
        session_parts,
        flash_notes,
        learning_outcomes,
        writing_task_prompt,
        writing_min_words,
        writing_max_words,
        content_mode,
        full_text_content,
        chapter_pdf_url,
        word_timestamps
    )
    VALUES (
        p_book_id,
        v_safe_ch,
        COALESCE(NULLIF(TRIM(p_title), ''), 'অধ্যায় ' || v_safe_ch),
        v_ch_type,
        v_pages,
        v_minutes,
        NULLIF(TRIM(COALESCE(p_audio_url, '')), ''),
        GREATEST(COALESCE(p_audio_duration_seconds, 360), 5),
        v_total_marks,
        v_pass_marks,
        v_red_marks,
        v_sessions,
        COALESCE(p_flash_notes, '["অধ্যায়ের মূল যুক্তি চিহ্নিত করুন", "নিজের গবেষণায় প্রয়োগের পয়েন্ট নোট করুন"]'::jsonb),
        '["মূল ধারণা বিশ্লেষণ করতে পারা", "একাডেমিক লেখায় প্রয়োগ করতে পারা"]'::jsonb,
        COALESCE(NULLIF(TRIM(p_writing_prompt), ''), 'এই অধ্যায়ের আলোকে ৫০০–৭০০ শব্দে আপনার বিশ্লেষণমূলক গবেষণা অনুচ্ছেদ লিখুন।'),
        GREATEST(COALESCE(p_min_words, 500), 50),
        GREATEST(COALESCE(p_max_words, 700), 100),
        v_mode,
        v_clean_text,
        COALESCE(TRIM(p_chapter_pdf_url), ''),
        COALESCE(p_word_timestamps, '[]'::jsonb)
    )
    ON CONFLICT (book_id, chapter_no) DO UPDATE SET
        title = COALESCE(NULLIF(TRIM(p_title), ''), public.chapters.title),
        type = v_ch_type,
        total_marks = v_total_marks,
        pass_marks = v_pass_marks,
        red_flag_marks = v_red_marks,
        session_parts = v_sessions,
        total_pages = v_pages,
        default_reading_minutes = v_minutes,
        content_mode = v_mode,
        full_text_content = v_clean_text,
        chapter_pdf_url = CASE
            WHEN p_chapter_pdf_url IS NOT NULL THEN TRIM(p_chapter_pdf_url)
            ELSE public.chapters.chapter_pdf_url
        END,
        audio_summary_url = CASE
            WHEN p_audio_url IS NOT NULL THEN NULLIF(TRIM(p_audio_url), '')
            ELSE public.chapters.audio_summary_url
        END,
        audio_duration_seconds = COALESCE(NULLIF(p_audio_duration_seconds, 0), public.chapters.audio_duration_seconds),
        word_timestamps = COALESCE(p_word_timestamps, public.chapters.word_timestamps),
        flash_notes = COALESCE(p_flash_notes, public.chapters.flash_notes),
        writing_task_prompt = COALESCE(NULLIF(TRIM(p_writing_prompt), ''), public.chapters.writing_task_prompt),
        writing_min_words = GREATEST(COALESCE(p_min_words, public.chapters.writing_min_words), 50),
        writing_max_words = GREATEST(COALESCE(p_max_words, public.chapters.writing_max_words), 100)
    RETURNING id INTO v_ch_id;

    SELECT GREATEST(COUNT(*)::INTEGER, COALESCE(MAX(chapter_no), 1))
    INTO v_new_total
    FROM public.chapters
    WHERE book_id = p_book_id;

    UPDATE public.books
    SET total_chapters = GREATEST(v_new_total, 1)
    WHERE id = p_book_id;

    RETURN jsonb_build_object(
        'chapter_id', v_ch_id,
        'chapter_no', v_safe_ch,
        'total_chapters', v_new_total,
        'word_count', v_word_count
    );
END;
$$;

-- 2. Edit Book Metadata (Title, Author, Category, Price, Free Ch 1, Min Members, PDF URL)
CREATE OR REPLACE FUNCTION public.update_book_metadata_admin_rpc(
    p_book_id UUID,
    p_title TEXT,
    p_author TEXT,
    p_category TEXT,
    p_price_bdt NUMERIC,
    p_is_first_chapter_free BOOLEAN,
    p_min_members INTEGER,
    p_pdf_url TEXT DEFAULT NULL,
    p_source_attribution TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NOT public.is_real_admin() THEN
        RAISE EXCEPTION 'শুধুমাত্র অ্যাডমিন বইয়ের মূল তথ্য পরিবর্তন করতে পারেন।';
    END IF;

    UPDATE public.books
    SET
        title = COALESCE(NULLIF(TRIM(p_title), ''), title),
        author = COALESCE(NULLIF(TRIM(p_author), ''), author),
        category = COALESCE(NULLIF(TRIM(p_category), ''), category),
        physical_price_bdt = GREATEST(COALESCE(p_price_bdt, 0), 0),
        is_first_chapter_free = COALESCE(p_is_first_chapter_free, is_first_chapter_free),
        min_members_default = GREATEST(COALESCE(p_min_members, 10), 2),
        pdf_url = CASE WHEN p_pdf_url IS NOT NULL AND TRIM(p_pdf_url) <> '' THEN TRIM(p_pdf_url) ELSE pdf_url END,
        source_attribution = COALESCE(p_source_attribution, source_attribution)
    WHERE id = p_book_id;

    RETURN jsonb_build_object('updated', TRUE, 'book_id', p_book_id);
END;
$$;

-- 3. Delete a Chapter (prevents deleting the sole remaining chapter of a book)
CREATE OR REPLACE FUNCTION public.delete_chapter_admin_rpc(
    p_book_id UUID,
    p_chapter_no INTEGER
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_cnt INTEGER;
    v_new_total INTEGER;
BEGIN
    IF NOT public.is_real_admin() THEN
        RAISE EXCEPTION 'শুধুমাত্র অ্যাডমিন অধ্যায় মুছে ফেলতে পারেন।';
    END IF;

    SELECT COUNT(*)::INTEGER INTO v_cnt FROM public.chapters WHERE book_id = p_book_id;
    IF v_cnt <= 1 THEN
        RAISE EXCEPTION 'বইতে অন্তত ১টি অধ্যায় থাকতে হবে। পুরো বই মুছতে "বই মুছুন" বাটন ব্যবহার করুন।';
    END IF;

    DELETE FROM public.chapters
    WHERE book_id = p_book_id AND chapter_no = p_chapter_no;

    SELECT GREATEST(COUNT(*)::INTEGER, COALESCE(MAX(chapter_no), 1))
    INTO v_new_total
    FROM public.chapters
    WHERE book_id = p_book_id;

    UPDATE public.books
    SET total_chapters = GREATEST(v_new_total, 1)
    WHERE id = p_book_id;

    RETURN jsonb_build_object('deleted', TRUE, 'total_chapters', v_new_total);
END;
$$;

-- 4. Delete an Entire Book (cascades to chapters & questions)
CREATE OR REPLACE FUNCTION public.delete_book_admin_rpc(p_book_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NOT public.is_real_admin() THEN
        RAISE EXCEPTION 'শুধুমাত্র অ্যাডমিন বই মুছে ফেলতে পারেন।';
    END IF;

    DELETE FROM public.books WHERE id = p_book_id;
    RETURN jsonb_build_object('deleted', TRUE, 'book_id', p_book_id);
END;
$$;

GRANT EXECUTE ON FUNCTION public.upsert_full_chapter_admin_rpc(
    UUID, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, INTEGER, JSONB, JSONB, TEXT, INTEGER, INTEGER
) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_book_metadata_admin_rpc(
    UUID, TEXT, TEXT, TEXT, NUMERIC, BOOLEAN, INTEGER, TEXT, TEXT
) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_chapter_admin_rpc(UUID, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_book_admin_rpc(UUID) TO authenticated;
