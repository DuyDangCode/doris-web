import type { EnvironmentData, TideTrend } from "./types";

interface OpenMeteoCache {
  rain_mm_h: number;
  rain_forecast_6h_mm: number;
  fetched_at: number;
  source: "open-meteo" | "fallback";
}

const CACHE_TTL_MS = 5 * 60 * 1000;

declare global {
  var __dorisWeatherCache: OpenMeteoCache | undefined;
}

/**
 * Mô hình bán nhật triều trạm Phú An (TP.HCM): dao động khoảng 0.95m - 1.72m.
 * Tính h(t) và h(t + 1h) để suy ra tide_trend (rising | falling).
 */
export function getPhuAnTide(date: Date = new Date()): {
  tide_m: number;
  tide_trend: TideTrend;
} {
  const hours = date.getTime() / 3_600_000;
  const calc = (h: number) => {
    const semidiurnal = 0.34 * Math.sin((2 * Math.PI * h) / 12.42);
    const diurnal = 0.08 * Math.cos((2 * Math.PI * h) / 24.84);
    return Number((1.32 + semidiurnal + diurnal).toFixed(2));
  };

  const now = calc(hours);
  const nextHour = calc(hours + 1);
  return {
    tide_m: now,
    tide_trend: nextHour - now >= 0 ? "rising" : "falling",
  };
}

/**
 * Gọi Open-Meteo API miễn phí (không cần API key) cho TP.HCM.
 * Có cache 5 phút và fallback an toàn khi offline.
 */
export async function fetchOpenMeteoHCMC(): Promise<OpenMeteoCache> {
  const cached = globalThis.__dorisWeatherCache;
  if (cached && Date.now() - cached.fetched_at < CACHE_TTL_MS) {
    return cached;
  }

  const url =
    "https://api.open-meteo.com/v1/forecast?latitude=10.7769&longitude=106.7009&current=precipitation&hourly=precipitation&forecast_days=2&timezone=Asia%2FHo_Chi_Minh";

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(url, { signal: controller.signal, cache: "no-store" });
    clearTimeout(timer);

    if (!res.ok) {
      throw new Error(`Open-Meteo HTTP ${res.status}`);
    }

    const data = (await res.json()) as {
      current?: { precipitation?: number };
      hourly?: { precipitation?: number[] };
    };

    const currentRain = Number(data.current?.precipitation ?? 0);
    const hourly = Array.isArray(data.hourly?.precipitation)
      ? data.hourly.precipitation
      : [];
    const currentHour = (new Date().getUTCHours() + 7) % 24;
    const next6 = hourly
      .slice(currentHour, currentHour + 6)
      .reduce((sum, v) => sum + (Number.isFinite(v) ? v : 0), 0);

    const nextCache: OpenMeteoCache = {
      rain_mm_h: Number(currentRain.toFixed(1)),
      rain_forecast_6h_mm: Number(next6.toFixed(1)),
      fetched_at: Date.now(),
      source: "open-meteo",
    };
    globalThis.__dorisWeatherCache = nextCache;
    return nextCache;
  } catch {
    const fallback: OpenMeteoCache = cached ?? {
      rain_mm_h: 0,
      rain_forecast_6h_mm: 2.5,
      fetched_at: Date.now(),
      source: "fallback",
    };
    return fallback;
  }
}

export async function getLiveEnvironment(): Promise<
  EnvironmentData & { weather_source: "open-meteo" | "fallback" }
> {
  const [weather, tide] = await Promise.all([
    fetchOpenMeteoHCMC(),
    Promise.resolve(getPhuAnTide()),
  ]);

  return {
    rain_mm_h: weather.rain_mm_h,
    rain_forecast_6h_mm: weather.rain_forecast_6h_mm,
    tide_m: tide.tide_m,
    tide_trend: tide.tide_trend,
    timestamp: Math.floor(Date.now() / 1000),
    weather_source: weather.source,
  };
}
