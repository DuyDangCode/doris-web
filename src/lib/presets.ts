import type { EnvironmentData, VirtualSensorData } from "./types";

export interface DemoPreset {
  id: string;
  label: string;
  description: string;
  badgeColor: string;
  demo_env: Omit<EnvironmentData, "timestamp">;
  virtual_sensor: VirtualSensorData;
  activate_mop?: boolean;
}

export const DEMO_PRESETS: DemoPreset[] = [
  {
    id: "normal",
    label: "0 · Bình thường",
    description: "Trời khô ráo, triều thấp — Đèn ngủ vàng ấm",
    badgeColor: "bg-amber-400",
    demo_env: {
      rain_mm_h: 0,
      rain_forecast_6h_mm: 2,
      tide_m: 1.1,
      tide_trend: "falling",
    },
    virtual_sensor: {
      sensor_wet: false,
      wet_duration_s: 0,
      power_loss: false,
      sensor_fault: false,
      time_scale: 10,
    },
  },
  {
    id: "prepare",
    label: "1 · Chuẩn bị (AI)",
    description: "Mưa lớn + triều Phú An 1.68m đang lên → AI dự báo ngập",
    badgeColor: "bg-sky-500",
    demo_env: {
      rain_mm_h: 45,
      rain_forecast_6h_mm: 68,
      tide_m: 1.68,
      tide_trend: "rising",
    },
    virtual_sensor: {
      sensor_wet: false,
      wet_duration_s: 0,
      power_loss: false,
      sensor_fault: false,
      time_scale: 10,
    },
  },
  {
    id: "mop_false_alarm",
    label: "Lau nhà",
    description: "Cảm biến ướt nhẹ nhưng đang bật chế độ Lau nhà 15 phút",
    badgeColor: "bg-teal-500",
    demo_env: {
      rain_mm_h: 0,
      rain_forecast_6h_mm: 0,
      tide_m: 1.15,
      tide_trend: "falling",
    },
    virtual_sensor: {
      sensor_wet: true,
      wet_duration_s: 45,
      power_loss: false,
      sensor_fault: false,
      time_scale: 10,
    },
    activate_mop: true,
  },
  {
    id: "water_entry",
    label: "2 · Nước vào nhà",
    description: "Cảm biến ướt ≥ 30s → Cam dâng + bíp + giọng nói",
    badgeColor: "bg-orange-500",
    demo_env: {
      rain_mm_h: 55,
      rain_forecast_6h_mm: 75,
      tide_m: 1.7,
      tide_trend: "rising",
    },
    virtual_sensor: {
      sensor_wet: true,
      wet_duration_s: 45,
      power_loss: false,
      sensor_fault: false,
      time_scale: 10,
    },
  },
  {
    id: "flood_power_out",
    label: "3 · Ngập + Mất điện",
    description: "Ướt ≥ 10 phút + mất điện lưới → Đỏ nháy + còi + đèn pin",
    badgeColor: "bg-red-500",
    demo_env: {
      rain_mm_h: 82,
      rain_forecast_6h_mm: 95,
      tide_m: 1.78,
      tide_trend: "rising",
    },
    virtual_sensor: {
      sensor_wet: true,
      wet_duration_s: 650,
      power_loss: true,
      sensor_fault: false,
      time_scale: 10,
    },
  },
  {
    id: "sensor_fault",
    label: "Lỗi cảm biến",
    description: "Mất heartbeat / hỏng đầu dò → Trắng nháy chậm, không báo an toàn",
    badgeColor: "bg-slate-400",
    demo_env: {
      rain_mm_h: 10,
      rain_forecast_6h_mm: 15,
      tide_m: 1.35,
      tide_trend: "rising",
    },
    virtual_sensor: {
      sensor_wet: false,
      wet_duration_s: 0,
      power_loss: false,
      sensor_fault: true,
      time_scale: 10,
    },
  },
];
