import type {
  DemoState,
  DeviceCommand,
  DeviceTelemetry,
  EventLogItem,
} from "./types";

const KEY_CONFIG = "doris:config:v2";
const KEY_TELEMETRY = "doris:telemetry:v2";
const KEY_COMMANDS = "doris:commands:v2";

interface StoredConfig {
  data_source: DemoState["data_source"];
  demo_env: DemoState["demo_env"];
  virtual_sensor: DemoState["virtual_sensor"];
}

interface StoredTelemetry {
  telemetry: DeviceTelemetry | null;
  event_log: EventLogItem[];
}

export class StorageUnavailableError extends Error {
  constructor(message = "Storage unavailable") {
    super(message);
    this.name = "StorageUnavailableError";
  }
}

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

function getMemoryStore(): DemoState {
  if (!globalThis.__dorisStore) {
    globalThis.__dorisStore = createDefaultState();
  }
  return globalThis.__dorisStore;
}

function getRedisConfig() {
  const url = (
    process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL
  )?.trim();
  const token = (
    process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN
  )?.trim();
  if (!url || !token) return null;
  return { url: url.replace(/\/$/, ""), token };
}

export function isRedisConfigured(): boolean {
  return getRedisConfig() !== null;
}

async function redisCommand<T>(
  command: unknown[]
): Promise<{ ok: true; result: T } | { ok: false }> {
  const cfg = getRedisConfig();
  if (!cfg) return { ok: false };
  try {
    const res = await fetch(cfg.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(command),
      cache: "no-store",
    });
    if (!res.ok) {
      console.error(`[store] Redis HTTP ${res.status} for ${String(command[0])}`);
      return { ok: false };
    }
    const data = (await res.json()) as { result?: T; error?: string };
    if (data.error) {
      console.error(`[store] Redis error: ${data.error}`);
      return { ok: false };
    }
    return { ok: true, result: data.result as T };
  } catch (err) {
    console.error("[store] Redis request failed", err);
    return { ok: false };
  }
}

function safeParse<T>(raw: string | null | undefined): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function readAllFromRedis(): Promise<
  { ok: true; state: DemoState } | { ok: false }
> {
  const res = await redisCommand<(string | null)[]>([
    "MGET",
    KEY_CONFIG,
    KEY_TELEMETRY,
    KEY_COMMANDS,
  ]);
  if (!res.ok) return { ok: false };

  const [rawConfig, rawTelemetry, rawCommands] = Array.isArray(res.result)
    ? res.result
    : [null, null, null];

  const base = createDefaultState();
  const cfg = safeParse<Partial<StoredConfig>>(rawConfig);
  const tel = safeParse<Partial<StoredTelemetry>>(rawTelemetry);
  const cmds = safeParse<DeviceCommand[]>(rawCommands);

  const state: DemoState = {
    data_source:
      cfg?.data_source === "live" || cfg?.data_source === "demo"
        ? cfg.data_source
        : base.data_source,
    demo_env: {
      ...base.demo_env,
      ...(cfg?.demo_env ?? {}),
    },
    virtual_sensor: {
      ...base.virtual_sensor,
      ...(cfg?.virtual_sensor ?? {}),
    },
    pending_commands: Array.isArray(cmds) ? cmds : [],
    telemetry: tel?.telemetry ?? null,
    event_log: Array.isArray(tel?.event_log) ? tel.event_log : [],
  };

  return { ok: true, state };
}

export async function getDemoState(): Promise<DemoState> {
  if (!isRedisConfigured()) {
    return getMemoryStore();
  }
  const remote = await readAllFromRedis();
  if (remote.ok) {
    globalThis.__dorisStore = remote.state;
    return remote.state;
  }
  return getMemoryStore();
}

export async function updateDemoState(
  updater: (current: DemoState) => DemoState
): Promise<DemoState> {
  if (!isRedisConfigured()) {
    const next = updater(structuredClone(getMemoryStore()));
    next.demo_env.timestamp = Math.floor(Date.now() / 1000);
    globalThis.__dorisStore = next;
    return next;
  }

  const remote = await readAllFromRedis();
  if (!remote.ok) {
    throw new StorageUnavailableError("Failed to read state from Redis");
  }

  const next = updater(structuredClone(remote.state));
  next.demo_env.timestamp = Math.floor(Date.now() / 1000);

  const configPayload: StoredConfig = {
    data_source: next.data_source,
    demo_env: next.demo_env,
    virtual_sensor: next.virtual_sensor,
  };
  const writeRes = await redisCommand([
    "SET",
    KEY_CONFIG,
    JSON.stringify(configPayload),
  ]);
  if (!writeRes.ok) {
    throw new StorageUnavailableError("Failed to write config to Redis");
  }

  globalThis.__dorisStore = next;
  return next;
}

