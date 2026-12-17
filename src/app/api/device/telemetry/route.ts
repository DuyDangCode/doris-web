import { NextRequest, NextResponse } from "next/server";
import { saveTelemetry, StorageUnavailableError } from "@/lib/store";
import type { AlertLevel, DeviceTelemetry } from "@/lib/types";

export const dynamic = "force-dynamic";

function isAuthorized(req: NextRequest): boolean {
  const expected = process.env.DORIS_DEVICE_TOKEN?.trim();
  if (!expected) return true;
  const provided = req.headers.get("x-device-token")?.trim();
  return provided === expected;
}

function isValidAlertLevel(val: unknown): val is AlertLevel {
  return val === 0 || val === 1 || val === 2 || val === 3;
}

export async function POST(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: Partial<DeviceTelemetry> & {
    source?: "hardware" | "virtual-esp32";
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  try {

    if (!body.device_id || !isValidAlertLevel(body.alert_level)) {
      return NextResponse.json(
        { error: "Invalid telemetry payload: device_id and alert_level (0-3) required" },
        { status: 400 }
      );
    }

    const telemetry: DeviceTelemetry = {
      device_id: String(body.device_id),
      alert_level: body.alert_level,
      ai_flood_prob: Number(body.ai_flood_prob ?? 0),
      test_mode: Boolean(body.test_mode),
      power_outage: Boolean(body.power_outage),
      mop_active: Boolean(body.mop_active),
      muted: Boolean(body.muted),
      lamp_docked: Boolean(body.lamp_docked ?? true),
      battery_pct: Number(body.battery_pct ?? 100),
      real_sensor_wet: Boolean(body.real_sensor_wet),
      uptime_s: Number(body.uptime_s ?? 0),
      reason: String(body.reason ?? "Telemetry update"),
    };

    const source = body.source === "virtual-esp32" ? "virtual-esp32" : "hardware";
    await saveTelemetry(telemetry, source);

    return NextResponse.json({
      ok: true,
      received_at: Date.now(),
    });
  } catch (err) {
    if (err instanceof StorageUnavailableError) {
      return NextResponse.json({ error: "Storage unavailable" }, { status: 503 });
    }
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
