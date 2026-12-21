"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Crosshair,
  Droplets,
  Loader2,
  MapPin,
  RefreshCw,
  Search,
  Sun,
  Thermometer,
  Umbrella,
  Wind,
  X,
  type LucideIcon,
} from "lucide-react";
import { doc, updateDoc } from "firebase/firestore";
import { useAuth } from "@/components/auth/auth-provider";
import { getFirestoreDb, isFirebaseConfigured } from "@/lib/firebase/client";
import {
  DEFAULT_CITIES,
  fetchWeatherForecast,
  searchCities,
  type CityOption,
  type WeatherForecast,
} from "@/lib/weather/open-meteo";
import { WindyMapCard } from "./windy-map-card";

export interface WeatherViewProps {
  onTempLabelChange?: (label: string | null) => void;
}

const WEEKDAY_NAMES_VI = [
  "Chủ nhật",
  "Thứ 2",
  "Thứ 3",
  "Thứ 4",
  "Thứ 5",
  "Thứ 6",
  "Thứ 7",
];

function getWeatherIcon(code: number): LucideIcon {
  if (code === 0) return Sun;
  if (code === 1 || code === 2) return CloudSun;
  if (code === 3) return Cloud;
  if (code === 45 || code === 48) return CloudFog;
  if (code >= 51 && code <= 57) return CloudDrizzle;
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return CloudRain;
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return CloudSnow;
  if (code >= 95) return CloudLightning;
  return Cloud;
}

function getTodayIsoLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatForecastDateVi(dateIso: string): {
  dayLabel: string;
  dateLabel: string;
} {
  const parts = dateIso.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return { dayLabel: dateIso, dateLabel: "" };
  }
  const [year, month, day] = parts;
  const localDate = new Date(year, month - 1, day);
  const dd = String(day).padStart(2, "0");
  const mm = String(month).padStart(2, "0");
  const dateLabel = `${dd}/${mm}`;

  if (dateIso === getTodayIsoLocal()) {
    return { dayLabel: "Hôm nay", dateLabel };
  }

  return {
    dayLabel: WEEKDAY_NAMES_VI[localDate.getDay()] ?? dateIso,
    dateLabel,
  };
}

function isSameCoords(aLat: number, aLon: number, bLat: number, bLon: number): boolean {
  return Math.abs(aLat - bLat) < 0.01 && Math.abs(aLon - bLon) < 0.01;
}

function formatCoordsVi(lat: number, lon: number): string {
  const latHem = lat >= 0 ? "N" : "S";
  const lonHem = lon >= 0 ? "E" : "W";
  return `${Math.abs(lat).toFixed(2)}°${latHem}, ${Math.abs(lon).toFixed(2)}°${lonHem}`;
}

function toVietnameseWeatherError(err: unknown, fallback: string): string {
  if (err instanceof TypeError) {
    return fallback;
  }
  if (err instanceof Error && err.message.trim()) {
    if (
      /^(?:failed to fetch|fetch failed|load failed|network ?error)/i.test(
        err.message.trim()
      )
    ) {
      return fallback;
    }
    return err.message;
  }
  return fallback;
}

function resolveInitialCity(
  weatherCity: string | null | undefined,
  weatherLat: number | null | undefined,
  weatherLon: number | null | undefined
): CityOption {
  if (
    typeof weatherCity === "string" &&
    weatherCity.trim() &&
    typeof weatherLat === "number" &&
    Number.isFinite(weatherLat) &&
    typeof weatherLon === "number" &&
    Number.isFinite(weatherLon)
  ) {
    return {
      name: weatherCity.trim().slice(0, 120),
      country: "",
      lat: weatherLat,
      lon: weatherLon,
    };
  }
  return DEFAULT_CITIES[0];
}

