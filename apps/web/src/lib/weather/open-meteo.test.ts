import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_CITIES,
  fetchWeatherForecast,
  mapWmoCodeVi,
  normalizeOpenMeteoResponse,
  searchCities,
} from "./open-meteo";

describe("open-meteo weather module", () => {
  describe("DEFAULT_CITIES", () => {
    it("includes TP. Hồ Chí Minh and Hà Nội presets with valid coordinates", () => {
      expect(DEFAULT_CITIES).toHaveLength(2);
      expect(DEFAULT_CITIES[0]).toMatchObject({
        name: "TP. Hồ Chí Minh",
        lat: 10.8231,
        lon: 106.6297,
      });
      expect(DEFAULT_CITIES[1]).toMatchObject({
        name: "Hà Nội",
        lat: 21.0285,
        lon: 105.8542,
      });
    });
  });

  describe("mapWmoCodeVi", () => {
    it("maps known WMO weather codes to concise Vietnamese descriptions", () => {
      expect(mapWmoCodeVi(0)).toBe("Trời quang");
      expect(mapWmoCodeVi(2)).toBe("Có mây rải rác");
      expect(mapWmoCodeVi(61)).toBe("Mưa nhẹ");
      expect(mapWmoCodeVi(95)).toBe("Dông");
    });

    it("falls back to Không xác định for unknown codes", () => {
      expect(mapWmoCodeVi(999)).toBe("Không xác định");
      expect(mapWmoCodeVi(Number.NaN)).toBe("Không xác định");
    });
  });

  describe("normalizeOpenMeteoResponse", () => {
    it("rounds current metrics and parses 5 daily forecast entries", () => {
      const parsed = normalizeOpenMeteoResponse({
        current: {
          temperature_2m: 29.4,
          apparent_temperature: 32.6,
          relative_humidity_2m: 72.4,
          wind_speed_10m: 11.6,
          weather_code: 2,
        },
        daily: {
          time: [
            "2026-12-10",
            "2026-12-11",
            "2026-12-12",
            "2026-12-13",
            "2026-12-14",
            "2026-12-15",
          ],
          temperature_2m_min: [25.2, 24.8, 24.1, 23.9, 25.0, 26.0],
          temperature_2m_max: [31.6, 32.1, 30.5, 29.7, 31.2, 33.0],
          precipitation_probability_max: [35, null, undefined, 80, 15, 0],
          weather_code: [2, 0, 61, 95, 3, 0],
        },
      });

      expect(parsed.current).toEqual({
        tempC: 29,
        feelsLikeC: 33,
        humidity: 72,
        windKmh: 12,
        weatherCode: 2,
        descriptionVi: "Có mây rải rác",
      });

      expect(parsed.daily).toHaveLength(5);
      expect(parsed.daily[0]).toEqual({
        dateIso: "2026-12-10",
        tempMinC: 25,
        tempMaxC: 32,
        rainChance: 35,
        weatherCode: 2,
        descriptionVi: "Có mây rải rác",
      });
      expect(parsed.daily[1].rainChance).toBe(0);
      expect(parsed.daily[2]).toEqual({
        dateIso: "2026-12-12",
        tempMinC: 24,
        tempMaxC: 31,
        rainChance: 0,
        weatherCode: 61,
        descriptionVi: "Mưa nhẹ",
      });
      expect(parsed.daily[3].descriptionVi).toBe("Dông");
    });

    it("handles completely missing precipitation_probability_max array safely", () => {
      const parsed = normalizeOpenMeteoResponse({
        current: {
          temperature_2m: 22.1,
          apparent_temperature: 22.4,
          relative_humidity_2m: 65,
          wind_speed_10m: 8.2,
          weather_code: 0,
        },
        daily: {
          time: ["2026-12-10"],
          temperature_2m_min: [18.4],
          temperature_2m_max: [25.6],
          weather_code: [0],
        },
      });

      expect(parsed.daily).toHaveLength(1);
      expect(parsed.daily[0].rainChance).toBe(0);
    });

    it("throws a descriptive error on malformed payloads", () => {
      expect(() => normalizeOpenMeteoResponse(null)).toThrow(
        /Dữ liệu thời tiết không hợp lệ/
      );
      expect(() =>
        normalizeOpenMeteoResponse({ current: {}, daily: {} })
      ).toThrow(/Dữ liệu thời tiết không hợp lệ/);
      expect(() =>
        normalizeOpenMeteoResponse({
          current: {
            temperature_2m: 25,
            apparent_temperature: 26,
            relative_humidity_2m: 60,
            wind_speed_10m: 10,
            weather_code: 0,
          },
          daily: {
            time: [],
            temperature_2m_min: [],
            temperature_2m_max: [],
            weather_code: [],
          },
        })
      ).toThrow(/Dữ liệu dự báo theo ngày không đầy đủ/);
    });
  });

  describe("searchCities", () => {
    it("skips blank queries without invoking fetch", async () => {
      const mockFetch = vi.fn<typeof fetch>();
      const results = await searchCities("   ", mockFetch);
      expect(results).toEqual([]);
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it("normalizes geocoding results into CityOption entries", async () => {
      const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            results: [
              {
                name: "Đà Nẵng",
                country: "Việt Nam",
                admin1: "Thành phố Đà Nẵng",
                latitude: 16.0678,
                longitude: 108.2208,
              },
              {
                name: "Tokyo",
                country: "Japan",
                latitude: 35.6895,
                longitude: 139.6917,
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

      const results = await searchCities("Đà Nẵng", mockFetch);
      expect(mockFetch).toHaveBeenCalledTimes(1);
      const calledUrl = String(mockFetch.mock.calls[0][0]);
      expect(calledUrl).toContain("geocoding-api.open-meteo.com/v1/search");
      expect(calledUrl).toContain("count=6");
      expect(calledUrl).toContain("language=vi");

      expect(results).toEqual([
        {
          name: "Đà Nẵng",
          country: "Việt Nam",
          admin1: "Thành phố Đà Nẵng",
          lat: 16.0678,
          lon: 108.2208,
        },
        {
          name: "Tokyo",
          country: "Japan",
          admin1: undefined,
          lat: 35.6895,
          lon: 139.6917,
        },
      ]);
    });
  });

  describe("fetchWeatherForecast", () => {
    it("fetches and normalizes forecast data for given coordinates", async () => {
      const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            current: {
              temperature_2m: 30.2,
              apparent_temperature: 34.4,
              relative_humidity_2m: 78,
              wind_speed_10m: 9.4,
              weather_code: 61,
            },
            daily: {
              time: ["2026-12-10"],
              temperature_2m_min: [24.5],
              temperature_2m_max: [31.2],
              precipitation_probability_max: [65],
              weather_code: [61],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

      const forecast = await fetchWeatherForecast(10.8231, 106.6297, mockFetch);
      expect(mockFetch).toHaveBeenCalledTimes(1);
      const calledUrl = String(mockFetch.mock.calls[0][0]);
      expect(calledUrl).toContain("api.open-meteo.com/v1/forecast");
      expect(calledUrl).toContain("latitude=10.8231");
      expect(calledUrl).toContain("longitude=106.6297");
      expect(calledUrl).toContain("forecast_days=5");
      expect(calledUrl).toContain("timezone=auto");
      expect(forecast.current.tempC).toBe(30);
      expect(forecast.current.descriptionVi).toBe("Mưa nhẹ");
    });

    it("throws descriptive errors for invalid coordinates or HTTP errors", async () => {
      const mockFetch = vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response("Service down", { status: 503 }));

      await expect(fetchWeatherForecast(95, 106, mockFetch)).rejects.toThrow(
        /Tọa độ địa lý không hợp lệ/
      );
      await expect(
        fetchWeatherForecast(10.8, 106.6, mockFetch)
      ).rejects.toThrow(/Không thể tải dữ liệu thời tiết/);
    });
  });

  describe("searchCities error handling", () => {
    it("throws descriptive error when geocoding API fails", async () => {
      const mockFetch = vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response("Bad Gateway", { status: 502 }));

      await expect(searchCities("Hà Nội", mockFetch)).rejects.toThrow(
        /Không thể tìm kiếm thành phố/
      );
    });
  });
});
