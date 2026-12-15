import type {
  AlertLevel,
  DeviceTelemetry,
  EnvironmentData,
  VirtualSensorData,
} from "./types";

/**
 * Base Logistic Regression chạy cục bộ trên ESP32:
 * z = w0 + w1*x1 + w2*x2 + w3*x3 + w4*x4
 */
export function computeFloodProbability(env: EnvironmentData): number {
  const x1 = Math.min(Math.max(env.rain_mm_h / 80, 0), 1);
  const x2 = Math.min(Math.max(env.rain_forecast_6h_mm / 100, 0), 1);
  const x3 = Math.min(Math.max((env.tide_m - 1.0) / 0.85, 0), 1);
  const x4 = env.tide_trend === "rising" ? 1 : 0;

  const w0 = -2.3;
  const w1 = 2.1;
  const w2 = 1.6;
  const w3 = 2.4;
  const w4 = 0.65;

  const z = w0 + w1 * x1 + w2 * x2 + w3 * x3 + w4 * x4;
  const prob = 1 / (1 + Math.exp(-z));
  return Number(prob.toFixed(2));
}

export interface EvaluateInput {
  device_id: string;
  environment: EnvironmentData;
  virtual_sensor: VirtualSensorData;
  test_mode: boolean;
  real_sensor_wet: boolean;
  real_wet_duration_s: number;
  real_power_outage: boolean;
  real_sensor_fault: boolean;
  mop_active: boolean;
  muted: boolean;
  lamp_docked: boolean;
  battery_pct: number;
  uptime_s: number;
}

/**
 * Mô phỏng chính xác State Machine trên ESP32:
 * - Nếu test_mode = false: chỉ đọc cảm biến thật.
 * - Nếu test_mode = true: đọc cảm biến giả lập từ Web API.
 */
export function evaluateDorisState(input: EvaluateInput): DeviceTelemetry {
  const aiProb = computeFloodProbability(input.environment);

  const sensorWet = input.test_mode
    ? input.virtual_sensor.sensor_wet
    : input.real_sensor_wet;

  const wetDuration = input.test_mode
    ? input.virtual_sensor.wet_duration_s
    : input.real_wet_duration_s;

  const powerOutage = input.test_mode
    ? input.virtual_sensor.power_loss
    : input.real_power_outage;

  const sensorFault = input.test_mode
    ? input.virtual_sensor.sensor_fault
    : input.real_sensor_fault;

  let alertLevel: AlertLevel = 0;
  let reason = "Môi trường an toàn, đèn ngủ vàng ấm";

  if (sensorFault) {
    alertLevel = 0;
    reason = "Lỗi cảm biến — Trắng nháy chậm (không báo an toàn)";
  } else if (sensorWet && wetDuration >= 600) {
    alertLevel = 3;
    reason = "Nước dâng (ướt >= 10 phút) — Đỏ nháy + còi hú + rọi sàn";
  } else if (sensorWet && wetDuration >= 30) {
    if (input.mop_active) {
      alertLevel = aiProb >= 0.65 ? 1 : 0;
      reason = "Đang bật chế độ Lau nhà (tạm ẩn Mức 2 trong 15 phút)";
    } else {
      alertLevel = 2;
      reason = "Nước đang vào nhà (ướt >= 30 giây) — Cam dâng + bíp";
    }
  } else if (aiProb >= 0.65) {
    alertLevel = 1;
    reason = `AI Local dự báo nguy cơ ngập (${Math.round(aiProb * 100)}%) — Xanh dương`;
  }

  return {
    device_id: input.device_id,
    alert_level: alertLevel,
    ai_flood_prob: aiProb,
    test_mode: input.test_mode,
    power_outage: powerOutage,
    sensor_fault: sensorFault,
    mop_active: input.mop_active,
    muted: alertLevel === 3 ? false : input.muted,
    lamp_docked: powerOutage || alertLevel === 3 ? false : input.lamp_docked,
    battery_pct: input.battery_pct,
    real_sensor_wet: input.real_sensor_wet,
    uptime_s: input.uptime_s,
    reason,
  };
}
