"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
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

export default function DashboardClient() {
  const [state, setState] = useState<ApiDemoStateResponse | null>(null);
  const [selectedPart, setSelectedPart] = useState<Selectable3DPart>("sky");
  const [virtualEspEnabled, setVirtualEspEnabled] = useState(true);
  const [espTestMode, setEspTestMode] = useState(true);
  const [mopActive, setMopActive] = useState(false);
  const [muted, setMuted] = useState(false);
  const [lastEnvJson, setLastEnvJson] = useState<DeviceEnvResponse | null>(null);
  const [activeTab, setActiveTab] = useState<"controls" | "api" | "logs">(
    "controls"
  );

  const fetchState = useCallback(async () => {
    try {
      const res = await fetch("/api/demo/state", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as ApiDemoStateResponse;
      setState(data);
      if (data.device_online && data.telemetry?.source === "hardware") {
        setVirtualEspEnabled(false);
      }
    } catch {
      // Ignore transient polling error
    }
  }, []);

  useEffect(() => {
    fetchState();
    const timer = setInterval(fetchState, 1500);
    return () => clearInterval(timer);
  }, [fetchState]);

  // Virtual ESP32 Hardware-in-the-Loop loop
  useEffect(() => {
    if (!virtualEspEnabled) return;

    let uptime = 100;
    const tick = async () => {
      try {
        const envRes = await fetch("/api/device/env?virtual=1", { cache: "no-store" });
        if (!envRes.ok) return;
        const envData = (await envRes.json()) as DeviceEnvResponse;
        setLastEnvJson(envData);

        let nextMop = mopActive;
        let nextMuted = muted;
        let nextTest = espTestMode;

        for (const cmd of envData.pending_commands) {
          if (cmd.action === "mop_mode") {
            nextMop = (cmd.duration_min ?? 15) > 0;
          }
          if (cmd.action === "mute") nextMuted = true;
          if (cmd.action === "unmute") nextMuted = false;
          if (cmd.action === "false_alarm") nextMuted = true;
          if (cmd.action === "test") nextTest = !nextTest;
        }
        if (nextMop !== mopActive) setMopActive(nextMop);
        if (nextMuted !== muted) setMuted(nextMuted);
        if (nextTest !== espTestMode) setEspTestMode(nextTest);

        uptime += 2;
        const telemetry = evaluateDorisState({
          device_id: "doris-station-virtual",
          environment: envData.environment,
          virtual_sensor: envData.virtual_sensor,
          test_mode: nextTest,
          real_sensor_wet: false,
          real_wet_duration_s: 0,
          real_power_outage: false,
          real_sensor_fault: false,
          mop_active: nextMop,
          muted: nextMuted,
          lamp_docked: true,
          battery_pct: 94,
          uptime_s: uptime,
        });

        await fetch("/api/device/telemetry", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...telemetry, source: "virtual-esp32" }),
        });
      } catch {
        // Ignore transient virtual loop error
      }
    };

    tick();
    const id = setInterval(tick, 1800);
    return () => clearInterval(id);
  }, [virtualEspEnabled, espTestMode, mopActive, muted]);

  const patchDemoState = async (payload: Record<string, unknown>) => {
    const res = await fetch("/api/demo/state", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      const updated = (await res.json()) as ApiDemoStateResponse;
      setState((prev) => (prev ? { ...prev, ...updated } : updated));
    }
  };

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
    sensor_fault: false,
    time_scale: 10,
  };

  const updateEnv = (patch: Partial<EnvironmentData>) => {
    const nextEnv = { ...activeEnv, ...patch };
    const shouldFlood =
      nextEnv.tide_m >= 1.72 ||
      (nextEnv.tide_m >= 1.68 && nextEnv.rain_mm_h >= 55);
    const shouldRecede = nextEnv.tide_m < 1.65 && nextEnv.rain_mm_h < 50;

    let nextSensorPatch: Partial<VirtualSensorData> | undefined;
    if (shouldFlood && !vs.sensor_wet) {
      nextSensorPatch = {
        sensor_wet: true,
        wet_duration_s: Math.max(vs.wet_duration_s, 45),
      };
    } else if (shouldRecede && vs.sensor_wet && !mopActive) {
      nextSensorPatch = { sensor_wet: false, wet_duration_s: 0 };
    }

    setState((prev) =>
      prev
        ? {
            ...prev,
            data_source: "demo",
            demo_env: { ...prev.demo_env, ...patch },
            ...(nextSensorPatch
              ? {
                  virtual_sensor: {
                    ...prev.virtual_sensor,
                    ...nextSensorPatch,
                  },
                }
              : {}),
          }
        : prev
    );

    patchDemoState({
      demo_env: patch,
      data_source: "demo",
      ...(nextSensorPatch ? { virtual_sensor: nextSensorPatch } : {}),
    });
  };

  const updateSensor = (patch: Partial<VirtualSensorData>) => {
    setState((prev) =>
      prev
        ? {
            ...prev,
            virtual_sensor: { ...prev.virtual_sensor, ...patch },
          }
        : prev
    );
    patchDemoState({ virtual_sensor: patch });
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
      real_sensor_fault: false,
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

  const tel = virtualEspEnabled ? computedVirtualTel : state?.telemetry;
  const currentLevel: AlertLevel = tel?.alert_level ?? 0;
  const badge = ALERT_BADGE[currentLevel];
  const isRealHardwareOnline =
    Boolean(state?.device_online) && tel?.source === "hardware";
  const effectiveTestMode = virtualEspEnabled
    ? espTestMode
    : Boolean(tel?.test_mode);

  return (
    <div className="min-h-screen bg-white text-slate-900">
      {/* Top Bar */}
      <header className="border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-sky-600 to-cyan-500 font-bold text-white shadow-sm">
              D
            </div>
            <div>
              <h1 className="text-base font-bold tracking-wide text-slate-900">
                DORIS · Interactive 3D Demo &amp; Unified API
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
                onClick={() => patchDemoState({ data_source: "demo" })}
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
                onClick={() => patchDemoState({ data_source: "live" })}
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
              onClick={() => setVirtualEspEnabled((v) => !v)}
              className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                virtualEspEnabled
                  ? "border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100"
                  : "border-slate-200 bg-white text-slate-500 hover:text-slate-700"
              }`}
            >
              <Cpu className="h-3.5 w-3.5" />
              ESP32 Ảo: {virtualEspEnabled ? "BẬT" : "TẮT"}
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
              {state?.device_online ? (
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
                {tel?.sensor_fault ? "Lỗi cảm biến" : badge.title}
              </span>
              <span className="text-xs text-slate-600">
                {tel?.sensor_fault
                  ? "Trắng nháy chậm — Mất tín hiệu / lỗi đầu dò"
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
              sensorFault={Boolean(tel?.sensor_fault ?? vs.sensor_fault)}
              alertLevel={currentLevel}
              lampDocked={tel?.lamp_docked ?? true}
              selectedPart={selectedPart}
              onSelectPart={setSelectedPart}
            />
          </div>

          {/* 6 Quick Presets */}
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
                  patchDemoState({ reset: true });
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
                    patchDemoState({ preset_id: preset.id });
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
                          onClick={() => updateEnv({ tide_trend: trend })}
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
                        updateSensor({
                          sensor_wet: !vs.sensor_wet,
                          wet_duration_s: !vs.sensor_wet ? 45 : 0,
                        })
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
                  <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                    <span>Giả lập lỗi cảm biến</span>
                    <button
                      type="button"
                      onClick={() =>
                        updateSensor({ sensor_fault: !vs.sensor_fault })
                      }
                      className={`rounded-md px-3 py-1 font-semibold ${
                        vs.sensor_fault
                          ? "bg-red-500 text-white"
                          : "bg-slate-200 text-slate-700"
                      }`}
                    >
                      {vs.sensor_fault ? "ĐANG LỖI" : "BÌNH THƯỜNG"}
                    </button>
                  </div>
                  <div className="space-y-1.5 text-xs text-slate-700">
                    <span>Hệ số tua nhanh (time_scale)</span>
                    <div className="grid grid-cols-3 gap-2">
                      {[1, 10, 60].map((scale) => (
                        <button
                          key={scale}
                          type="button"
                          onClick={() => updateSensor({ time_scale: scale })}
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
                        updateSensor({ power_loss: !vs.power_loss })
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
                          patchDemoState({ command: { action: "test" } });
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
                      onClick={() => {
                        setMuted((m) => !m);
                        patchDemoState({
                          command: { action: muted ? "unmute" : "mute" },
                        });
                      }}
                      className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white py-2 text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                    >
                      {muted ? (
                        <VolumeX className="h-3.5 w-3.5 text-amber-600" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5 text-sky-600" />
                      )}
                      {muted ? "Bật lại tiếng" : "Tắt tiếng"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const nextMop = !mopActive;
                        setMopActive(nextMop);
                        patchDemoState({
                          command: {
                            action: "mop_mode",
                            duration_min: nextMop ? 15 : 0,
                          },
                        });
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
                      onClick={() =>
                        patchDemoState({ command: { action: "false_alarm" } })
                      }
                      className="flex items-center justify-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50/60 py-2 text-amber-800 hover:border-amber-300"
                    >
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Báo nhầm
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        patchDemoState({ command: { action: "reset_ai" } })
                      }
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
                  {JSON.stringify(lastEnvJson, null, 2)}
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
              {(state?.event_log ?? []).length === 0 ? (
                <div className="flex items-center gap-2 text-slate-500">
                  <AlertTriangle className="h-4 w-4" /> Chưa có sự kiện chuyển
                  mức nào.
                </div>
              ) : (
                state?.event_log.map((item) => (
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
