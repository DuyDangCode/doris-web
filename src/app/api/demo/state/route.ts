import { NextRequest, NextResponse } from "next/server";
import { DEMO_PRESETS } from "@/lib/presets";
import {
  enqueueCommand,
  getDemoState,
  resetDemoState,
  StorageUnavailableError,
  updateDemoState,
} from "@/lib/store";
import { getLiveEnvironment } from "@/lib/weather";
import type {
  DataSourceMode,
  DeviceCommandAction,
  EnvironmentData,
  VirtualSensorData,
} from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (req.nextUrl.searchParams.get("live_only") === "1") {
    const livePreview = await getLiveEnvironment();
    return NextResponse.json(
      { live_preview: livePreview },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const [state, livePreview] = await Promise.all([
    getDemoState(),
    getLiveEnvironment(),
  ]);

  const deviceOnline =
    Boolean(state.telemetry?.updated_at) &&
    Date.now() - (state.telemetry?.updated_at ?? 0) < 15_000;

  return NextResponse.json(
    {
      ...state,
      device_online: deviceOnline,
      live_preview: livePreview,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(req: NextRequest) {
  let body: {
    data_source?: DataSourceMode;
    demo_env?: Partial<EnvironmentData>;
    virtual_sensor?: Partial<VirtualSensorData>;
    preset_id?: string;
    command?: {
      action: DeviceCommandAction;
      duration_min?: number;
      brightness?: number;
      volume?: number;
    };
    reset?: boolean;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  try {

    if (body.reset) {
      const fresh = await resetDemoState();
      return NextResponse.json(fresh);
    }

    if (body.preset_id) {
      const preset = DEMO_PRESETS.find((p) => p.id === body.preset_id);
      if (!preset) {
        return NextResponse.json({ error: "Unknown preset_id" }, { status: 400 });
      }
      const next = await updateDemoState((s) => {
        s.data_source = "demo";
        s.demo_env = {
          ...preset.demo_env,
          timestamp: Math.floor(Date.now() / 1000),
        };
        s.virtual_sensor = { ...preset.virtual_sensor };
        return s;
      });
      if (preset.activate_mop) {
        await enqueueCommand({ action: "mop_mode", duration_min: 15 });
      } else {
        await enqueueCommand({ action: "mop_mode", duration_min: 0 });
      }
      return NextResponse.json(next);
    }

    if (body.command) {
      const next = await enqueueCommand(body.command);
      return NextResponse.json(next);
    }

    const next = await updateDemoState((s) => {
      if (body.data_source === "live" || body.data_source === "demo") {
        s.data_source = body.data_source;
      }
      if (body.demo_env) {
        s.demo_env = {
          ...s.demo_env,
          ...body.demo_env,
        };
      }
      if (body.virtual_sensor) {
        s.virtual_sensor = {
          ...s.virtual_sensor,
          ...body.virtual_sensor,
        };
      }
      return s;
    });

    return NextResponse.json(next);
  } catch (err) {
    if (err instanceof StorageUnavailableError) {
      return NextResponse.json({ error: "Storage unavailable" }, { status: 503 });
    }
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
