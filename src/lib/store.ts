import type {
  DemoState,
  DeviceCommand,
  DeviceTelemetry,
  EventLogItem,
} from "./types";

const REDIS_KEY = "doris:demo_state:v1";

function createDefaultState(): DemoState {
  return {
    data_source: "demo",
    demo_env: {
      rain_mm_h: 0,
      rain_forecast_6h_mm: 4,
      tide_m: 1.15,
      tide_trend: "falling",
      timestamp: Math.floor(Date.now() / 1000),
    },
    virtual_sensor: {
      sensor_wet: false,
      wet_duration_s: 0,
      power_loss: false,
      sensor_fault: false,
      time_scale: 10,
    },
    pending_commands: [],
    telemetry: null,
    event_log: [],
  };
}

declare global {
  var __dorisStore: DemoState | undefined;
}

function getRedisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!url || !token) return null;
  return { url: url.replace(/\/$/, ""), token };
}

async function readFromRedis(): Promise<DemoState | null> {
  const cfg = getRedisConfig();
  if (!cfg) return null;
  try {
    const res = await fetch(`${cfg.url}/get/${REDIS_KEY}`, {
      headers: { Authorization: `Bearer ${cfg.token}` },
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { result?: string | null };
    if (!data.result) return null;
    const parsed = JSON.parse(data.result) as DemoState;
    if (parsed && typeof parsed === "object" && "demo_env" in parsed) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

async function writeToRedis(state: DemoState): Promise<void> {
  const cfg = getRedisConfig();
  if (!cfg) return;
  try {
    await fetch(cfg.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(["SET", REDIS_KEY, JSON.stringify(state)]),
    });
  } catch {
    // Ignore transient Redis errors in demo mode
  }
}

export async function getDemoState(): Promise<DemoState> {
  const remote = await readFromRedis();
  if (remote) {
    globalThis.__dorisStore = remote;
    return remote;
  }
  if (!globalThis.__dorisStore) {
    globalThis.__dorisStore = createDefaultState();
  }
  return globalThis.__dorisStore;
}

async function persistState(state: DemoState): Promise<DemoState> {
  globalThis.__dorisStore = state;
  await writeToRedis(state);
  return state;
}

export async function updateDemoState(
  updater: (current: DemoState) => DemoState
): Promise<DemoState> {
  const current = await getDemoState();
  const next = updater(structuredClone(current));
  next.demo_env.timestamp = Math.floor(Date.now() / 1000);
  return persistState(next);
}

export async function enqueueCommand(cmd: Omit<DeviceCommand, "created_at">) {
  return updateDemoState((state) => {
    state.pending_commands.push({
      ...cmd,
      created_at: Math.floor(Date.now() / 1000),
    });
    if (state.pending_commands.length > 10) {
      state.pending_commands = state.pending_commands.slice(-10);
    }
    return state;
  });
}

export async function consumePendingCommands(): Promise<DeviceCommand[]> {
  const state = await getDemoState();
  if (state.pending_commands.length === 0) return [];
  const commands = [...state.pending_commands];
  await updateDemoState((s) => {
    s.pending_commands = [];
    return s;
  });
  return commands;
}

export async function saveTelemetry(
  telemetry: DeviceTelemetry,
  source: EventLogItem["source"] = "hardware"
): Promise<DemoState> {
  return updateDemoState((state) => {
    const prevLevel = state.telemetry?.alert_level;
    const enriched: DeviceTelemetry = {
      ...telemetry,
      source,
      updated_at: Date.now(),
    };
    state.telemetry = enriched;

    if (prevLevel !== enriched.alert_level) {
      state.event_log.unshift({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: Date.now(),
        alert_level: enriched.alert_level,
        ai_flood_prob: enriched.ai_flood_prob,
        message: `Mức ${enriched.alert_level} — ${enriched.reason}`,
        source,
      });
      state.event_log = state.event_log.slice(0, 30);
    }
    return state;
  });
}

export async function resetDemoState(): Promise<DemoState> {
  return persistState(createDefaultState());
}
