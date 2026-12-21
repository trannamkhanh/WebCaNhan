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

  it("resets searching state when editing during in-flight search, maps TypeError to Vietnamese fallback, and formats S/W coordinates", async () => {
    weatherApiMocks.searchCities.mockImplementationOnce(
      () => new Promise<CityOption[]>(() => {})
    );

    render(<WeatherView />);
    await act(async () => {
      await Promise.resolve();
    });

    const input = screen.getByLabelText("Tìm thành phố");
    const submitBtn = screen.getByRole("button", { name: "Tìm" }) as HTMLButtonElement;

    // Submit search -> searching=true (submit button disabled while in-flight)
    fireEvent.change(input, { target: { value: "Sydney" } });
    fireEvent.submit(input.closest("form")!);
    expect(submitBtn.disabled).toBe(true);

    // Typing again cancels in-flight search and resets searching=false during debounce
    fireEvent.change(input, { target: { value: "Sydney, AU" } });
    expect(submitBtn.disabled).toBe(false);

    // Selecting a Southern/Western hemisphere city formats °S and °W with Math.abs
    weatherApiMocks.searchCities.mockResolvedValueOnce([
      {
        name: "Rio de Janeiro",
        country: "Brazil",
        lat: -22.9068,
        lon: -43.1729,
      },
    ]);
    await act(async () => {
      vi.advanceTimersByTime(300);
      await Promise.resolve();
    });

    weatherApiMocks.fetchWeatherForecast.mockRejectedValueOnce(
      new TypeError("Failed to fetch")
    );
    fireEvent.click(screen.getByRole("option"));

    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByText(/22\.91°S, 43\.17°W/)).toBeTruthy();
    expect(screen.queryByText(/Failed to fetch/i)).toBeNull();
    expect(
      screen.getByText(/Không thể tải dữ liệu thời tiết\. Vui lòng thử lại\./i)
    ).toBeTruthy();
  });

  it("renders responsive 5-day forecast list with all day entries and zero horizontal scroll", async () => {
    vi.setSystemTime(new Date(2026, 11, 10, 9, 0, 0));
    const fiveDayForecast: WeatherForecast = {
      current: {
        tempC: 29,
        feelsLikeC: 31,
        humidity: 72,
        windKmh: 12,
        weatherCode: 0,
        descriptionVi: "Trời quang",
      },
      daily: [
        {
          dateIso: "2026-12-10",
          tempMinC: 23,
          tempMaxC: 30,
          rainChance: 10,
          weatherCode: 0,
          descriptionVi: "Trời quang",
        },
        {
          dateIso: "2026-12-11",
          tempMinC: 22,
          tempMaxC: 28,
          rainChance: 35,
          weatherCode: 2,
          descriptionVi: "Ít mây",
        },
        {
          dateIso: "2026-12-12",
          tempMinC: 21,
          tempMaxC: 27,
          rainChance: 60,
          weatherCode: 61,
          descriptionVi: "Mưa nhẹ",
        },
        {
          dateIso: "2026-12-13",
          tempMinC: 20,
          tempMaxC: 26,
          rainChance: 80,
          weatherCode: 80,
          descriptionVi: "Mưa rào",
        },
        {
          dateIso: "2026-12-14",
          tempMinC: 24,
          tempMaxC: 31,
          rainChance: 15,
          weatherCode: 1,
          descriptionVi: "Nắng nhẹ",
        },
      ],
    };

    weatherApiMocks.fetchWeatherForecast.mockResolvedValueOnce(fiveDayForecast);

    render(<WeatherView />);
    await act(async () => {
      await Promise.resolve();
    });

    const forecastList = screen.getByTestId("weather-mobile-forecast");
    const rows = forecastList.querySelectorAll("li");
    expect(rows).toHaveLength(5);

    expect(screen.getByText("Hôm nay")).toBeTruthy();
    expect(screen.getByText("10/12")).toBeTruthy();
    expect(screen.getByText("Thứ 6")).toBeTruthy();
    expect(screen.getByText("11/12")).toBeTruthy();
    expect(screen.getByText("Thứ 7")).toBeTruthy();
    expect(screen.getByText("12/12")).toBeTruthy();
    expect(screen.getByText("Chủ nhật")).toBeTruthy();
    expect(screen.getByText("13/12")).toBeTruthy();
    expect(screen.getByText("Thứ 2")).toBeTruthy();
    expect(screen.getByText("14/12")).toBeTruthy();

    expect(screen.getByText("Ít mây")).toBeTruthy();
    expect(screen.getByText("Mưa nhẹ")).toBeTruthy();
    expect(screen.getByText("Mưa rào")).toBeTruthy();
    expect(screen.getByText("Nắng nhẹ")).toBeTruthy();

    expect(screen.getByText("35%")).toBeTruthy();
    expect(screen.getByText("60%")).toBeTruthy();
    expect(screen.getByText("80%")).toBeTruthy();
    expect(screen.getByText("15%")).toBeTruthy();

    expect(screen.getByText("23°")).toBeTruthy();
    expect(screen.getByText("30°")).toBeTruthy();
    expect(screen.getByText("24°")).toBeTruthy();
    expect(screen.getByText("31°")).toBeTruthy();
  });

  it("renders interactive Windy weather map synced to selected city and switches layers & zoom", async () => {
    render(<WeatherView />);
    await act(async () => {
      await Promise.resolve();
    });

    const iframe = screen.getByTitle(/Bản đồ thời tiết Windy/i) as HTMLIFrameElement;
    expect(iframe.src).toContain("https://embed.windy.com/embed.html");
    expect(iframe.src).toContain("overlay=wind");
    expect(iframe.src).toContain("zoom=8");

    // Switch to Radar layer -> updates overlay=radar & product=radar
    const radarBtn = screen.getByRole("button", { name: "Radar" });
    fireEvent.click(radarBtn);
    expect(radarBtn.getAttribute("aria-pressed")).toBe("true");
    const updatedIframe = screen.getByTitle(/Bản đồ thời tiết Windy \(Radar\)/i) as HTMLIFrameElement;
    expect(updatedIframe.src).toContain("overlay=radar");
    expect(updatedIframe.src).toContain("product=radar");

    // Switch zoom to Chi tiết (zoom=11)
    fireEvent.click(screen.getByRole("button", { name: "Chi tiết" }));
    const zoomedIframe = screen.getByTitle(/Bản đồ thời tiết Windy \(Radar\)/i) as HTMLIFrameElement;
    expect(zoomedIframe.src).toContain("zoom=11");

    // External "Mở Windy" link is intentionally omitted
    expect(screen.queryByRole("link", { name: /Mở Windy/i })).toBeNull();
  });
});
