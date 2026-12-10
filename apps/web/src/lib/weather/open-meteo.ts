export interface CityOption {
  name: string;
  country: string;
  admin1?: string;
  lat: number;
  lon: number;
}

export interface WeatherForecastCurrent {
  tempC: number;
  feelsLikeC: number;
  humidity: number;
  windKmh: number;
  weatherCode: number;
  descriptionVi: string;
}

export interface WeatherForecastDay {
  dateIso: string;
  tempMinC: number;
  tempMaxC: number;
  rainChance: number;
  weatherCode: number;
  descriptionVi: string;
}

export interface WeatherForecast {
  current: WeatherForecastCurrent;
  daily: WeatherForecastDay[];
}

export const DEFAULT_CITIES: CityOption[] = [
  {
    name: "TP. Hồ Chí Minh",
    country: "Việt Nam",
    admin1: "Thành phố Hồ Chí Minh",
    lat: 10.8231,
    lon: 106.6297,
  },
  {
    name: "Hà Nội",
    country: "Việt Nam",
    admin1: "Thành phố Hà Nội",
    lat: 21.0285,
    lon: 105.8542,
  },
];

const WMO_LABELS_VI: Record<number, string> = {
  0: "Trời quang",
  1: "Ít mây",
  2: "Có mây rải rác",
  3: "Nhiều mây",
  45: "Sương mù",
  48: "Sương mù đóng băng",
  51: "Mưa phùn nhẹ",
  53: "Mưa phùn vừa",
  55: "Mưa phùn dày",
  56: "Mưa phùn lạnh nhẹ",
  57: "Mưa phùn lạnh",
  61: "Mưa nhẹ",
  63: "Mưa vừa",
  65: "Mưa to",
  66: "Mưa lạnh nhẹ",
  67: "Mưa lạnh to",
  71: "Tuyết nhẹ",
  73: "Tuyết vừa",
  75: "Tuyết dày",
  77: "Hạt tuyết",
  80: "Mưa rào nhẹ",
  81: "Mưa rào vừa",
  82: "Mưa rào lớn",
  85: "Mưa tuyết nhẹ",
  86: "Mưa tuyết lớn",
  95: "Dông",
  96: "Dông kèm mưa đá nhẹ",
  99: "Dông kèm mưa đá",
};

/**
 * Maps a WMO weather interpretation code to a concise Vietnamese description.
 */
