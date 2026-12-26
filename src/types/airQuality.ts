export type CoreStationId =
  | 'kolkata'
  | 'delhi'
  | 'mumbai'
  | 'chennai'
  | 'bangalore'
  | 'hyderabad'
  | 'roorkee';

export type StationId = string;

export type BaselineMode = 'roorkee' | 'network_avg';

export type WorkspaceTab = 'overview' | 'forecast' | 'spatial' | 'analytics' | 'health';

export interface GeocodedLocation {
  id: string;
  name: string;
  region: string;
  country: string;
  latitude: number;
  longitude: number;
  elevationM: number;
  population?: number;
}

export interface CustomStationSpec {
  id: StationId;
  name: string;
  region: string;
  latitude: number;
  longitude: number;
  elevationM: number;
}

export type NaqiCategory =
  | 'Good'
  | 'Satisfactory'
  | 'Moderate'
  | 'Poor'
  | 'Very Poor'
  | 'Severe';

export type DominantPollutant = 'PM2.5' | 'PM10' | 'NO2' | 'SO2' | 'O3' | 'CO';

export type DispersionClass = 'Stagnant' | 'Restricted' | 'Moderate' | 'Favorable';

export type HealthProfileId =
  | 'general'
  | 'respiratory'
  | 'cardiac_elderly'
  | 'child_school'
  | 'outdoor_athlete';

export interface StationMeta {
  id: StationId;
  name: string;
  region: string;
  zoneLabel: string;
  role: 'urban' | 'industrial' | 'foothills' | 'control';
  isControl: boolean;
  isCustom?: boolean;
  isAggregate?: boolean;
  latitude: number;
  longitude: number;
  elevationM: number;
  monitoringContext: string;
}

export interface PollutantReadings {
  aqi: number;
  naqiCategory: NaqiCategory;
  dominantPollutant: DominantPollutant;
  pm25: number;
  pm10: number;
  no2: number;
  so2: number;
  o3: number;
  co: number; // mg/m3
  dust: number;
  usAqi: number;
}

export interface MeteorologyReadings {
  temperatureC: number;
  apparentTempC: number;
  humidityPct: number;
  windSpeedKmh: number;
  windDirectionDeg: number;
  windCompass: string;
  surfacePressureHpa: number;
  boundaryLayerHeightM: number;
  uvIndex: number;
  precipitationMm: number;
  dispersionClass: DispersionClass;
}

export interface HourlyPoint {
  time: string;
  hourLabel: string;
  aqi: number;
  pm25: number;
  pm10: number;
  no2: number;
  so2: number;
  o3: number;
  co: number;
  temperatureC: number;
  humidityPct: number;
  windSpeedKmh: number;
  boundaryLayerHeightM: number;
  precipitationMm?: number;
  surfacePressureHpa?: number;
}

export interface Forecast48hPoint {
  stepHour: number; // +1 .. +48
  time: string;
  hourLabel: string;
  dayLabel: string;
  shortLabel: string;
  aqi: number;
  aqiLower: number;
  aqiUpper: number;
  naqiCategory: NaqiCategory;
  dominantPollutant: DominantPollutant;
  camsAqi: number;
  camsPm25: number;
  pm25: number;
  pm25Lower: number;
  pm25Upper: number;
  pm10: number;
  no2: number;
  so2: number;
  o3: number;
  co: number;
  temperatureC: number;
  humidityPct: number;
  windSpeedKmh: number;
  boundaryLayerHeightM: number;
  precipitationMm: number;
  surfacePressureHpa: number;
  ventilationIndex: number; // wind(m/s) * BLH(m)
  dispersionClass: DispersionClass;
}

export interface ForecastDriverWeight {
  key: 'ventilation' | 'boundaryLayer' | 'windSpeed' | 'humidity' | 'temperature' | 'precipitation';
  label: string;
  unitHint: string;
  beta: number; // standardized effect on log(PM2.5)
  direction: 'Increases' | 'Reduces' | 'Neutral';
}

export interface ForecastBlockSummary {
  label: string;
  rangeText: string;
  avgAqi: number;
  maxAqi: number;
  avgPm25: number;
  avgWindKmh: number;
  avgBlhM: number;
  totalRainMm: number;
  dominantCategory: NaqiCategory;
}

export interface Forecast48hSummary {
  trendDirection: 'Improving' | 'Stable' | 'Deteriorating';
  netAqiChange: number;
  netPm25Change: number;
  peakAqi: number;
  peakAqiCategory: NaqiCategory;
  peakPm25: number;
  peakTimeLabel: string;
  minAqi: number;
  minTimeLabel: string;
  bestOutdoorWindow: string;
  bestWindowAvgAqi: number;
  inversionHoursCount: number;
  rainWashoutHoursCount: number;
  historicalTrendPctPerDay: number;
}

