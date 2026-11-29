export type StationId =
  | 'kolkata'
  | 'delhi'
  | 'mumbai'
  | 'chennai'
  | 'bangalore'
  | 'hyderabad'
  | 'roorkee';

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
