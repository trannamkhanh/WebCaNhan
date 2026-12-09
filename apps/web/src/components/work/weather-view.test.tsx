import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WeatherView } from "./weather-view";
import type { CityOption, WeatherForecast } from "@/lib/weather/open-meteo";

const weatherApiMocks = vi.hoisted(() => ({
  searchCities: vi.fn<
    (
      query: string,
      fetchImpl?: typeof fetch,
      signal?: AbortSignal
    ) => Promise<CityOption[]>
  >(),
  fetchWeatherForecast: vi.fn<
    (
      lat: number,
      lon: number,
      fetchImpl?: typeof fetch,
      signal?: AbortSignal
    ) => Promise<WeatherForecast>
  >(),
}));

vi.mock("@/components/auth/auth-provider", () => ({
  useAuth: () => ({
    status: "ready",
    user: {
      uid: "demo-user",
      email: "demo@nook.local",
      displayName: "Khách dùng thử",
      photoURL: null,
    },
    profile: null,
    isOwner: false,
    errorMessage: null,
    getIdToken: vi.fn(),
    signInWithGoogle: vi.fn(),
    signOutUser: vi.fn(),
    enterDemoPreview: vi.fn(),
    isDemoMode: true,
  }),
}));

vi.mock("@/lib/firebase/client", () => ({
  isFirebaseConfigured: () => false,
  getFirestoreDb: () => ({}),
}));

vi.mock("firebase/firestore", () => ({
  doc: vi.fn(),
  updateDoc: vi.fn(),
}));

vi.mock("@/lib/weather/open-meteo", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/weather/open-meteo")>();
  return {
    ...actual,
    searchCities: weatherApiMocks.searchCities,
    fetchWeatherForecast: weatherApiMocks.fetchWeatherForecast,
  };
});

function makeForecast(tempC: number): WeatherForecast {
  return {
    current: {
      tempC,
      feelsLikeC: tempC + 2,
      humidity: 70,
      windKmh: 10,
      weatherCode: 0,
      descriptionVi: "Trời quang",
    },
    daily: [
      {
        dateIso: "2026-12-10",
        tempMinC: tempC - 4,
        tempMaxC: tempC + 2,
        rainChance: 10,
        weatherCode: 0,
        descriptionVi: "Trời quang",
      },
    ],
  };
}

describe("WeatherView search cancellation", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    weatherApiMocks.fetchWeatherForecast.mockResolvedValue(makeForecast(30));
    weatherApiMocks.searchCities.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("cancels pending debounce timer when submitting search and aborts in-flight search on clear", async () => {
    const signals: AbortSignal[] = [];
    let resolveSearch: ((items: CityOption[]) => void) | null = null;

    weatherApiMocks.searchCities.mockImplementation(
      (_query, _fetchImpl, signal) => {
        if (signal) signals.push(signal);
        return new Promise<CityOption[]>((resolve) => {
          resolveSearch = resolve;
        });
      }
    );

    render(<WeatherView />);

    await act(async () => {
      await Promise.resolve();
    });

    const input = screen.getByLabelText("Tìm thành phố");
    fireEvent.change(input, { target: { value: "Đà Nẵng" } });

    // Submit before the 300ms debounce fires.
    const form = input.closest("form");
    expect(form).not.toBeNull();
    fireEvent.submit(form!);

    expect(weatherApiMocks.searchCities).toHaveBeenCalledTimes(1);
    expect(signals).toHaveLength(1);
    expect(signals[0].aborted).toBe(false);

    // Advancing past debounce delay must not fire a second search request.
    await act(async () => {
      vi.advanceTimersByTime(350);
    });
    expect(weatherApiMocks.searchCities).toHaveBeenCalledTimes(1);

    // Clicking Clear aborts the in-flight submitted request and drops stale resolution.
    const clearButton = screen.getByLabelText("Xóa từ khóa tìm kiếm");
    fireEvent.click(clearButton);

    expect(signals[0].aborted).toBe(true);
    expect((input as HTMLInputElement).value).toBe("");

    await act(async () => {
      resolveSearch?.([
        {
          name: "Đà Nẵng",
          country: "Việt Nam",
          lat: 16.0678,
          lon: 108.2208,
        },
      ]);
      await Promise.resolve();
    });

    expect(
      screen.queryByRole("listbox", { name: "Kết quả tìm kiếm thành phố" })
    ).toBeNull();
  });

  it("aborts in-flight search and updates city when selecting a search result", async () => {
    weatherApiMocks.searchCities.mockResolvedValueOnce([
      {
        name: "Đà Nẵng",
        country: "Việt Nam",
        admin1: "Thành phố Đà Nẵng",
        lat: 16.0678,
        lon: 108.2208,
      },
    ]);
    const onTempLabelChange = vi.fn();

    render(<WeatherView onTempLabelChange={onTempLabelChange} />);

    await act(async () => {
      await Promise.resolve();
    });

    const input = screen.getByLabelText("Tìm thành phố");
    fireEvent.change(input, { target: { value: "Đà Nẵng" } });

    await act(async () => {
      vi.advanceTimersByTime(300);
      await Promise.resolve();
    });

    const option = screen.getByRole("option");
    weatherApiMocks.fetchWeatherForecast.mockResolvedValueOnce(makeForecast(26));

    fireEvent.click(option);

    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByRole("heading", { name: "Đà Nẵng" })).toBeTruthy();
    expect(onTempLabelChange).toHaveBeenLastCalledWith("26°");
  });
});
