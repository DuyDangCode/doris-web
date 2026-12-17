"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CloudRain,
  Cpu,
  Droplets,
  Lightbulb,
  Power,
  Radio,
  RotateCcw,
  Volume2,
  VolumeX,
  Waves,
  Wifi,
  WifiOff,
} from "lucide-react";
import DorisScene3D from "./DorisScene3D";
import { evaluateDorisState } from "@/lib/doris-engine";
import { DEMO_PRESETS } from "@/lib/presets";
import type {
  AlertLevel,
  DataSourceMode,
  DemoState,
  DeviceEnvResponse,
  EnvironmentData,
  EventLogItem,
  Selectable3DPart,
  VirtualSensorData,
} from "@/lib/types";

interface ApiDemoStateResponse extends DemoState {
  device_online?: boolean;
  live_preview?: EnvironmentData & { weather_source?: string };
}

const ALERT_BADGE: Record<
  AlertLevel,
  { title: string; color: string; voice: string }
> = {
  0: {
    title: "Mức 0 · Bình thường",
    color: "bg-amber-50 text-amber-800 border-amber-200",
    voice: "Im lặng — Đèn ngủ vàng ấm (2700–3000K)",
  },
  1: {
    title: "Mức 1 · Chuẩn bị",
    color: "bg-sky-50 text-sky-800 border-sky-200",
    voice: "Loa: “Tối nay có nguy cơ ngập, hãy kê đồ lên cao.”",
  },
  2: {
    title: "Mức 2 · Nước vào nhà",
    color: "bg-orange-50 text-orange-800 border-orange-200",
    voice: "Loa: “Nước đang vào nhà.” (bíp ngắt quãng)",
  },
  3: {
    title: "Mức 3 · Nước dâng khẩn cấp",
    color: "bg-red-50 text-red-800 border-red-200",
    voice: "Còi hú + Loa: “Nước đang dâng. Đừng chạm vào ổ cắm.”",
  },
};