export async function enqueueCommand(cmd: Omit<DeviceCommand, "created_at">) {
  const newCmd: DeviceCommand = {
    ...cmd,
    created_at: Math.floor(Date.now() / 1000),
  };

  if (!isRedisConfigured()) {
    const mem = getMemoryStore();
    mem.pending_commands.push(newCmd);
    if (mem.pending_commands.length > 10) {
      mem.pending_commands = mem.pending_commands.slice(-10);
    }
    return mem;
  }

  const remote = await readAllFromRedis();
  if (!remote.ok) {
    throw new StorageUnavailableError("Failed to read commands from Redis");
  }

  const state = structuredClone(remote.state);
  state.pending_commands.push(newCmd);
  if (state.pending_commands.length > 10) {
    state.pending_commands = state.pending_commands.slice(-10);
  }

  const writeRes = await redisCommand([
    "SET",
    KEY_COMMANDS,
    JSON.stringify(state.pending_commands),
  ]);
  if (!writeRes.ok) {
    throw new StorageUnavailableError("Failed to write commands to Redis");
  }

  globalThis.__dorisStore = state;
  return state;
}

export async function consumePendingCommands(): Promise<DeviceCommand[]> {
  if (!isRedisConfigured()) {
    const mem = getMemoryStore();
    if (mem.pending_commands.length === 0) return [];
    const commands = [...mem.pending_commands];
    mem.pending_commands = [];
    return commands;
  }

  const res = await redisCommand<string | null>(["GETDEL", KEY_COMMANDS]);
  if (!res.ok || !res.result) return [];
  const parsed = safeParse<DeviceCommand[]>(res.result);
  if (globalThis.__dorisStore) {
    globalThis.__dorisStore.pending_commands = [];
  }
  return Array.isArray(parsed) ? parsed : [];
}

export async function saveTelemetry(
  telemetry: DeviceTelemetry,
  source: EventLogItem["source"] = "hardware"
): Promise<DemoState> {
  if (!isRedisConfigured()) {
    const mem = getMemoryStore();
    const prevLevel = mem.telemetry?.alert_level;
    const enriched: DeviceTelemetry = {
      ...telemetry,
      source,
      updated_at: Date.now(),
    };
    mem.telemetry = enriched;
    if (prevLevel !== enriched.alert_level) {
      mem.event_log.unshift({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: Date.now(),
        alert_level: enriched.alert_level,
        ai_flood_prob: enriched.ai_flood_prob,
        message: `Mức ${enriched.alert_level} — ${enriched.reason}`,
        source,
      });
      mem.event_log = mem.event_log.slice(0, 30);
    }
    return mem;
  }

  const readRes = await redisCommand<string | null>(["GET", KEY_TELEMETRY]);
  if (!readRes.ok) {
    throw new StorageUnavailableError("Failed to read telemetry from Redis");
  }

  const parsed = safeParse<Partial<StoredTelemetry>>(readRes.result);
  const currentTel: StoredTelemetry = {
    telemetry: parsed?.telemetry ?? null,
    event_log: Array.isArray(parsed?.event_log) ? parsed.event_log : [],
  };

  const prevLevel = currentTel.telemetry?.alert_level;
  const enriched: DeviceTelemetry = {
    ...telemetry,
    source,
    updated_at: Date.now(),
  };
  const nextLog = [...currentTel.event_log];
  if (prevLevel !== enriched.alert_level) {
    nextLog.unshift({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: Date.now(),
      alert_level: enriched.alert_level,
      ai_flood_prob: enriched.ai_flood_prob,
      message: `Mức ${enriched.alert_level} — ${enriched.reason}`,
      source,
    });
  }

  const nextTel: StoredTelemetry = {
    telemetry: enriched,
    event_log: nextLog.slice(0, 30),
  };

  const writeRes = await redisCommand([
    "SET",
    KEY_TELEMETRY,
    JSON.stringify(nextTel),
  ]);
  if (!writeRes.ok) {
    throw new StorageUnavailableError("Failed to write telemetry to Redis");
  }

  const base = globalThis.__dorisStore ?? createDefaultState();
  const updated: DemoState = {
    ...base,
    telemetry: nextTel.telemetry,
    event_log: nextTel.event_log,
  };
  globalThis.__dorisStore = updated;
  return updated;
}

export async function resetDemoState(): Promise<DemoState> {
  const fresh = createDefaultState();
  globalThis.__dorisStore = fresh;

  if (!isRedisConfigured()) {
    return fresh;
  }

  const configPayload: StoredConfig = {
    data_source: fresh.data_source,
    demo_env: fresh.demo_env,
    virtual_sensor: fresh.virtual_sensor,
  };
  const telPayload: StoredTelemetry = {
    telemetry: fresh.telemetry,
    event_log: fresh.event_log,
  };

  const msetRes = await redisCommand([
    "MSET",
    KEY_CONFIG,
    JSON.stringify(configPayload),
    KEY_TELEMETRY,
    JSON.stringify(telPayload),
  ]);
  const delRes = await redisCommand(["DEL", KEY_COMMANDS]);

  if (!msetRes.ok || !delRes.ok) {
    throw new StorageUnavailableError("Failed to reset state in Redis");
  }

  return fresh;
}
