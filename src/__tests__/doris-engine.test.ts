import { describe, expect, it } from "vitest";
import { computeFloodProbability, evaluateDorisState } from "@/lib/doris-engine";
import type { EnvironmentData, VirtualSensorData } from "@/lib/types";

const dryEnv: EnvironmentData = {
  rain_mm_h: 0,
  rain_forecast_6h_mm: 2,
  tide_m: 1.1,
  tide_trend: "falling",
  timestamp: 1000,
};

const heavyEnv: EnvironmentData = {
  rain_mm_h: 65,
  rain_forecast_6h_mm: 85,
  tide_m: 1.72,
  tide_trend: "rising",
  timestamp: 1000,
};

const drySensor: VirtualSensorData = {
  sensor_wet: false,
  wet_duration_s: 0,
  power_loss: false,
  sensor_fault: false,
  time_scale: 10,
};

describe("DORIS Local AI & State Machine", () => {
  it("computes low flood probability for dry weather and low tide", () => {
    const prob = computeFloodProbability(dryEnv);
    expect(prob).toBeLessThan(0.3);
  });

  it("triggers Level 1 when AI predicts high flood risk", () => {
    const prob = computeFloodProbability(heavyEnv);
    expect(prob).toBeGreaterThanOrEqual(0.65);

    const res = evaluateDorisState({
      device_id: "test-01",
      environment: heavyEnv,
      virtual_sensor: drySensor,
      test_mode: true,
      real_sensor_wet: false,
      real_wet_duration_s: 0,
      real_power_outage: false,
      real_sensor_fault: false,
      mop_active: false,
      muted: false,
      lamp_docked: true,
      battery_pct: 95,
      uptime_s: 10,
    });
    expect(res.alert_level).toBe(1);
  });

  it("ignores virtual_sensor when test_mode is OFF", () => {
    const res = evaluateDorisState({
      device_id: "test-01",
      environment: dryEnv,
      virtual_sensor: {
        ...drySensor,
        sensor_wet: true,
        wet_duration_s: 100,
      },
      test_mode: false,
      real_sensor_wet: false,
      real_wet_duration_s: 0,
      real_power_outage: false,
      real_sensor_fault: false,
      mop_active: false,
      muted: false,
      lamp_docked: true,
      battery_pct: 95,
      uptime_s: 10,
    });
    expect(res.alert_level).toBe(0);
  });

  it("triggers Level 2 on virtual sensor wet >= 30s in test_mode, unless mop_active", () => {
    const wetSensor: VirtualSensorData = {
      ...drySensor,
      sensor_wet: true,
      wet_duration_s: 45,
    };

    const normal = evaluateDorisState({
      device_id: "test-01",
      environment: dryEnv,
      virtual_sensor: wetSensor,
      test_mode: true,
      real_sensor_wet: false,
      real_wet_duration_s: 0,
      real_power_outage: false,
      real_sensor_fault: false,
      mop_active: false,
      muted: false,
      lamp_docked: true,
      battery_pct: 95,
      uptime_s: 10,
    });
    expect(normal.alert_level).toBe(2);

    const mop = evaluateDorisState({
      device_id: "test-01",
      environment: dryEnv,
      virtual_sensor: wetSensor,
      test_mode: true,
      real_sensor_wet: false,
      real_wet_duration_s: 0,
      real_power_outage: false,
      real_sensor_fault: false,
      mop_active: true,
      muted: false,
      lamp_docked: true,
      battery_pct: 95,
      uptime_s: 10,
    });
    expect(mop.alert_level).toBe(0);
  });

  it("triggers Level 3 when wet >= 600s and forces unmuted + lamp undocked", () => {
    const res = evaluateDorisState({
      device_id: "test-01",
      environment: heavyEnv,
      virtual_sensor: {
        ...drySensor,
        sensor_wet: true,
        wet_duration_s: 650,
      },
      test_mode: true,
      real_sensor_wet: false,
      real_wet_duration_s: 0,
      real_power_outage: false,
      real_sensor_fault: false,
      mop_active: true,
      muted: true,
      lamp_docked: true,
      battery_pct: 95,
      uptime_s: 10,
    });
    expect(res.alert_level).toBe(3);
    expect(res.muted).toBe(false);
    expect(res.lamp_docked).toBe(false);
  });
});
