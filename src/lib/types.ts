export type DataSourceMode = "live" | "demo";
export type TideTrend = "rising" | "falling";
export type AlertLevel = 0 | 1 | 2 | 3;

export type Selectable3DPart =
  | "sky"
  | "water"
  | "sensor"
  | "breaker"
  | "station";

export interface EnvironmentData {
  rain_mm_h: number;
  rain_forecast_6h_mm: number;
  tide_m: number;
  tide_trend: TideTrend;
  timestamp: number;
}

export interface VirtualSensorData {
  sensor_wet: boolean;
  wet_duration_s: number;
  power_loss: boolean;
  sensor_fault: boolean;
  time_scale: number;
}

export type DeviceCommandAction =
  | "mute"
  | "unmute"
  | "mop_mode"
  | "false_alarm"
  | "test"
  | "reset_ai"
  | "set_config";

export interface DeviceCommand {
  action: DeviceCommandAction;
  duration_min?: number;
  brightness?: number;
  volume?: number;
  created_at: number;
}

export interface DeviceEnvResponse {
  environment: EnvironmentData;
  virtual_sensor: VirtualSensorData;
  pending_commands: DeviceCommand[];
}

export interface DeviceTelemetry {
  device_id: string;
  alert_level: AlertLevel;
  ai_flood_prob: number;
  test_mode: boolean;
  power_outage: boolean;
  sensor_fault: boolean;
  mop_active: boolean;
  muted: boolean;
  lamp_docked: boolean;
  battery_pct: number;
  real_sensor_wet: boolean;
  uptime_s: number;
  reason: string;
  source?: "hardware" | "virtual-esp32" | "web";
  updated_at?: number;
}

export interface EventLogItem {
  id: string;
  timestamp: number;
  alert_level: AlertLevel;
  ai_flood_prob: number;
  message: string;
  source: "hardware" | "virtual-esp32" | "web";
}

export interface DemoState {
  data_source: DataSourceMode;
  demo_env: EnvironmentData;
  virtual_sensor: VirtualSensorData;
  pending_commands: DeviceCommand[];
  telemetry: DeviceTelemetry | null;
  event_log: EventLogItem[];
}
