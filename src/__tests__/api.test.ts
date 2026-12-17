import { beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { GET as healthGet } from "@/app/api/health/route";
import { GET as deviceEnvGet } from "@/app/api/device/env/route";
import { POST as telemetryPost } from "@/app/api/device/telemetry/route";
import { GET as demoGet, POST as demoPost } from "@/app/api/demo/state/route";
import { resetDemoState } from "@/lib/store";

describe("DORIS Next.js API Routes", () => {
  beforeEach(async () => {
    await resetDemoState();
  });

  it("GET /api/health returns ok", async () => {
    const res = await healthGet();
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("ok");
    expect(json.storage).toBe("memory");
  });

  it("GET /api/health reports redis storage when KV_REST_API_* env vars are set", async () => {
    process.env.KV_REST_API_URL = "https://example-kv.upstash.io";
    process.env.KV_REST_API_TOKEN = "kv-token-123";
    try {
      const res = await healthGet();
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.storage).toBe("redis");
    } finally {
      delete process.env.KV_REST_API_URL;
      delete process.env.KV_REST_API_TOKEN;
    }
  });

  it("GET /api/device/env hides demo/live flag from ESP32", async () => {
    const req = new NextRequest("http://localhost:3000/api/device/env");
    const res = await deviceEnvGet(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.environment).toBeDefined();
    expect(json.environment.mode).toBeUndefined();
    expect(json.environment.data_source).toBeUndefined();
    expect(json.virtual_sensor).toBeDefined();
  });

  it("POST /api/demo/state applies preset and updates /api/device/env", async () => {
    const postReq = new NextRequest("http://localhost:3000/api/demo/state", {
      method: "POST",
      body: JSON.stringify({ preset_id: "water_entry" }),
    });
    const postRes = await demoPost(postReq);
    expect(postRes.status).toBe(200);

    const envReq = new NextRequest("http://localhost:3000/api/device/env");
    const envRes = await deviceEnvGet(envReq);
    const envJson = await envRes.json();
    expect(envJson.environment.rain_mm_h).toBe(55);
    expect(envJson.virtual_sensor.sensor_wet).toBe(true);
  });

  it("POST /api/device/telemetry stores telemetry and reflects in GET /api/demo/state", async () => {
    const telReq = new NextRequest("http://localhost:3000/api/device/telemetry", {
      method: "POST",
      body: JSON.stringify({
        device_id: "doris-station-01",
        alert_level: 2,
        ai_flood_prob: 0.78,
        test_mode: true,
        reason: "Unit test",
      }),
    });
    const telRes = await telemetryPost(telReq);
    expect(telRes.status).toBe(200);

    const stateRes = await demoGet(
      new NextRequest("http://localhost:3000/api/demo/state")
    );
    const stateJson = await stateRes.json();
    expect(stateJson.telemetry.device_id).toBe("doris-station-01");
    expect(stateJson.telemetry.alert_level).toBe(2);
    expect(stateJson.device_online).toBe(true);
  });

  it("enforces x-device-token when DORIS_DEVICE_TOKEN is set", async () => {
    process.env.DORIS_DEVICE_TOKEN = "secret-doris-123";
    try {
      const badRes = await deviceEnvGet(
        new NextRequest("http://localhost:3000/api/device/env")
      );
      expect(badRes.status).toBe(401);

      const goodRes = await deviceEnvGet(
        new NextRequest("http://localhost:3000/api/device/env", {
          headers: { "x-device-token": "secret-doris-123" },
        })
      );
      expect(goodRes.status).toBe(200);
    } finally {
      delete process.env.DORIS_DEVICE_TOKEN;
    }
  });

  it("prevents virtual=1 from consuming pending_commands when real hardware is online", async () => {
    await telemetryPost(
      new NextRequest("http://localhost:3000/api/device/telemetry", {
        method: "POST",
        body: JSON.stringify({
          device_id: "doris-station-01",
          alert_level: 0,
          source: "hardware",
        }),
      })
    );

    await demoPost(
      new NextRequest("http://localhost:3000/api/demo/state", {
        method: "POST",
        body: JSON.stringify({ command: { action: "false_alarm" } }),
      })
    );

    const virtualRes = await deviceEnvGet(
      new NextRequest("http://localhost:3000/api/device/env?virtual=1")
    );
    const virtualJson = await virtualRes.json();
    expect(virtualJson.pending_commands).toHaveLength(0);

    const hwRes = await deviceEnvGet(
      new NextRequest("http://localhost:3000/api/device/env")
    );
    const hwJson = await hwRes.json();
    expect(hwJson.pending_commands).toHaveLength(1);
    expect(hwJson.pending_commands[0].action).toBe("false_alarm");
  });

  it("enqueues mop_mode and reset_ai commands via POST /api/demo/state", async () => {
    await demoPost(
      new NextRequest("http://localhost:3000/api/demo/state", {
        method: "POST",
        body: JSON.stringify({ preset_id: "mop_false_alarm" }),
      })
    );
    await demoPost(
      new NextRequest("http://localhost:3000/api/demo/state", {
        method: "POST",
        body: JSON.stringify({ command: { action: "reset_ai" } }),
      })
    );

    const hwRes = await deviceEnvGet(
      new NextRequest("http://localhost:3000/api/device/env")
    );
    const hwJson = await hwRes.json();
    expect(hwJson.pending_commands.map((c: { action: string }) => c.action)).toEqual([
      "mop_mode",
      "reset_ai",
    ]);
  });

  it("isolates demo_env from telemetry in KV Redis and returns 503 on Redis read failure", async () => {
    const kvUrl = "https://mock-kv.upstash.io";
    process.env.KV_REST_API_URL = kvUrl;
    process.env.KV_REST_API_TOKEN = "mock-token";
    const originalFetch = global.fetch;
    const kvStore = new Map<string, string>();
    let failMget = false;

    global.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (!url.startsWith(kvUrl)) {
        return new Response(
          JSON.stringify({ current: { precipitation: 0 }, hourly: { precipitation: [] } }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      const cmd = JSON.parse(String(init?.body ?? "[]")) as unknown[];
      const op = String(cmd[0]);
      if (op === "MGET") {
        if (failMget) {
          return new Response("Redis error", { status: 500 });
        }
        const keys = cmd.slice(1).map(String);
        return new Response(
          JSON.stringify({ result: keys.map((k) => kvStore.get(k) ?? null) }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (op === "GET") {
        return new Response(
          JSON.stringify({ result: kvStore.get(String(cmd[1])) ?? null }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (op === "SET") {
        kvStore.set(String(cmd[1]), String(cmd[2]));
        return new Response(JSON.stringify({ result: "OK" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ result: null }), { status: 200 });
    }) as typeof fetch;

    try {
      const cfgRes = await demoPost(
        new NextRequest("http://localhost:3000/api/demo/state", {
          method: "POST",
          body: JSON.stringify({
            demo_env: { rain_mm_h: 72, rain_forecast_6h_mm: 88 },
          }),
        })
      );
      expect(cfgRes.status).toBe(200);

      const telRes = await telemetryPost(
        new NextRequest("http://localhost:3000/api/device/telemetry", {
          method: "POST",
          body: JSON.stringify({
            device_id: "doris-station-01",
            alert_level: 1,
            source: "hardware",
          }),
        })
      );
      expect(telRes.status).toBe(200);

      const stateRes = await demoGet(
      new NextRequest("http://localhost:3000/api/demo/state")
    );
      const stateJson = await stateRes.json();
      expect(stateJson.demo_env.rain_mm_h).toBe(72);
      expect(stateJson.demo_env.rain_forecast_6h_mm).toBe(88);
      expect(stateJson.telemetry.alert_level).toBe(1);

      failMget = true;
      const errRes = await demoPost(
        new NextRequest("http://localhost:3000/api/demo/state", {
          method: "POST",
          body: JSON.stringify({ demo_env: { rain_mm_h: 10 } }),
        })
      );
      expect(errRes.status).toBe(503);
      expect(JSON.parse(kvStore.get("doris:config:v2") ?? "{}").demo_env.rain_mm_h).toBe(72);
    } finally {
      global.fetch = originalFetch;
      delete process.env.KV_REST_API_URL;
      delete process.env.KV_REST_API_TOKEN;
    }
  });

  it("GET /api/demo/state?live_only=1 returns live_preview without calling Redis", async () => {
    const kvUrl = "https://mock-kv.upstash.io";
    process.env.KV_REST_API_URL = kvUrl;
    process.env.KV_REST_API_TOKEN = "mock-token";
    const originalFetch = global.fetch;
    let redisCalls = 0;

    global.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.startsWith(kvUrl)) {
        redisCalls += 1;
        return new Response("Should not be called", { status: 500 });
      }
      return new Response(
        JSON.stringify({ current: { precipitation: 1.5 }, hourly: { precipitation: [1, 2] } }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    try {
      const res = await demoGet(
        new NextRequest("http://localhost:3000/api/demo/state?live_only=1")
      );
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.live_preview).toBeDefined();
      expect(redisCalls).toBe(0);
    } finally {
      global.fetch = originalFetch;
      delete process.env.KV_REST_API_URL;
      delete process.env.KV_REST_API_TOKEN;
    }
  });

  it("delivers mute/unmute commands and reflects hardware muted state in GET /api/demo/state", async () => {
    await demoPost(
      new NextRequest("http://localhost:3000/api/demo/state", {
        method: "POST",
        body: JSON.stringify({ command: { action: "mute" } }),
      })
    );
    await demoPost(
      new NextRequest("http://localhost:3000/api/demo/state", {
        method: "POST",
        body: JSON.stringify({ command: { action: "unmute" } }),
      })
    );

    const envRes = await deviceEnvGet(
      new NextRequest("http://localhost:3000/api/device/env")
    );
    const envJson = await envRes.json();
    expect(envJson.pending_commands.map((c: { action: string }) => c.action)).toEqual([
      "mute",
      "unmute",
    ]);

    await telemetryPost(
      new NextRequest("http://localhost:3000/api/device/telemetry", {
        method: "POST",
        body: JSON.stringify({
          device_id: "doris-station-01",
          alert_level: 2,
          muted: true,
          source: "hardware",
        }),
      })
    );

    const stateRes = await demoGet(
      new NextRequest("http://localhost:3000/api/demo/state")
    );
    const stateJson = await stateRes.json();
    expect(stateJson.telemetry.muted).toBe(true);
  });
});
