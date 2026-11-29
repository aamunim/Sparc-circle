-- ============================================================================
-- Migration 018: Public Guest Preview RLS for Web App Landing
--   • Allows unauthenticated visitors (anon) on the Web App to browse published
--     books in the catalog and preview Chapter 1 when is_first_chapter_free = TRUE.
--   • Chapters 2..N, questions, circles, and user data remain strictly authenticated.
-- ============================================================================

DROP POLICY IF EXISTS books_select_anon_published ON public.books;
CREATE POLICY books_select_anon_published ON public.books
    FOR SELECT TO anon
    USING (is_published = TRUE);

DROP POLICY IF EXISTS chapters_select_anon_free_preview ON public.chapters;
CREATE POLICY chapters_select_anon_free_preview ON public.chapters
    FOR SELECT TO anon
    USING (
        chapter_no = 1
        AND EXISTS (
            SELECT 1 FROM public.books b
            WHERE b.id = chapters.book_id
              AND b.is_published = TRUE
              AND b.is_first_chapter_free = TRUE
        )
    );
