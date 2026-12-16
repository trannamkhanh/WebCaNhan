"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

export type ThemeMode = "light" | "dark";
export type ThemePresetId = "bento" | "nordic" | "paper" | "matrix" | "rain";
export type ThemeMotionLevel = "off" | "subtle" | "full";

export interface ThemePresetMeta {
  id: ThemePresetId;
  label: string;
  shortLabel: string;
  description: string;
  swatches: readonly [string, string, string];
}

export const THEME_PRESETS: readonly ThemePresetMeta[] = [
  {
    id: "bento",
    label: "Bento Chuẩn",
    shortLabel: "Bento",
    description: "Bảng màu ấm mặc định · hạt nét đẩy chuột",
    swatches: ["#f5df9e", "#a81e46", "#a792f6"],
  },
  {
    id: "nordic",
    label: "Sương Đêm",
    shortLabel: "Sương đêm",
    description: "Xanh đá – chàm dịu mắt · chòm sao nối nét",
    swatches: ["#1e3a68", "#7dd3fc", "#94a3f8"],
  },
  {
    id: "paper",
    label: "Nhật Ký Giấy",
    shortLabel: "Giấy ấm",
    description: "Giấy kem – đất nung – lá rừng · lá trôi nhẹ",
    swatches: ["#e3b978", "#9c442d", "#8ed1a4"],
  },
  {
    id: "matrix",
    label: "Ma Trận Kỹ Sư",
    shortLabel: "Ma trận",
    description: "Đơn sắc góc gọn · lưới chấm gợn sáng",
    swatches: ["#27272a", "#f97316", "#22c55e"],
  },
  {
    id: "rain",
    label: "Mưa Rào Nhẹ",
    shortLabel: "Mưa lo-fi",
    description: "Rêu trầm – mận – cát ấm · mưa lo-fi tập trung",
    swatches: ["#5e386b", "#67d4e0", "#e8d28e"],
  },
] as const;

const VALID_PRESETS = new Set<string>(THEME_PRESETS.map((p) => p.id));
const VALID_MOTIONS = new Set<string>(["off", "subtle", "full"]);

interface ThemeContextValue {
  theme: ThemeMode;
  toggleTheme: () => void;
  preset: ThemePresetId;
  setPreset: (next: ThemePresetId) => void;
  cyclePreset: () => void;
  motion: ThemeMotionLevel;
  setMotion: (next: ThemeMotionLevel) => void;
}

const STORAGE_KEY = "nook-theme";
const PRESET_STORAGE_KEY = "nook-theme-preset";
const MOTION_STORAGE_KEY = "nook-theme-motion";

const ThemeContext = createContext<ThemeContextValue>({
  theme: "light",
  toggleTheme: () => {},
  preset: "bento",
  setPreset: () => {},
  cyclePreset: () => {},
  motion: "full",
  setMotion: () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<ThemeMode>("light");
  const [preset, setPresetState] = useState<ThemePresetId>("bento");
  const [motion, setMotionState] = useState<ThemeMotionLevel>("full");
  const [hydrated, setHydrated] = useState(false);

  const shouldPersistThemeRef = useRef(false);
  const shouldPersistPresetRef = useRef(false);
  const shouldPersistMotionRef = useRef(false);

  useEffect(() => {
    let initialTheme: ThemeMode = "light";
    let initialPreset: ThemePresetId = "bento";
    let initialMotion: ThemeMotionLevel = "full";

    try {
      const storedTheme = window.localStorage.getItem(STORAGE_KEY);
      if (storedTheme === "light" || storedTheme === "dark") {
        initialTheme = storedTheme;
      } else if (window.matchMedia("(prefers-color-scheme: dark)").matches) {
        initialTheme = "dark";
      }

      const storedPreset = window.localStorage.getItem(PRESET_STORAGE_KEY);
      if (storedPreset && VALID_PRESETS.has(storedPreset)) {
        initialPreset = storedPreset as ThemePresetId;
      }

      const storedMotion = window.localStorage.getItem(MOTION_STORAGE_KEY);
      if (storedMotion && VALID_MOTIONS.has(storedMotion)) {
        initialMotion = storedMotion as ThemeMotionLevel;
      }
    } catch {
      initialTheme = "light";
      initialPreset = "bento";
      initialMotion = "full";
    }

    setTheme(initialTheme);
    setPresetState(initialPreset);
    setMotionState(initialMotion);
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    document.documentElement.setAttribute("data-theme", theme);
    if (shouldPersistThemeRef.current) {
      shouldPersistThemeRef.current = false;
      try {
        window.localStorage.setItem(STORAGE_KEY, theme);
      } catch {
        // Ignore storage write errors in restricted browsing contexts.
      }
    }
  }, [theme, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    document.documentElement.setAttribute("data-preset", preset);
    if (shouldPersistPresetRef.current) {
      shouldPersistPresetRef.current = false;
      try {
        window.localStorage.setItem(PRESET_STORAGE_KEY, preset);
      } catch {
        // Ignore storage write errors.
      }
    }
  }, [preset, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    if (shouldPersistMotionRef.current) {
      shouldPersistMotionRef.current = false;
      try {
        window.localStorage.setItem(MOTION_STORAGE_KEY, motion);
      } catch {
        // Ignore storage write errors.
      }
    }
  }, [motion, hydrated]);

  const toggleTheme = useCallback(() => {
    shouldPersistThemeRef.current = true;
    setTheme((prev) => (prev === "light" ? "dark" : "light"));
  }, []);

  const setPreset = useCallback((next: ThemePresetId) => {
    if (!VALID_PRESETS.has(next)) return;
    shouldPersistPresetRef.current = false;
    try {
      window.localStorage.setItem(PRESET_STORAGE_KEY, next);
    } catch {
      // Ignore storage write errors.
    }
    setPresetState(next);
  }, []);

  const cyclePreset = useCallback(() => {
    shouldPersistPresetRef.current = true;
    setPresetState((prev) => {
      const idx = THEME_PRESETS.findIndex((item) => item.id === prev);
      const nextIdx = (idx + 1) % THEME_PRESETS.length;
      return THEME_PRESETS[nextIdx].id;
    });
  }, []);

  const setMotion = useCallback((next: ThemeMotionLevel) => {
    if (!VALID_MOTIONS.has(next)) return;
    shouldPersistMotionRef.current = false;
    try {
      window.localStorage.setItem(MOTION_STORAGE_KEY, next);
    } catch {
      // Ignore storage write errors.
    }
    setMotionState(next);
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      toggleTheme,
      preset,
      setPreset,
      cyclePreset,
      motion,
      setMotion,
    }),
    [theme, toggleTheme, preset, setPreset, cyclePreset, motion, setMotion]
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