function createLocalDefaultState(): ApiDemoStateResponse {
  return {
    data_source: "demo",
    demo_env: {
      rain_mm_h: 0,
      rain_forecast_6h_mm: 4,
      tide_m: 1.15,
      tide_trend: "falling",
      timestamp: 0,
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

export default function DashboardClient() {
  const [state, setState] = useState<ApiDemoStateResponse>(createLocalDefaultState);
  const [selectedPart, setSelectedPart] = useState<Selectable3DPart>("sky");
  const [virtualEspEnabled, setVirtualEspEnabled] = useState(true);
  const [espTestMode, setEspTestMode] = useState(true);
  const [mopActive, setMopActive] = useState(false);
  const [muted, setMuted] = useState(false);
  const [pendingHardwareMute, setPendingHardwareMute] = useState<boolean | null>(
    null
  );
  const [virtualLogs, setVirtualLogs] = useState<EventLogItem[]>([]);
  const [activeTab, setActiveTab] = useState<"controls" | "api" | "logs">(
    "controls"
  );

  const mutationSeqRef = useRef(0);
  const inFlightPostsRef = useRef(0);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingPayloadRef = useRef<Record<string, unknown> | null>(null);
  const lastVirtualLevelRef = useRef<AlertLevel | null>(null);
  const muteSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchState = useCallback(async () => {
    if (debounceTimerRef.current !== null || inFlightPostsRef.current > 0) {
      return;
    }
    const seqBefore = mutationSeqRef.current;
    try {
      const res = await fetch("/api/demo/state", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as ApiDemoStateResponse;
      if (
        seqBefore !== mutationSeqRef.current ||
        debounceTimerRef.current !== null ||
        inFlightPostsRef.current > 0
      ) {
        return;
      }
      setState(data);
    } catch {
      // Ignore transient polling error
    }
  }, []);

  const fetchLivePreviewOnly = useCallback(async () => {
    try {
      const res = await fetch("/api/demo/state?live_only=1", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        live_preview?: ApiDemoStateResponse["live_preview"];
      };
      if (data.live_preview) {
        setState((prev) => ({ ...prev, live_preview: data.live_preview }));
      }
    } catch {
      // Ignore transient weather preview error
    }
  }, []);

  useEffect(() => {
    if (virtualEspEnabled) return;
    void fetchState();
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void fetchState();
    }, 2000);
    const onVisibility = () => {
      if (!document.hidden) void fetchState();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [fetchState, virtualEspEnabled]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        clearTimeout(debounceTimerRef.current);
      }
      if (muteSyncTimerRef.current !== null) {
        clearTimeout(muteSyncTimerRef.current);
      }
    };
  }, []);

  const sendPatch = useCallback(async (payload: Record<string, unknown>) => {
    const seq = ++mutationSeqRef.current;
    inFlightPostsRef.current += 1;
    try {
      const res = await fetch("/api/demo/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok && seq === mutationSeqRef.current) {
        const updated = (await res.json()) as ApiDemoStateResponse;
        setState((prev) => (prev ? { ...prev, ...updated } : updated));
      }
    } finally {
      inFlightPostsRef.current -= 1;
    }
  }, []);

  const schedulePatch = useCallback(
    (payload: Record<string, unknown>, immediate = false) => {
      mutationSeqRef.current += 1;
      pendingPayloadRef.current = {
        ...(pendingPayloadRef.current ?? {}),
        ...payload,
      };
      if (debounceTimerRef.current !== null) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      if (immediate) {
        const body = pendingPayloadRef.current;
        pendingPayloadRef.current = null;
        void sendPatch(body);
        return;
      }
      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null;
        const body = pendingPayloadRef.current;
        pendingPayloadRef.current = null;
        if (body) void sendPatch(body);
      }, 180);
    },
    [sendPatch]
  );

  const sendImmediateAction = useCallback(
    (payload: Record<string, unknown>) => {
      if (debounceTimerRef.current !== null) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      pendingPayloadRef.current = null;
      void sendPatch(payload);
    },
    [sendPatch]
  );

  const dataSource: DataSourceMode = state?.data_source ?? "demo";
  const activeEnv =
    dataSource === "live" && state?.live_preview
      ? state.live_preview
      : state?.demo_env ?? {
          rain_mm_h: 0,
          rain_forecast_6h_mm: 4,
          tide_m: 1.15,
          tide_trend: "falling" as const,
          timestamp: 0,
        };

  const vs = state?.virtual_sensor ?? {
    sensor_wet: false,
    wet_duration_s: 0,
    power_loss: false,
    time_scale: 10,
  };

  const updateEnv = (patch: Partial<EnvironmentData>, immediate = false) => {
    const nextDemoEnv: EnvironmentData = {
      ...activeEnv,
      ...patch,
      timestamp: Math.floor(Date.now() / 1000),
    };
    const shouldFlood =
      nextDemoEnv.tide_m >= 1.72 ||
      (nextDemoEnv.tide_m >= 1.68 && nextDemoEnv.rain_mm_h >= 55);
    const shouldRecede =
      nextDemoEnv.tide_m < 1.65 && nextDemoEnv.rain_mm_h < 50;

    let nextSensorPatch: Partial<VirtualSensorData> | undefined;
    if (shouldFlood && !vs.sensor_wet) {
      nextSensorPatch = {
        sensor_wet: true,
        wet_duration_s: Math.max(vs.wet_duration_s, 45),
      };
    } else if (shouldRecede && vs.sensor_wet && !mopActive) {
      nextSensorPatch = { sensor_wet: false, wet_duration_s: 0 };
    }

    const nextVs: VirtualSensorData = nextSensorPatch
      ? { ...vs, ...nextSensorPatch }
      : vs;

    setState((prev) => ({
      data_source: "demo",
      demo_env: nextDemoEnv,
      virtual_sensor: nextVs,
      pending_commands: prev?.pending_commands ?? [],
      telemetry: prev?.telemetry ?? null,
      event_log: prev?.event_log ?? [],
      device_online: prev?.device_online,
      live_preview: prev?.live_preview,
    }));

    if (!virtualEspEnabled) {
      schedulePatch(
        {
          data_source: "demo",
          demo_env: nextDemoEnv,
          ...(nextSensorPatch ? { virtual_sensor: nextVs } : {}),
        },
        immediate
      );
    }
  };

  const updateSensor = (patch: Partial<VirtualSensorData>, immediate = false) => {
    const nextVs: VirtualSensorData = { ...vs, ...patch };
    setState((prev) => ({
      data_source: prev?.data_source ?? "demo",
      demo_env: prev?.demo_env ?? activeEnv,
      virtual_sensor: nextVs,
      pending_commands: prev?.pending_commands ?? [],
      telemetry: prev?.telemetry ?? null,
      event_log: prev?.event_log ?? [],
      device_online: prev?.device_online,
      live_preview: prev?.live_preview,
    }));
    if (!virtualEspEnabled) {
      schedulePatch({ virtual_sensor: nextVs }, immediate);
    }
  };

  const computedVirtualTel = useMemo(() => {
    if (!virtualEspEnabled) return null;
    return evaluateDorisState({
      device_id: "doris-station-virtual",
      environment: activeEnv,
      virtual_sensor: vs,
      test_mode: espTestMode,
      real_sensor_wet: false,
      real_wet_duration_s: 0,
      real_power_outage: false,
      mop_active: mopActive,
      muted,
      lamp_docked: true,
      battery_pct: state?.telemetry?.battery_pct ?? 94,
      uptime_s: state?.telemetry?.uptime_s ?? 100,
    });
  }, [
    virtualEspEnabled,
    activeEnv,
    vs,
    espTestMode,
    mopActive,
    muted,
    state?.telemetry?.battery_pct,
    state?.telemetry?.uptime_s,
  ]);

  useEffect(() => {
    if (!virtualEspEnabled || !computedVirtualTel) return;
    if (lastVirtualLevelRef.current === null) {
      lastVirtualLevelRef.current = computedVirtualTel.alert_level;
      return;
    }
    if (lastVirtualLevelRef.current !== computedVirtualTel.alert_level) {
      lastVirtualLevelRef.current = computedVirtualTel.alert_level;
      setVirtualLogs((prev) =>
        [
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            timestamp: Date.now(),
            alert_level: computedVirtualTel.alert_level,
            ai_flood_prob: computedVirtualTel.ai_flood_prob,
            message: `Mức ${computedVirtualTel.alert_level} — ${computedVirtualTel.reason}`,
            source: "virtual-esp32" as const,
          },
          ...prev,
        ].slice(0, 30)
      );
    }
  }, [virtualEspEnabled, computedVirtualTel]);

  const envPreview = useMemo<DeviceEnvResponse>(
    () => ({
      environment: activeEnv,
      virtual_sensor: vs,
      pending_commands: state?.pending_commands ?? [],
    }),
    [activeEnv, vs, state?.pending_commands]
  );

  const visibleLogs = virtualEspEnabled
    ? virtualLogs
    : (state?.event_log ?? []);

  const tel = virtualEspEnabled ? computedVirtualTel : state?.telemetry;
  const currentLevel: AlertLevel = tel?.alert_level ?? 0;
  const badge = ALERT_BADGE[currentLevel];
  const isRealHardwareOnline =
    Boolean(state?.device_online) && tel?.source === "hardware";
  const effectiveTestMode = virtualEspEnabled
    ? espTestMode
    : Boolean(tel?.test_mode);
  const effectiveMuted = virtualEspEnabled
    ? muted
    : (pendingHardwareMute ?? Boolean(tel?.muted));

  useEffect(() => {
    if (
      !virtualEspEnabled &&
      pendingHardwareMute !== null &&
      tel?.muted === pendingHardwareMute
    ) {
      if (muteSyncTimerRef.current !== null) {
        clearTimeout(muteSyncTimerRef.current);
        muteSyncTimerRef.current = null;
      }
      setPendingHardwareMute(null);
    }
  }, [virtualEspEnabled, pendingHardwareMute, tel?.muted]);

  const clearPendingHardwareMute = useCallback(() => {
    if (muteSyncTimerRef.current !== null) {
      clearTimeout(muteSyncTimerRef.current);
      muteSyncTimerRef.current = null;
    }
    setPendingHardwareMute(null);
  }, []);

  const setHardwareMuteOptimistic = useCallback((nextMuted: boolean) => {
    setPendingHardwareMute(nextMuted);
    if (muteSyncTimerRef.current !== null) {
      clearTimeout(muteSyncTimerRef.current);
    }
    muteSyncTimerRef.current = setTimeout(() => {
      muteSyncTimerRef.current = null;
      setPendingHardwareMute(null);
    }, 12000);
  }, []);

  const applyMute = useCallback(
    (nextMuted: boolean) => {
      if (virtualEspEnabled) {
        setMuted(nextMuted);
        return;
      }
      setHardwareMuteOptimistic(nextMuted);
      sendImmediateAction({
        command: { action: nextMuted ? "mute" : "unmute" },
      });
    },
    [virtualEspEnabled, setHardwareMuteOptimistic, sendImmediateAction]
  );

  return (
    <div className="min-h-screen bg-white text-slate-900">
      {/* Top Bar */}
      <header className="border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200/80 bg-[#FAF8F2] p-1 shadow-xs">
              <img
                src="/doris-logo.png"
                alt="Logo DORIS"
                width={36}
                height={36}
                className="h-9 w-9 object-contain"
              />
            </div>
            <div>
              <h1 className="flex items-center gap-2 text-base font-bold tracking-wide text-[#0D1A38]">
                <img
                  src="/doris-wordmark.png"
                  alt="DORIS"
                  width={77}
                  height={18}
                  className="h-[18px] w-auto object-contain"
                />
                <span className="font-semibold text-slate-500">
                  · Interactive 3D Demo &amp; Unified API
                </span>
              </h1>
              <p className="text-xs text-slate-500">
                Click trực tiếp vào từng thành phần 3D để chỉnh thông số thế giới thực
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Data Source Toggle */}
            <div className="flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => {
                  setState((prev) => ({ ...prev, data_source: "demo" }));
                  if (!virtualEspEnabled) {
                    sendImmediateAction({ data_source: "demo" });
                  }
                }}
                className={`rounded-md px-3 py-1.5 font-medium transition ${
                  dataSource === "demo"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Giả lập (Demo)
              </button>
              <button
                type="button"
                onClick={() => {
                  setState((prev) => ({ ...prev, data_source: "live" }));
                  if (virtualEspEnabled) {
                    void fetchLivePreviewOnly();
                  } else {
                    sendImmediateAction({ data_source: "live" });
                  }
                }}
                className={`rounded-md px-3 py-1.5 font-medium transition ${
                  dataSource === "live"
                    ? "bg-emerald-600 text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Thời tiết thật (Open-Meteo)
              </button>
            </div>

            {/* Virtual ESP32 Toggle */}
            <button
              type="button"
              onClick={() => {
                if (debounceTimerRef.current !== null) {
                  clearTimeout(debounceTimerRef.current);
                  debounceTimerRef.current = null;
                }
                pendingPayloadRef.current = null;
                mutationSeqRef.current += 1;
                clearPendingHardwareMute();
                setVirtualEspEnabled((v) => !v);
              }}
              className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                virtualEspEnabled
                  ? "border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100"
                  : "border-slate-200 bg-white text-slate-500 hover:text-slate-700"
              }`}
            >
              <Cpu className="h-3.5 w-3.5" />
              ESP32 Ảo: {virtualEspEnabled ? "BẬT" : "TẮT"}
            </button>

            {/* Mute / Unmute Audio Toggle */}
            <button
              type="button"
              aria-pressed={effectiveMuted}
              title={
                effectiveMuted
                  ? "Âm thanh đang tắt — bấm để bật lại loa & còi"
                  : "Bấm để tắt âm thanh loa & còi"
              }
              onClick={() => applyMute(!effectiveMuted)}
              className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                effectiveMuted
                  ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                  : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
              }`}
            >
              {effectiveMuted ? (
                <VolumeX className="h-3.5 w-3.5 text-amber-600" />
              ) : (
                <Volume2 className="h-3.5 w-3.5 text-sky-600" />
              )}
              {effectiveMuted ? "Âm thanh: TẮT" : "Âm thanh: BẬT"}
            </button>

            {/* Hardware Online Badge */}
            <div
              className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium ${
                isRealHardwareOnline
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : virtualEspEnabled
                    ? "border-sky-200 bg-sky-50 text-sky-700"
                    : "border-slate-200 bg-slate-100 text-slate-500"
              }`}
            >
              {isRealHardwareOnline || virtualEspEnabled ? (
                <Wifi className="h-3.5 w-3.5" />
              ) : (
                <WifiOff className="h-3.5 w-3.5" />
              )}
              {isRealHardwareOnline
                ? "Phần cứng thật Online"
                : virtualEspEnabled
                  ? "ESP32 Ảo đang chạy"
                  : "Chờ thiết bị"}
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto grid max-w-7xl grid-cols-1 gap-4 p-4 lg:grid-cols-12">
        {/* Left: 3D Scene + Presets */}
        <section className="flex flex-col gap-3 lg:col-span-8">
          {/* Status HUD */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5">
            <div className="flex items-center gap-3">
              <span
                className={`rounded-full border px-3 py-1 text-xs font-semibold ${badge.color}`}
              >
                {badge.title}
              </span>
              <span
                className={
                  effectiveMuted
                    ? "text-xs font-medium text-amber-700"
                    : "text-xs text-slate-600"
                }
              >
                {effectiveMuted
                  ? "Đang tắt tiếng (Loa & còi im lặng)"
                  : badge.voice}
              </span>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <span className="text-sky-700">
                AI Local:{" "}
                <strong>{Math.round((tel?.ai_flood_prob ?? 0) * 100)}%</strong>
              </span>
              <span className="text-slate-300">|</span>
              <span
                className={
                  tel?.test_mode ? "text-amber-700 font-medium" : "text-slate-500"
                }
              >
                Test Mode trên đèn: {tel?.test_mode ? "ON" : "OFF"}
              </span>
            </div>
          </div>

          {/* 3D Canvas */}
          <div className="h-[460px] w-full">
            <DorisScene3D
              rainMmH={activeEnv.rain_mm_h}
              tideM={activeEnv.tide_m}
              sensorWet={effectiveTestMode ? vs.sensor_wet : Boolean(tel?.real_sensor_wet)}
              powerOutage={Boolean(tel?.power_outage ?? vs.power_loss)}
              alertLevel={currentLevel}
              lampDocked={tel?.lamp_docked ?? true}
              selectedPart={selectedPart}
              onSelectPart={setSelectedPart}
            />
          </div>

          {/* 5 Quick Presets */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-600">
                Kịch bản nhanh
              </span>
              <button
                type="button"
                onClick={() => {
                  setMopActive(false);
                  setMuted(false);
                  clearPendingHardwareMute();
                  setVirtualLogs([]);
                  lastVirtualLevelRef.current = 0;
                  setState((prev) => ({
                    ...createLocalDefaultState(),
                    live_preview: prev.live_preview,
                  }));
                  if (!virtualEspEnabled) {
                    sendImmediateAction({ reset: true });
                  }
                }}
                className="flex items-center gap-1 rounded-md px-2 py-0.5 text-xs text-slate-500 hover:bg-slate-200/70 hover:text-slate-800"
              >
                <RotateCcw className="h-3 w-3" /> Reset
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {DEMO_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.description}
                  onClick={() => {
                    setMopActive(Boolean(preset.activate_mop));
                    setState((prev) => ({
                      data_source: "demo",
                      demo_env: {
                        ...preset.demo_env,
                        timestamp: Math.floor(Date.now() / 1000),
                      },
                      virtual_sensor: { ...preset.virtual_sensor },
                      pending_commands: prev?.pending_commands ?? [],
                      telemetry: prev?.telemetry ?? null,
                      event_log: prev?.event_log ?? [],
                      device_online: prev?.device_online,
                      live_preview: prev?.live_preview,
                    }));
                    if (!virtualEspEnabled) {
                      sendImmediateAction({ preset_id: preset.id });
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50"
                >
                  <span className={`h-2 w-2 shrink-0 rounded-full ${preset.badgeColor}`} />
                  <span>{preset.label}</span>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Right: Inspector Sidebar */}
        <aside className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs lg:col-span-4">
          {/* Tabs */}
          <div className="flex rounded-lg border border-slate-200 bg-slate-100 p-1 text-xs">
            {(
              [
                ["controls", "Thông số 3D"],
                ["api", "API JSON"],
                ["logs", "Nhật ký"],
              ] as const
            ).map(([tab, label]) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`flex-1 rounded-md py-1.5 font-medium transition ${
                  activeTab === tab
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {activeTab === "controls" && (
            <div className="flex flex-col gap-4">
              {selectedPart === "sky" && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                    <CloudRain className="h-4 w-4 text-sky-600" /> Bầu trời &amp; Mây mưa
                  </div>
                  <label className="block space-y-1 text-xs text-slate-700">
                    <div className="flex justify-between">
                      <span>Lượng mưa hiện tại</span>
                      <span className="font-mono font-medium text-sky-700">
                        {activeEnv.rain_mm_h} mm/h
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={activeEnv.rain_mm_h}
                      onChange={(e) =>
                        updateEnv({ rain_mm_h: Number(e.target.value) })
                      }
                      className="w-full accent-sky-600"
                    />
                  </label>
                  <label className="block space-y-1 text-xs text-slate-700">
                    <div className="flex justify-between">
                      <span>Dự báo mưa 6 giờ tới</span>
                      <span className="font-mono font-medium text-sky-700">
                        {activeEnv.rain_forecast_6h_mm} mm
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={120}
                      step={1}
                      value={activeEnv.rain_forecast_6h_mm}
                      onChange={(e) =>
                        updateEnv({
                          rain_forecast_6h_mm: Number(e.target.value),
                        })
                      }
                      className="w-full accent-sky-600"
                    />
                  </label>
                </div>
              )}

              {selectedPart === "water" && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                    <Waves className="h-4 w-4 text-sky-600" /> Mực triều trạm Phú An
                  </div>
                  <label className="block space-y-1 text-xs text-slate-700">
                    <div className="flex justify-between">
                      <span>Mực triều</span>
                      <span className="font-mono font-medium text-sky-700">
                        {activeEnv.tide_m.toFixed(2)} m
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.8}
                      max={1.9}
                      step={0.01}
                      value={activeEnv.tide_m}
                      onChange={(e) =>
                        updateEnv({ tide_m: Number(e.target.value) })
                      }
                      className="w-full accent-sky-600"
                    />
                  </label>
                  <div className="space-y-1 text-xs text-slate-700">
                    <span>Xu hướng triều (x4)</span>
                    <div className="grid grid-cols-2 gap-2">
                      {(["rising", "falling"] as const).map((trend) => (
                        <button
                          key={trend}
                          type="button"
                          onClick={() => updateEnv({ tide_trend: trend }, true)}
                          className={`rounded-lg border py-2 font-medium ${
                            activeEnv.tide_trend === trend
                              ? "border-sky-500 bg-sky-50 text-sky-700"
                              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                          }`}
                        >
                          {trend === "rising" ? "Đang lên (1)" : "Đang rút (0)"}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {selectedPart === "sensor" && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                    <Droplets className="h-4 w-4 text-sky-600" /> DORIS Sensor (Chế độ Test)
                  </div>
                  <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                    <span>Trạng thái nước chạm đáy</span>
                    <button
                      type="button"
                      onClick={() =>
                        updateSensor(
                          {
                            sensor_wet: !vs.sensor_wet,
                            wet_duration_s: !vs.sensor_wet ? 45 : 0,
                          },
                          true
                        )
                      }
                      className={`rounded-md px-3 py-1 font-semibold ${
                        vs.sensor_wet
                          ? "bg-orange-500 text-white"
                          : "bg-emerald-600 text-white"
                      }`}
                    >
                      {vs.sensor_wet ? "ĐANG ƯỚT" : "KHÔ"}
                    </button>
                  </div>
                  <label className="block space-y-1 text-xs text-slate-700">
                    <div className="flex justify-between">
                      <span>Thời gian ướt liên tục</span>
                      <span className="font-mono font-medium text-sky-700">
                        {vs.wet_duration_s}s
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={700}
                      step={5}
                      value={vs.wet_duration_s}
                      onChange={(e) =>
                        updateSensor({
                          wet_duration_s: Number(e.target.value),
                          sensor_wet: Number(e.target.value) > 0,
                        })
                      }
                      className="w-full accent-orange-500"
                    />
                  </label>
                  <div className="space-y-1.5 text-xs text-slate-700">
                    <span>Hệ số tua nhanh (time_scale)</span>
                    <div className="grid grid-cols-3 gap-2">
                      {[1, 10, 60].map((scale) => (
                        <button
                          key={scale}
                          type="button"
                          onClick={() => updateSensor({ time_scale: scale }, true)}
                          className={`rounded-lg border py-1.5 font-mono font-semibold ${
                            vs.time_scale === scale
                              ? "border-sky-500 bg-sky-50 text-sky-700"
                              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                          }`}
                        >
                          {scale}x
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {selectedPart === "breaker" && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                    <Power className="h-4 w-4 text-sky-600" /> Nguồn điện lưới 220V
                  </div>
                  <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                    <span>Trạng thái điện lưới</span>
                    <button
                      type="button"
                      onClick={() =>
                        updateSensor({ power_loss: !vs.power_loss }, true)
                      }
                      className={`rounded-md px-3 py-1.5 font-semibold ${
                        vs.power_loss
                          ? "bg-red-500 text-white"
                          : "bg-emerald-600 text-white"
                      }`}
                    >
                      {vs.power_loss ? "MẤT ĐIỆN (PIN)" : "CÓ ĐIỆN"}
                    </button>
                  </div>
                  <p className="text-xs text-slate-500">
                    Station dùng nguồn 5V trực tiếp (không lắp UPS); chế độ giả
                    lập trên Web vẫn mô phỏng kịch bản mất điện, còn đèn pin rời
                    DORIS Lamp (pin + mạch tăng áp + LED trắng) đảm nhiệm chiếu
                    sáng dự phòng.
                  </p>
                </div>
              )}

              {selectedPart === "station" && (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                    <Lightbulb className="h-4 w-4 text-sky-600" /> Trạm đèn DORIS Station
                  </div>
                  <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                    <span>Chế độ Test trên đèn</span>
                    <button
                      type="button"
                      onClick={() => {
                        if (virtualEspEnabled) {
                          setEspTestMode((v) => !v);
                        } else {
                          sendImmediateAction({ command: { action: "test" } });
                        }
                      }}
                      className={`rounded-md px-3 py-1 font-semibold ${
                        effectiveTestMode
                          ? "bg-amber-500 text-white"
                          : "bg-slate-200 text-slate-700"
                      }`}
                    >
                      {effectiveTestMode ? "TEST = ON" : "TEST = OFF"}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => applyMute(!effectiveMuted)}
                      className={`flex items-center justify-center gap-1.5 rounded-lg border py-2 ${
                        effectiveMuted
                          ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                          : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                      }`}
                    >
                      {effectiveMuted ? (
                        <VolumeX className="h-3.5 w-3.5 text-amber-600" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5 text-sky-600" />
                      )}
                      {effectiveMuted ? "Bật lại tiếng" : "Tắt tiếng"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const nextMop = !mopActive;
                        setMopActive(nextMop);
                        if (!virtualEspEnabled) {
                          sendImmediateAction({
                            command: {
                              action: "mop_mode",
                              duration_min: nextMop ? 15 : 0,
                            },
                          });
                        }
                      }}
                      className={`flex items-center justify-center gap-1.5 rounded-lg border py-2 ${
                        mopActive
                          ? "border-teal-300 bg-teal-50 text-teal-700"
                          : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                      }`}
                    >
                      <Radio className="h-3.5 w-3.5" />
                      Lau nhà (15p)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (virtualEspEnabled) {
                          setMuted(true);
                        } else {
                          setHardwareMuteOptimistic(true);
                          sendImmediateAction({ command: { action: "false_alarm" } });
                        }
                      }}
                      className="flex items-center justify-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50/60 py-2 text-amber-800 hover:border-amber-300"
                    >
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Báo nhầm
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!virtualEspEnabled) {
                          sendImmediateAction({ command: { action: "reset_ai" } });
                        }
                      }}
                      className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white py-2 text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reset AI
                    </button>
                  </div>
                </div>
              )}

              {/* Always visible summary metrics */}
              <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-slate-800">
                  <Activity className="h-3.5 w-3.5 text-sky-600" /> Trạng thái
                  AI Local &amp; Nguồn
                </div>
                <div className="grid grid-cols-2 gap-y-1 text-slate-500">
                  <span>Xác suất ngập AI:</span>
                  <span className="text-right font-mono font-medium text-sky-700">
                    {Math.round((tel?.ai_flood_prob ?? 0) * 100)}%
                  </span>
                  <span>Nguồn trạm:</span>
                  <span className="text-right font-mono font-medium text-emerald-700">
                    {tel?.power_outage ? "Mất điện (giả lập)" : "5V trực tiếp"}
                  </span>
                  <span>Đèn pin rời:</span>
                  <span className="text-right font-medium text-slate-800">
                    {tel?.lamp_docked === false ? "Đang bật rời" : "Gắn trên trạm"}
                  </span>
                  <span>Âm thanh cảnh báo:</span>
                  <span
                    className={`text-right font-medium ${
                      effectiveMuted ? "text-amber-700" : "text-emerald-700"
                    }`}
                  >
                    {effectiveMuted ? "Đang tắt tiếng" : "Đang bật"}
                  </span>
                </div>
              </div>
            </div>
          )}

          {activeTab === "api" && (
            <div className="space-y-3 text-[11px]">
              <div>
                <div className="mb-1 font-semibold text-sky-700">
                  GET /api/device/env
                </div>
                <pre className="max-h-48 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-2.5 font-mono text-slate-700">
                  {JSON.stringify(envPreview, null, 2)}
                </pre>
              </div>
              <div>
                <div className="mb-1 font-semibold text-emerald-700">
                  POST /api/device/telemetry
                </div>
                <pre className="max-h-48 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-2.5 font-mono text-slate-700">
                  {JSON.stringify(tel, null, 2)}
                </pre>
              </div>
            </div>
          )}

          {activeTab === "logs" && (
            <div className="max-h-[380px] space-y-2 overflow-auto text-xs">
              {visibleLogs.length === 0 ? (
                <div className="flex items-center gap-2 text-slate-500">
                  <AlertTriangle className="h-4 w-4" /> Chưa có sự kiện chuyển
                  mức nào.
                </div>
              ) : (
                visibleLogs.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-lg border border-slate-200 bg-slate-50 p-2.5"
                  >
                    <div className="flex justify-between text-[11px] text-slate-500">
                      <span>{item.source}</span>
                      <span>
                        {new Date(item.timestamp).toLocaleTimeString("vi-VN")}
                      </span>
                    </div>
                    <div className="mt-1 font-medium text-slate-800">
                      {item.message}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </aside>
      </main>
    </div>
  );
}