export function WeatherView({ onTempLabelChange }: WeatherViewProps) {
  const { user, profile, isDemoMode } = useAuth();

  const [selectedCity, setSelectedCity] = useState<CityOption>(() =>
    resolveInitialCity(
      profile?.weatherCity,
      profile?.weatherLat,
      profile?.weatherLon
    )
  );
  const hasManualOverrideRef = useRef(false);

  const [forecast, setForecast] = useState<WeatherForecast | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<CityOption[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);

  const [savingCity, setSavingCity] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);

  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const searchTimerRef = useRef<number | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const searchRequestIdRef = useRef(0);

  const cancelPendingSearch = useCallback(() => {
    searchRequestIdRef.current += 1;
    if (searchTimerRef.current !== null) {
      window.clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
    if (searchAbortRef.current) {
      searchAbortRef.current.abort();
      searchAbortRef.current = null;
    }
    setSearching(false);
  }, []);

  useEffect(() => {
    return () => {
      cancelPendingSearch();
    };
  }, [cancelPendingSearch]);

  // Sync saved city from user profile when loaded asynchronously, unless user already picked a city in this mount.
  useEffect(() => {
    if (hasManualOverrideRef.current) return;
    if (
      profile?.weatherCity &&
      profile.weatherLat !== null &&
      profile.weatherLon !== null
    ) {
      const next = resolveInitialCity(
        profile.weatherCity,
        profile.weatherLat,
        profile.weatherLon
      );
      setSelectedCity((prev) =>
        prev.name === next.name && isSameCoords(prev.lat, prev.lon, next.lat, next.lon)
          ? prev
          : next
      );
    }
  }, [profile?.weatherCity, profile?.weatherLat, profile?.weatherLon]);

  // Close search dropdown on outside click or Escape key.
  useEffect(() => {
    if (!searchOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        searchBoxRef.current &&
        !searchBoxRef.current.contains(e.target as Node)
      ) {
        setSearchOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSearchOpen(false);
      }
    };
    window.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [searchOpen]);

  // Fetch 5-day forecast with AbortController on city change or manual retry.
  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function loadForecast() {
      setLoading(true);
      setErrorMessage(null);
      try {
        const data = await fetchWeatherForecast(
          selectedCity.lat,
          selectedCity.lon,
          fetch,
          controller.signal
        );
        if (!active) return;
        setForecast(data);
        onTempLabelChange?.(`${data.current.tempC}°`);
      } catch (err) {
        if (!active) return;
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        const msg = toVietnameseWeatherError(
          err,
          "Không thể tải dữ liệu thời tiết. Vui lòng thử lại."
        );
        setErrorMessage(msg);
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void loadForecast();

    return () => {
      active = false;
      controller.abort();
    };
  }, [selectedCity.lat, selectedCity.lon, refreshTick, onTempLabelChange]);

  const executeCitySearch = useCallback(
    async (rawQuery: string) => {
      cancelPendingSearch();
      const trimmed = rawQuery.trim();
      if (!trimmed) {
        setSearchResults([]);
        setSearchError(null);
        setSearching(false);
        return;
      }

      const requestId = searchRequestIdRef.current;
      const controller = new AbortController();
      searchAbortRef.current = controller;
      setSearching(true);
      setSearchError(null);

      try {
        const items = await searchCities(trimmed, fetch, controller.signal);
        if (
          requestId !== searchRequestIdRef.current ||
          controller.signal.aborted
        ) {
          return;
        }
        setSearchResults(items);
        setSearchOpen(true);
      } catch (err) {
        if (
          requestId !== searchRequestIdRef.current ||
          controller.signal.aborted
        ) {
          return;
        }
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        setSearchError(
          toVietnameseWeatherError(
            err,
            "Không thể tìm kiếm thành phố lúc này."
          )
        );
        setSearchResults([]);
        setSearchOpen(true);
      } finally {
        if (requestId === searchRequestIdRef.current) {
          searchAbortRef.current = null;
          setSearching(false);
        }
      }
    },
    [cancelPendingSearch]
  );

  // Unified debounced city search with timer + AbortController cleanup.
  useEffect(() => {
    cancelPendingSearch();
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchResults([]);
      setSearchError(null);
      setSearching(false);
      return;
    }

    searchTimerRef.current = window.setTimeout(() => {
      searchTimerRef.current = null;
      void executeCitySearch(trimmed);
    }, 300);

    return () => {
      cancelPendingSearch();
    };
  }, [searchQuery, cancelPendingSearch, executeCitySearch]);

  const persistCityToProfile = useCallback(
    async (city: CityOption) => {
      const sanitizedCity = city.name.trim().slice(0, 120) || "Vị trí đã chọn";
      const safeLat = Math.max(-90, Math.min(90, Number(city.lat)));
      const safeLon = Math.max(-180, Math.min(180, Number(city.lon)));

      if (isDemoMode || !user || !isFirebaseConfigured()) {
        setSaveNotice(`Đang xem thời tiết tại ${sanitizedCity}.`);
        return;
      }

      setSavingCity(true);
      setSaveNotice(null);
      try {
        const db = getFirestoreDb();
        await updateDoc(doc(db, "users", user.uid), {
          weatherCity: sanitizedCity,
          weatherLat: safeLat,
          weatherLon: safeLon,
          updatedAt: Date.now(),
        });
        setSaveNotice(`Đã lưu địa điểm mặc định: ${sanitizedCity}`);
      } catch {
        setSaveNotice(
          `Đã chuyển sang ${sanitizedCity} (chưa thể lưu làm mặc định).`
        );
      } finally {
        setSavingCity(false);
      }
    },
    [isDemoMode, user]
  );

  const handleSelectCity = useCallback(
    (city: CityOption) => {
      cancelPendingSearch();
      setSearching(false);
      setSearchError(null);
      hasManualOverrideRef.current = true;
      setLocationError(null);
      setSelectedCity(city);
      setSearchOpen(false);
      setSearchQuery("");
      setSearchResults([]);
      void persistCityToProfile(city);
    },
    [cancelPendingSearch, persistCityToProfile]
  );

  const handleClearSearch = useCallback(() => {
    cancelPendingSearch();
    setSearching(false);
    setSearchQuery("");
    setSearchResults([]);
    setSearchError(null);
    setSearchOpen(false);
  }, [cancelPendingSearch]);

  const handleSearchSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      void executeCitySearch(searchQuery);
    },
    [executeCitySearch, searchQuery]
  );

  const handleUseMyLocation = useCallback(() => {
    setLocationError(null);
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setLocationError("Trình duyệt này không hỗ trợ định vị vị trí.");
      return;
    }

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        const lat = Number(position.coords.latitude.toFixed(4));
        const lon = Number(position.coords.longitude.toFixed(4));
        const geoCity: CityOption = {
          name: "Vị trí của tôi",
          country: "",
          lat,
          lon,
        };
        hasManualOverrideRef.current = true;
        setSelectedCity(geoCity);
        setSearchOpen(false);
        void persistCityToProfile(geoCity);
      },
      (geoErr) => {
        setLocating(false);
        if (geoErr.code === geoErr.PERMISSION_DENIED) {
          setLocationError(
            "Bạn đã từ chối quyền truy cập vị trí. Hãy chọn thành phố thủ công."
          );
          return;
        }
        if (geoErr.code === geoErr.TIMEOUT) {
          setLocationError(
            "Hết thời gian xác định vị trí. Vui lòng thử lại hoặc tìm thành phố."
          );
          return;
        }
        setLocationError("Không thể xác định vị trí hiện tại của bạn.");
      },
      {
        enableHighAccuracy: false,
        timeout: 10000,
        maximumAge: 300000,
      }
    );
  }, [persistCityToProfile]);

  const currentWeatherCode = forecast?.current.weatherCode ?? 0;
  const CurrentWeatherIcon = useMemo(
    () => getWeatherIcon(currentWeatherCode),
    [currentWeatherCode]
  );

  const todayRainChance = forecast?.daily[0]?.rainChance ?? 0;

  return (
    <section className="space-y-4">
      {/* Header & City Controls */}
      <div className="bento-tile bento-sky p-3.5 sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <MapPin
                className="h-4 w-4 shrink-0 text-[var(--w-sky-muted)]"
                strokeWidth={1.7}
              />
              <h1 className="font-editorial truncate text-xl font-semibold tracking-tight text-[var(--w-sky-ink)]">
                {selectedCity.name}
              </h1>
              {savingCity && (
                <Loader2
                  className="h-3.5 w-3.5 animate-spin text-[var(--w-sky-muted)]"
                  strokeWidth={1.7}
                />
              )}
            </div>
            <p className="mt-1 text-xs text-[var(--w-sky-muted)]">
              <span className="tabular-nums">
                {formatCoordsVi(selectedCity.lat, selectedCity.lon)}
              </span>
              {saveNotice ? ` · ${saveNotice}` : ""}
            </p>
          </div>

          <div className="flex flex-nowrap items-center gap-2 overflow-x-auto pb-1 no-scrollbar sm:flex-wrap sm:overflow-visible sm:pb-0">
            {DEFAULT_CITIES.map((preset) => {
              const isSelected =
                isSameCoords(
                  selectedCity.lat,
                  selectedCity.lon,
                  preset.lat,
                  preset.lon
                ) || selectedCity.name === preset.name;
              return (
                <button
                  key={preset.name}
                  type="button"
                  onClick={() => handleSelectCity(preset)}
                  className={
                    isSelected
                      ? "ui-btn-primary h-9 shrink-0 px-3 text-xs sm:h-8"
                      : "ui-btn-outline h-9 shrink-0 border-[var(--w-sky-line)] px-3 text-xs sm:h-8"
                  }
                >
                  {preset.name}
                </button>
              );
            })}

            <button
              type="button"
              onClick={handleUseMyLocation}
              disabled={locating}
              className="ui-btn-outline h-9 shrink-0 border-[var(--w-sky-line)] px-3 text-xs sm:h-8"
            >
              {locating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.7} />
              ) : (
                <Crosshair className="h-3.5 w-3.5" strokeWidth={1.7} />
              )}
              <span>Vị trí của tôi</span>
            </button>

            <button
              type="button"
              onClick={() => setRefreshTick((t) => t + 1)}
              disabled={loading}
              aria-label="Làm mới dữ liệu thời tiết"
              title="Làm mới"
              className="ui-btn-outline h-9 w-9 shrink-0 border-[var(--w-sky-line)] p-0 sm:h-8 sm:w-8"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                strokeWidth={1.7}
              />
            </button>
          </div>
        </div>

        {/* City Search Bar */}
        <div ref={searchBoxRef} className="relative mt-4">
          <form onSubmit={handleSearchSubmit} className="flex gap-2">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-subtle)]"
                strokeWidth={1.7}
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onFocus={() => {
                  if (searchResults.length > 0 || searchError) {
                    setSearchOpen(true);
                  }
                }}
                placeholder="Tìm thành phố (ví dụ: Đà Nẵng, Cần Thơ, Tokyo)..."
                aria-label="Tìm thành phố"
                className="ui-input h-9 border-[var(--w-sky-line)] pl-9 pr-8 text-sm"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={handleClearSearch}
                  aria-label="Xóa từ khóa tìm kiếm"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-[var(--text-subtle)] hover:text-[var(--text)]"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.7} />
                </button>
              )}
            </div>
            <button
              type="submit"
              disabled={!searchQuery.trim() || searching}
              className="ui-btn-outline h-9 shrink-0 border-[var(--w-sky-line)] px-3 text-xs"
            >
              {searching ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.7} />
              ) : (
                <span>Tìm</span>
              )}
            </button>
          </form>

          {searchOpen && (
            <div
              role="listbox"
              aria-label="Kết quả tìm kiếm thành phố"
              className="ui-card absolute left-0 right-0 z-30 mt-1.5 max-h-64 overflow-y-auto p-1.5 shadow-sm"
            >
              {searching && (
                <div className="flex items-center gap-2 px-3 py-2 text-xs text-[var(--text-muted)]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.7} />
                  <span>Đang tìm thành phố...</span>
                </div>
              )}

              {!searching && searchError && (
                <div className="px-3 py-2 text-xs text-[var(--status-err)]">
                  {searchError}
                </div>
              )}

              {!searching && !searchError && searchResults.length === 0 && (
                <div className="px-3 py-2 text-xs text-[var(--text-muted)]">
                  Không tìm thấy thành phố phù hợp.
                </div>
              )}

              {!searching &&
                !searchError &&
                searchResults.map((item) => (
                  <button
                    key={`${item.name}-${item.lat}-${item.lon}`}
                    type="button"
                    role="option"
                    aria-selected={false}
                    onClick={() => handleSelectCity(item)}
                    className="ui-row-hover flex w-full items-center justify-between px-3 py-2 text-left text-sm"
                  >
                    <span className="min-w-0 truncate">
                      <span className="font-medium text-[var(--text)]">
                        {item.name}
                      </span>
                      <span className="ml-1.5 text-xs text-[var(--text-muted)]">
                        {[item.admin1, item.country].filter(Boolean).join(", ")}
                      </span>
                    </span>
                    <span className="tabular-nums ml-2 shrink-0 text-[11px] text-[var(--text-subtle)]">
                      {formatCoordsVi(item.lat, item.lon)}
                    </span>
                  </button>
                ))}
            </div>
          )}
        </div>

        {locationError && (
          <div className="mt-3 rounded-lg border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3 py-2 text-xs text-[var(--status-warn)]">
            {locationError}
          </div>
        )}
      </div>

      {/* Forecast Error State */}
      {errorMessage && (
        <div className="ui-card flex flex-wrap items-center justify-between gap-3 border-[var(--status-err-border)] bg-[var(--status-err-bg)] px-4 py-3 text-sm text-[var(--status-err)]">
          <span>{errorMessage}</span>
          <button
            type="button"
            onClick={() => setRefreshTick((t) => t + 1)}
            className="ui-btn-outline h-8 px-3 text-xs"
          >
            <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.7} />
            <span>Thử lại</span>
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && !forecast && !errorMessage && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <div key={index} className="ui-card p-3.5 sm:p-4">
                <div className="h-3.5 w-20 animate-pulse rounded bg-[var(--surface-muted)]" />
                <div className="mt-3 h-8 w-16 animate-pulse rounded bg-[var(--surface-muted)]" />
                <div className="mt-2 h-3 w-24 animate-pulse rounded bg-[var(--surface-muted)]" />
              </div>
            ))}
          </div>
          <div className="ui-card p-4">
            <div className="h-4 w-32 animate-pulse rounded bg-[var(--surface-muted)]" />
            <div className="mt-4 space-y-2.5">
              {Array.from({ length: 5 }).map((_, index) => (
                <div
                  key={index}
                  className="h-10 w-full animate-pulse rounded-lg bg-[var(--surface-muted)]"
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Current Weather Hero + 5-Day Forecast */}
      {forecast && (
        <>
          <div className="bento-tile bento-sky space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0 space-y-1">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] bento-muted">
                  <CurrentWeatherIcon
                    className="h-3.5 w-3.5 shrink-0"
                    strokeWidth={1.7}
                  />
                  <span>Hiện tại</span>
                </div>
                <p className="font-editorial truncate text-xl font-semibold tracking-tight text-[var(--w-sky-ink)] sm:text-2xl">
                  {selectedCity.name}
                </p>
                <p className="text-xs bento-muted">
                  {forecast.current.descriptionVi}
                </p>
              </div>

              <div className="flex items-center gap-4">
                <svg
                  viewBox="0 0 64 36"
                  className="h-10 w-16 shrink-0"
                  aria-hidden="true"
                >
                  <path
                    d="M 8 30 A 24 24 0 0 1 56 30"
                    fill="none"
                    stroke="var(--w-sky-line)"
                    strokeWidth="3.5"
                    strokeLinecap="round"
                  />
                  <path
                    d="M 8 30 A 24 24 0 0 1 44 10"
                    fill="none"
                    stroke="var(--dot-weather)"
                    strokeWidth="3.5"
                    strokeLinecap="round"
                  />
                  <circle cx="44" cy="10" r="3.5" fill="var(--dot-weather)" />
                </svg>

                <div className="tabular-nums text-4xl font-bold tracking-tight text-[var(--w-sky-ink)] sm:text-5xl">
                  {forecast.current.tempC}°C
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 border-t border-[var(--w-sky-line)] pt-4 sm:grid-cols-3">
              <div className="rounded-2xl border border-[var(--w-sky-line)] bg-[var(--surface)]/80 p-3.5 text-[var(--text)]">
                <div className="flex items-center justify-between gap-1.5 text-xs font-medium text-[var(--text-muted)]">
                  <span>Cảm giác thực</span>
                  <Thermometer
                    className="h-4 w-4 shrink-0"
                    strokeWidth={1.7}
                  />
                </div>
                <div className="tabular-nums mt-1.5 text-2xl font-semibold tracking-tight text-[var(--text)]">
                  {forecast.current.feelsLikeC}°C
                </div>
                <div className="mt-0.5 text-xs text-[var(--text-muted)]">
                  {forecast.current.feelsLikeC >= forecast.current.tempC + 2
                    ? "Cảm nhận oi hơn thực tế"
                    : "Dễ chịu theo nhiệt kế"}
                </div>
              </div>

              <div className="rounded-2xl border border-[var(--w-sky-line)] bg-[var(--surface)]/80 p-3.5 text-[var(--text)]">
                <div className="flex items-center justify-between gap-1.5 text-xs font-medium text-[var(--text-muted)]">
                  <span>Khả năng mưa / Độ ẩm</span>
                  <Umbrella
                    className="h-4 w-4 shrink-0"
                    strokeWidth={1.7}
                  />
                </div>
                <div className="tabular-nums mt-1.5 text-2xl font-semibold tracking-tight text-[var(--text)]">
                  {todayRainChance}%
                </div>
                <div className="tabular-nums mt-0.5 flex items-center gap-1 text-xs text-[var(--text-muted)]">
                  <Droplets className="h-3.5 w-3.5 shrink-0" strokeWidth={1.65} />
                  <span>Độ ẩm {forecast.current.humidity}%</span>
                </div>
              </div>

              <div className="rounded-2xl border border-[var(--w-sky-line)] bg-[var(--surface)]/80 p-3.5 text-[var(--text)]">
                <div className="flex items-center justify-between gap-1.5 text-xs font-medium text-[var(--text-muted)]">
                  <span>Gió</span>
                  <Wind className="h-4 w-4 shrink-0" strokeWidth={1.7} />
                </div>
                <div className="tabular-nums mt-1.5 text-2xl font-semibold tracking-tight text-[var(--text)]">
                  {forecast.current.windKmh}{" "}
                  <span className="text-sm font-medium text-[var(--text-muted)]">
                    km/h
                  </span>
                </div>
                <div className="mt-0.5 text-xs text-[var(--text-muted)]">
                  {forecast.current.windKmh >= 20
                    ? "Gió khá mạnh"
                    : "Gió nhẹ ổn định"}
                </div>
              </div>
            </div>
          </div>

          <div className="bento-tile bento-cream overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-1 border-b border-[var(--w-cream-line)] px-4 py-3.5 sm:px-5">
              <h2 className="font-editorial text-base font-semibold text-[var(--w-cream-ink)]">
                Dự báo 5 ngày tới
              </h2>
              <span className="text-xs bento-muted">
                Thấp nhất / Cao nhất · Khả năng mưa
              </span>
            </div>

            <div
              aria-hidden="true"
              className="hidden border-b border-[var(--w-cream-line)] px-5 py-2.5 text-xs font-medium text-[var(--w-cream-muted)] sm:grid sm:grid-cols-[1.2fr_1.5fr_0.7fr_0.9fr] sm:items-center sm:gap-3"
              style={{
                backgroundColor:
                  "color-mix(in srgb, var(--w-cream-line) 28%, transparent)",
              }}
            >
              <span>Ngày</span>
              <span>Tình trạng</span>
              <span className="text-right">Mưa</span>
              <span className="text-right">Nhiệt độ</span>
            </div>

            <ul
              data-testid="weather-mobile-forecast"
              aria-label="Dự báo thời tiết 5 ngày tới"
              className="divide-y divide-[var(--w-cream-line)] text-sm"
            >
              {forecast.daily.map((day) => {
                const DayIcon = getWeatherIcon(day.weatherCode);
                const { dayLabel, dateLabel } = formatForecastDateVi(
                  day.dateIso
                );
                const isTodayRow = dayLabel === "Hôm nay";
                return (
                  <li
                    key={day.dateIso}
                    className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-4 py-3 transition-colors hover:bg-[var(--w-cream-line)]/30 sm:grid-cols-[1.2fr_1.5fr_0.7fr_0.9fr] sm:gap-3 sm:px-5 ${
                      isTodayRow ? "bg-[var(--w-sky-bg)]/45" : ""
                    }`}
                  >
                    <div className="min-w-0">
                      <span className="font-medium text-[var(--w-cream-ink)]">
                        {dayLabel}
                      </span>
                      {dateLabel && (
                        <span className="tabular-nums ml-2 text-xs text-[var(--w-cream-muted)]">
                          {dateLabel}
                        </span>
                      )}
                    </div>

                    <div className="col-start-1 row-start-2 min-w-0 sm:col-start-2 sm:row-start-1">
                      <span className="inline-flex max-w-full items-center gap-2 text-xs text-[var(--w-cream-muted)] sm:text-sm">
                        <DayIcon
                          className="h-4 w-4 shrink-0 text-[var(--w-cream-ink)]"
                          strokeWidth={1.7}
                        />
                        <span className="truncate">{day.descriptionVi}</span>
                      </span>
                    </div>

                    <div className="tabular-nums col-start-2 row-start-2 flex items-center justify-end gap-1 text-right text-xs text-[var(--w-cream-muted)] sm:col-start-3 sm:row-start-1">
                      <Umbrella
                        className="h-3 w-3 shrink-0 sm:hidden"
                        strokeWidth={1.7}
                        aria-hidden="true"
                      />
                      <span>{day.rainChance}%</span>
                    </div>

                    <div className="tabular-nums col-start-2 row-start-1 whitespace-nowrap text-right sm:col-start-4 sm:row-start-1">
                      <span className="text-[var(--w-cream-muted)]">
                        {day.tempMinC}°
                      </span>
                      <span className="mx-1.5 text-[var(--w-cream-muted)]">/</span>
                      <span className="font-semibold text-[var(--w-cream-ink)]">
                        {day.tempMaxC}°
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </>
      )}
      {/* Interactive Windy Weather Map (Wind, Rain, Radar, Temp, Clouds, Waves) */}
      <WindyMapCard
        cityName={selectedCity.name}
        lat={selectedCity.lat}
        lon={selectedCity.lon}
      />
    </section>
  );
}
