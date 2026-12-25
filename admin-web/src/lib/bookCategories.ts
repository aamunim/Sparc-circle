export const STANDARD_BOOK_CATEGORIES: string[] = [
  "Research Methods",
  "Academic & Thesis Writing",
  "Proposal & Grant Writing",
  "Qualitative & Action Research",
  "Quantitative & Data Analysis",
  "Research & Pedagogy",
  "Islamic & Arabic Studies",
  "Language & Literature",
  "Mathematics & STEM",
  "Technical & Vocational",
  "Humanities & Social Sciences",
];

export function buildBookCategoryOptions(
  existingCategories: (string | null | undefined)[] = [],
  currentValue?: string | null
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];

  const pushClean = (val: string | null | undefined) => {
    const trimmed = (val ?? "").trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(trimmed);
    }
  };

  for (const cat of STANDARD_BOOK_CATEGORIES) {
    pushClean(cat);
  }
  for (const cat of existingCategories) {
    pushClean(cat);
  }
  pushClean(currentValue);

  return out;
}