export function mapWmoCodeVi(code: number): string {
  if (!Number.isFinite(code)) {
    return "Không xác định";
  }
  return WMO_LABELS_VI[code] ?? "Không xác định";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asFiniteNumber(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Dữ liệu thời tiết không hợp lệ: thiếu trường ${label}.`);
  }
  return value;
}

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

/**
 * Normalizes a raw Open-Meteo forecast JSON payload into a typed WeatherForecast.
 */
export function normalizeOpenMeteoResponse(raw: unknown): WeatherForecast {
  if (!isRecord(raw) || !isRecord(raw.current) || !isRecord(raw.daily)) {
    throw new Error("Dữ liệu thời tiết không hợp lệ hoặc bị thiếu.");
  }

  const currentRaw = raw.current;
  const dailyRaw = raw.daily;

  const tempC = Math.round(
    asFiniteNumber(currentRaw.temperature_2m, "temperature_2m")
  );
  const feelsLikeC = Math.round(
    asFiniteNumber(currentRaw.apparent_temperature, "apparent_temperature")
  );
  const humidity = clampPercent(
    asFiniteNumber(currentRaw.relative_humidity_2m, "relative_humidity_2m")
  );
  const windKmh = Math.round(
    asFiniteNumber(currentRaw.wind_speed_10m, "wind_speed_10m")
  );
  const weatherCode = asFiniteNumber(currentRaw.weather_code, "weather_code");

  const times = dailyRaw.time;
  const minTemps = dailyRaw.temperature_2m_min;
  const maxTemps = dailyRaw.temperature_2m_max;
  const codes = dailyRaw.weather_code;
  const rainProbs = Array.isArray(dailyRaw.precipitation_probability_max)
    ? dailyRaw.precipitation_probability_max
    : [];

  if (
    !Array.isArray(times) ||
    !Array.isArray(minTemps) ||
    !Array.isArray(maxTemps) ||
    !Array.isArray(codes) ||
    times.length === 0
  ) {
    throw new Error("Dữ liệu dự báo theo ngày không đầy đủ.");
  }

  const dayCount = Math.min(
    5,
    times.length,
    minTemps.length,
    maxTemps.length,
    codes.length
  );

  if (dayCount === 0) {
    throw new Error("Dữ liệu dự báo theo ngày không đầy đủ.");
  }

  const daily: WeatherForecastDay[] = [];
  for (let i = 0; i < dayCount; i++) {
    const dateIso = times[i];
    if (typeof dateIso !== "string" || !dateIso.trim()) {
      throw new Error(`Ngày dự báo không hợp lệ tại vị trí ${i}.`);
    }
    const tempMinC = Math.round(
      asFiniteNumber(minTemps[i], `temperature_2m_min[${i}]`)
    );
    const tempMaxC = Math.round(
      asFiniteNumber(maxTemps[i], `temperature_2m_max[${i}]`)
    );
    const dayCode = asFiniteNumber(codes[i], `weather_code[${i}]`);
    const rawRain = rainProbs[i];
    const rainChance =
      typeof rawRain === "number" && Number.isFinite(rawRain)
        ? clampPercent(rawRain)
        : 0;

    daily.push({
      dateIso,
      tempMinC,
      tempMaxC,
      rainChance,
      weatherCode: dayCode,
      descriptionVi: mapWmoCodeVi(dayCode),
    });
  }

  return {
    current: {
      tempC,
      feelsLikeC,
      humidity,
      windKmh,
      weatherCode,
      descriptionVi: mapWmoCodeVi(weatherCode),
    },
    daily,
  };
}

/**
 * Searches cities by name via the free Open-Meteo Geocoding API.
 */
export async function searchCities(
  query: string,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal
): Promise<CityOption[]> {
  const trimmed = query.trim();
  if (!trimmed) {
    return [];
  }

  const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
  url.searchParams.set("name", trimmed);
  url.searchParams.set("count", "6");
  url.searchParams.set("language", "vi");
  url.searchParams.set("format", "json");

  const response = await fetchImpl(url.toString(), { signal });
  if (!response.ok) {
    throw new Error("Không thể tìm kiếm thành phố lúc này. Vui lòng thử lại.");
  }

  const payload = (await response.json()) as unknown;
  if (!isRecord(payload) || !Array.isArray(payload.results)) {
    return [];
  }

  const cities: CityOption[] = [];
  for (const item of payload.results) {
    if (!isRecord(item)) continue;
    const name = typeof item.name === "string" ? item.name.trim() : "";
    const country =
      typeof item.country === "string" ? item.country.trim() : "";
    const lat = item.latitude;
    const lon = item.longitude;
    const admin1 =
      typeof item.admin1 === "string" && item.admin1.trim()
        ? item.admin1.trim()
        : undefined;

    if (
      !name ||
      typeof lat !== "number" ||
      !Number.isFinite(lat) ||
      typeof lon !== "number" ||
      !Number.isFinite(lon)
    ) {
      continue;
    }

    cities.push({
      name,
      country: country || "Không rõ quốc gia",
      admin1,
      lat,
      lon,
    });
  }

  return cities;
}

/**
 * Fetches current conditions and a 5-day forecast for the given coordinates.
 */
export async function fetchWeatherForecast(
  lat: number,
  lon: number,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal
): Promise<WeatherForecast> {
  if (
    !Number.isFinite(lat) ||
    lat < -90 ||
    lat > 90 ||
    !Number.isFinite(lon) ||
    lon < -180 ||
    lon > 180
  ) {
    throw new Error("Tọa độ địa lý không hợp lệ.");
  }

  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", String(lat));
  url.searchParams.set("longitude", String(lon));
  url.searchParams.set(
    "current",
    "temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code"
  );
  url.searchParams.set(
    "daily",
    "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max"
  );
  url.searchParams.set("forecast_days", "5");
  url.searchParams.set("timezone", "auto");

  const response = await fetchImpl(url.toString(), { signal });
  if (!response.ok) {
    throw new Error("Không thể tải dữ liệu thời tiết. Vui lòng thử lại.");
  }

  const payload = (await response.json()) as unknown;
  return normalizeOpenMeteoResponse(payload);
}
