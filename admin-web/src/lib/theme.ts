"use client";

import { useCallback, useEffect, useState } from "react";

/** v5.0 theme preference shared by the student web app and the admin portal. */
export type ThemePref = "light" | "dark" | "system";

const KEY = "sparc-theme";

function systemIsDark(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function applyTheme(pref: ThemePref) {
  if (typeof document === "undefined") return;
  const dark = pref === "dark" || (pref === "system" && systemIsDark());
  document.documentElement.classList.toggle("dark", dark);
}

export function useThemePref() {
  const [pref, setPrefState] = useState<ThemePref>("system");
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    const saved = (localStorage.getItem(KEY) as ThemePref | null) ?? "system";
    setPrefState(saved);
    applyTheme(saved);
    setIsDark(document.documentElement.classList.contains("dark"));
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      const cur = (localStorage.getItem(KEY) as ThemePref | null) ?? "system";
      if (cur === "system") {
        applyTheme("system");
        setIsDark(document.documentElement.classList.contains("dark"));
      }
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const setPref = useCallback((p: ThemePref) => {
    localStorage.setItem(KEY, p);
    setPrefState(p);
    applyTheme(p);
    setIsDark(document.documentElement.classList.contains("dark"));
  }, []);

  const toggle = useCallback(() => setPref(isDark ? "light" : "dark"), [isDark, setPref]);

  return { pref, setPref, isDark, toggle };
}

/** v5.0: English is the default UI language for new users. */
export const DEFAULT_LANG = "en" as const;
const LANG_KEY = "sparc-lang";

export function loadLang(): "bn" | "en" {
  if (typeof window === "undefined") return DEFAULT_LANG;
  const v = localStorage.getItem(LANG_KEY);
  return v === "bn" || v === "en" ? v : DEFAULT_LANG;
}

export function saveLang(l: "bn" | "en") {
  if (typeof window !== "undefined") localStorage.setItem(LANG_KEY, l);
}
