import { NextRequest, NextResponse } from "next/server";
import { consumePendingCommands, getDemoState } from "@/lib/store";
import { getLiveEnvironment } from "@/lib/weather";
import type { DeviceEnvResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

function isAuthorized(req: NextRequest): boolean {
  const expected = process.env.DORIS_DEVICE_TOKEN?.trim();
  if (!expected) return true;
  const provided = req.headers.get("x-device-token")?.trim();
  return provided === expected;
}

/**
 * GET /api/device/env
 * Trả dữ liệu môi trường chuẩn (không gắn cờ live/demo để ESP32 không phân biệt được).
 */
export async function GET(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const state = await getDemoState();
  const isVirtual = req.nextUrl.searchParams.get("virtual") === "1";
  const realHardwareOnline =
    state.telemetry?.source === "hardware" &&
    Boolean(state.telemetry.updated_at) &&
    Date.now() - (state.telemetry.updated_at ?? 0) < 15_000;

  const pendingCommands =
    state.pending_commands.length === 0 || (isVirtual && realHardwareOnline)
      ? []
      : await consumePendingCommands();

  const environment =
    state.data_source === "live"
      ? await (async () => {
          const live = await getLiveEnvironment();
          return {
            rain_mm_h: live.rain_mm_h,
            rain_forecast_6h_mm: live.rain_forecast_6h_mm,
            tide_m: live.tide_m,
            tide_trend: live.tide_trend,
            timestamp: live.timestamp,
          };
        })()
      : {
          rain_mm_h: state.demo_env.rain_mm_h,
          rain_forecast_6h_mm: state.demo_env.rain_forecast_6h_mm,
          tide_m: state.demo_env.tide_m,
          tide_trend: state.demo_env.tide_trend,
          timestamp: Math.floor(Date.now() / 1000),
        };

  const payload: DeviceEnvResponse = {
    environment,
    virtual_sensor: state.virtual_sensor,
    pending_commands: pendingCommands,
  };

  return NextResponse.json(payload, {
    headers: { "Cache-Control": "no-store" },
  });
}