export interface ForecastBacktestPoint {
  time: string;
  hourLabel: string;
  observedAqi: number;
  rawModelAqi: number;
  correctedAqi: number;
  observedPm25: number;
  rawModelPm25: number;
  correctedPm25: number;
  residualAqi: number; // corrected - observed
}

export interface ForecastModelDiagnostics {
  modelName: string;
  trainingHours: number;
  backtestHours: number;
  backtestMaeAqi: number;
  rawBacktestMaeAqi: number;
  backtestRmsePm25: number;
  backtestBiasAqi: number;
  biasCorrectionAppliedPct: number;
  rSquaredPm25: number;
  backtestSeries: ForecastBacktestPoint[];
  drivers: ForecastDriverWeight[];
  // Exact feature scaling for client-side meteorology sensitivity exploration
  sensitivity: {
    interceptLogPm25: number;
    windMean: number;
    windStd: number;
    windWeight: number;
    blhMean: number;
    blhStd: number;
    blhWeight: number;
    ventMean: number;
    ventStd: number;
    ventWeight: number;
    rainWashoutCoef: number;
  };
}

export interface StationForecast48h {
  generatedAt: string;
  points: Forecast48hPoint[];
  blocks: ForecastBlockSummary[];
  summary: Forecast48hSummary;
  diagnostics: ForecastModelDiagnostics;
}

export interface StationComparisonDelta {
  aqiDiff: number;
  aqiRatio: number;
  pm25Diff: number;
  pm25Ratio: number;
  pm10Diff: number;
  no2Diff: number;
  so2Diff: number;
}

export interface WhoExceedances {
  pm25Multiple: number; // vs 15 ug/m3 (WHO 24h)
  pm10Multiple: number; // vs 45 ug/m3 (WHO 24h)
  no2Multiple: number;  // vs 25 ug/m3 (WHO 24h)
}

export interface HourlyTrendAnalysis {
  previousAqi: number;
  previousPm25: number;
  previousHourLabel: string;
  aqiChangePct: number;
  pm25ChangePct: number;
  isDeteriorating: boolean; // true when NAQI deteriorated > 20% vs previous hour
}

export interface DailyHistoryPoint {
  date: string;
  dayLabel: string;
  avgAqi: number;
  maxAqi: number;
  minAqi: number;
  avgPm25: number;
  maxPm25: number;
  avgPm10: number;
  avgWindKmh: number;
  avgBlhM: number;
}

export interface StationTelemetry {
  station: StationMeta;
  current: PollutantReadings;
  meteorology: MeteorologyReadings;
  deltas24h: {
    aqi: number;
    pm25: number;
    pm10: number;
    tempC: number;
  };
  hourlyTrend: HourlyTrendAnalysis;
  vsControl: StationComparisonDelta;
  hourly24h: HourlyPoint[];
  forecast24h: HourlyPoint[];
  forecast48h: StationForecast48h;
  history7d: DailyHistoryPoint[];
  whoExceedances: WhoExceedances;
  observedAt: string;
}

export interface MonitoringAlert {
  id: string;
  stationId: StationId;
  stationName: string;
  severity: 'Advisory' | 'Warning' | 'Critical';
  category?: 'threshold' | 'inversion' | 'divergence' | 'trend';
  title: string;
  detail: string;
  metric: string;
  observedAt: string;
}

export interface AirQualitySnapshot {
  fetchedAt: string;
  source: string;
  controlStationId: StationId;
  stations: StationTelemetry[];
  networkAverage: StationTelemetry;
  anomalies: MonitoringAlert[];
}

export interface HealthAdvisoryResponse {
  stationId: StationId;
  stationName: string;
  profileId: HealthProfileId;
  profileLabel: string;
  generatedAt: string;
  riskLevel: 'Low' | 'Moderate' | 'Elevated' | 'High' | 'Critical';
  summary: string;
  atmosphericDiagnosis: string;
  bestOutdoorWindow: string;
  maskAndFiltration: string;
  indoorVentilation: string;
  controlComparisonNote: string;
  actionItems: string[];
}

export interface AssistantChatMessage {
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
}

export type StreamStatus = 'connecting' | 'live' | 'reconnecting' | 'paused' | 'error';

export interface TelemetryStreamMeta {
  sequence: number;
  intervalMs: number;
  lastSyncedAt: string;
  nextSyncAt: string;
  connectedClients: number;
  triggeredBy: 'init' | 'schedule' | 'manual';
}

export interface TelemetryStreamEventPayload {
  snapshot: AirQualitySnapshot;
  meta: TelemetryStreamMeta;
  newAlerts?: MonitoringAlert[];
}

export interface TelemetryHeartbeatPayload {
  meta: TelemetryStreamMeta;
  serverTime: string;
}

