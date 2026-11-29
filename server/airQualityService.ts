import type {
  AirQualitySnapshot,
  DailyHistoryPoint,
  DispersionClass,
  DominantPollutant,
  HourlyPoint,
  MeteorologyReadings,
  MonitoringAlert,
  NaqiCategory,
  PollutantReadings,
  StationId,
  StationMeta,
  StationTelemetry,
} from '../src/types/airQuality.ts';

export const STATIONS: StationMeta[] = [
  {
    id: 'kolkata',
    name: 'Kolkata',
    region: 'West Bengal',
    zoneLabel: 'Gangetic Delta Urban Core',
    role: 'urban',
    isControl: false,
    latitude: 22.5726,
    longitude: 88.3639,
    elevationM: 9,
    monitoringContext:
      'High-density coastal-delta metropolis subject to vehicular exhaust, port logistics, and winter nocturnal inversions.',
  },
  {
    id: 'delhi',
    name: 'Delhi',
    region: 'NCT Delhi',
    zoneLabel: 'Indo-Gangetic Basin Metro',
    role: 'urban',
    isControl: false,
    latitude: 28.6139,
    longitude: 77.209,
    elevationM: 216,
    monitoringContext:
      'Landlocked basin megacity experiencing severe seasonal boundary-layer trapping, transport emissions, and regional dust.',
  },
  {
    id: 'mumbai',
    name: 'Mumbai',
    region: 'Maharashtra',
    zoneLabel: 'Arabian Sea Coastal Megacity',
    role: 'urban',
    isControl: false,
    latitude: 19.076,
    longitude: 72.8777,
    elevationM: 14,
    monitoringContext:
      'Coastal financial metropolis governed by sea-breeze recirculation, construction particulates, and dense arterial traffic.',
  },
  {
    id: 'chennai',
    name: 'Chennai',
    region: 'Tamil Nadu',
    zoneLabel: 'Coromandel Coastal Metro',
    role: 'urban',
    isControl: false,
    latitude: 13.0827,
    longitude: 80.2707,
    elevationM: 6,
    monitoringContext:
      'Bay of Bengal coastal hub influenced by maritime winds, port-industrial corridors, and humid aerosol growth.',
  },
  {
    id: 'bangalore',
    name: 'Bangalore',
    region: 'Karnataka',
    zoneLabel: 'Deccan Plateau Urban Hub',
    role: 'urban',
    isControl: false,
    latitude: 12.9716,
    longitude: 77.5946,
    elevationM: 920,
    monitoringContext:
      'High-elevation plateau metro characterized by rapid nocturnal cooling, urban traffic corridors, and resuspended road dust.',
  },
  {
    id: 'hyderabad',
    name: 'Hyderabad',
    region: 'Telangana',
    zoneLabel: 'Deccan Interior Basin',
    role: 'urban',
    isControl: false,
    latitude: 17.385,
    longitude: 78.4867,
    elevationM: 505,
    monitoringContext:
      'Semi-arid Deccan urban basin impacted by vehicular emissions, peri-urban industrial clusters, and seasonal dry dust.',
  },
  {
    id: 'roorkee',
    name: 'Roorkee',
    region: 'Uttarakhand',
    zoneLabel: 'Upper Ganga Foothills Baseline',
    role: 'control',
    isControl: true,
    latitude: 29.8543,
    longitude: 77.888,
    elevationM: 268,
    monitoringContext:
      'Sub-Himalayan institutional town along the Upper Ganga Canal designated as the comparative background control baseline.',
  },
];

interface Breakpoint {
  cLow: number;
  cHigh: number;
  iLow: number;
  iHigh: number;
}

// Official CPCB India National Air Quality Index (NAQI) Breakpoints
const PM25_BP: Breakpoint[] = [
  { cLow: 0, cHigh: 30, iLow: 0, iHigh: 50 },
  { cLow: 30.1, cHigh: 60, iLow: 51, iHigh: 100 },
  { cLow: 60.1, cHigh: 90, iLow: 101, iHigh: 200 },
  { cLow: 90.1, cHigh: 120, iLow: 201, iHigh: 300 },
  { cLow: 120.1, cHigh: 250, iLow: 301, iHigh: 400 },
  { cLow: 250.1, cHigh: 500, iLow: 401, iHigh: 500 },
];

const PM10_BP: Breakpoint[] = [
  { cLow: 0, cHigh: 50, iLow: 0, iHigh: 50 },
  { cLow: 50.1, cHigh: 100, iLow: 51, iHigh: 100 },
  { cLow: 100.1, cHigh: 250, iLow: 101, iHigh: 200 },
  { cLow: 250.1, cHigh: 350, iLow: 201, iHigh: 300 },
  { cLow: 350.1, cHigh: 430, iLow: 301, iHigh: 400 },
  { cLow: 430.1, cHigh: 700, iLow: 401, iHigh: 500 },
];

const NO2_BP: Breakpoint[] = [
  { cLow: 0, cHigh: 40, iLow: 0, iHigh: 50 },
  { cLow: 40.1, cHigh: 80, iLow: 51, iHigh: 100 },
  { cLow: 80.1, cHigh: 180, iLow: 101, iHigh: 200 },
  { cLow: 180.1, cHigh: 280, iLow: 201, iHigh: 300 },
  { cLow: 280.1, cHigh: 400, iLow: 301, iHigh: 400 },
  { cLow: 400.1, cHigh: 800, iLow: 401, iHigh: 500 },
];

const SO2_BP: Breakpoint[] = [
  { cLow: 0, cHigh: 40, iLow: 0, iHigh: 50 },
  { cLow: 40.1, cHigh: 80, iLow: 51, iHigh: 100 },
  { cLow: 80.1, cHigh: 380, iLow: 101, iHigh: 200 },
  { cLow: 380.1, cHigh: 800, iLow: 201, iHigh: 300 },
  { cLow: 800.1, cHigh: 1600, iLow: 301, iHigh: 400 },
  { cLow: 1600.1, cHigh: 2400, iLow: 401, iHigh: 500 },
];

const O3_BP: Breakpoint[] = [
  { cLow: 0, cHigh: 50, iLow: 0, iHigh: 50 },
  { cLow: 50.1, cHigh: 100, iLow: 51, iHigh: 100 },
  { cLow: 100.1, cHigh: 168, iLow: 101, iHigh: 200 },
  { cLow: 168.1, cHigh: 208, iLow: 201, iHigh: 300 },
  { cLow: 208.1, cHigh: 748, iLow: 301, iHigh: 400 },
  { cLow: 748.1, cHigh: 1000, iLow: 401, iHigh: 500 },
];

const CO_BP: Breakpoint[] = [
  { cLow: 0, cHigh: 1.0, iLow: 0, iHigh: 50 },
  { cLow: 1.01, cHigh: 2.0, iLow: 51, iHigh: 100 },
  { cLow: 2.01, cHigh: 10.0, iLow: 101, iHigh: 200 },
  { cLow: 10.01, cHigh: 17.0, iLow: 201, iHigh: 300 },
  { cLow: 17.01, cHigh: 34.0, iLow: 301, iHigh: 400 },
  { cLow: 34.01, cHigh: 60.0, iLow: 401, iHigh: 500 },
];

function calcSubIndex(value: number, bps: Breakpoint[]): number {
  const safeVal = Math.max(0, value);
  for (const bp of bps) {
    if (safeVal <= bp.cHigh) {
      const ratio = (safeVal - bp.cLow) / Math.max(0.0001, bp.cHigh - bp.cLow);
      return Math.round(bp.iLow + ratio * (bp.iHigh - bp.iLow));
    }
  }
  return 500;
}

export function getNaqiCategory(aqi: number): NaqiCategory {
  if (aqi <= 50) return 'Good';
  if (aqi <= 100) return 'Satisfactory';
  if (aqi <= 200) return 'Moderate';
  if (aqi <= 300) return 'Poor';
  if (aqi <= 400) return 'Very Poor';
  return 'Severe';
}

function computeNaqi(
  pm25: number,
  pm10: number,
  no2: number,
  so2: number,
  o3: number,
  coMg: number
): { aqi: number; category: NaqiCategory; dominant: DominantPollutant } {
  const subIndices: { key: DominantPollutant; val: number }[] = [
    { key: 'PM2.5', val: calcSubIndex(pm25, PM25_BP) },
    { key: 'PM10', val: calcSubIndex(pm10, PM10_BP) },
    { key: 'NO2', val: calcSubIndex(no2, NO2_BP) },
    { key: 'SO2', val: calcSubIndex(so2, SO2_BP) },
    { key: 'O3', val: calcSubIndex(o3, O3_BP) },
    { key: 'CO', val: calcSubIndex(coMg, CO_BP) },
  ];

  let dominant = subIndices[0];
  for (const entry of subIndices) {
    if (entry.val > dominant.val) {
      dominant = entry;
    }
  }

  return {
    aqi: Math.min(500, Math.max(0, dominant.val)),
    category: getNaqiCategory(dominant.val),
    dominant: dominant.key,
  };
}

function degToCompass(deg: number): string {
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return dirs[Math.round(((deg % 360) / 22.5)) % 16];
}

function classifyDispersion(windSpeedKmh: number, boundaryLayerM: number): DispersionClass {
  if (windSpeedKmh < 6 && boundaryLayerM < 350) return 'Stagnant';
  if (windSpeedKmh < 10 || boundaryLayerM < 550) return 'Restricted';
  if (windSpeedKmh >= 16 && boundaryLayerM >= 950) return 'Favorable';
  return 'Moderate';
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function formatHourLabel(isoTime: string): string {
  const parts = isoTime.split('T');
  return parts[1] ? parts[1].slice(0, 5) : isoTime;
}

interface OpenMeteoAirResponse {
  current?: {
    time: string;
    pm10?: number;
    pm2_5?: number;
    carbon_monoxide?: number;
    nitrogen_dioxide?: number;
    sulphur_dioxide?: number;
    ozone?: number;
    dust?: number;
    us_aqi?: number;
  };
  hourly?: {
    time: string[];
    pm10?: (number | null)[];
    pm2_5?: (number | null)[];
    carbon_monoxide?: (number | null)[];
    nitrogen_dioxide?: (number | null)[];
    sulphur_dioxide?: (number | null)[];
    ozone?: (number | null)[];
  };
}

interface OpenMeteoWeatherResponse {
  current?: {
    time: string;
    temperature_2m?: number;
    relative_humidity_2m?: number;
    apparent_temperature?: number;
    precipitation?: number;
    surface_pressure?: number;
    wind_speed_10m?: number;
    wind_direction_10m?: number;
  };
  hourly?: {
    time: string[];
    temperature_2m?: (number | null)[];
    relative_humidity_2m?: (number | null)[];
    wind_speed_10m?: (number | null)[];
    boundary_layer_height?: (number | null)[];
    uv_index?: (number | null)[];
  };
}

let cachedSnapshot: AirQualitySnapshot | null = null;
let cacheTimestamp = 0;
const CACHE_TTL_MS = 60 * 1000;

export async function getLiveAirQualitySnapshot(forceRefresh = false): Promise<AirQualitySnapshot> {
  const now = Date.now();
  if (!forceRefresh && cachedSnapshot && now - cacheTimestamp < CACHE_TTL_MS) {
    return cachedSnapshot;
  }

  const latitudes = STATIONS.map((s) => s.latitude).join(',');
  const longitudes = STATIONS.map((s) => s.longitude).join(',');

  const airUrl =
    `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${latitudes}&longitude=${longitudes}` +
    `&current=pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone,dust,us_aqi` +
    `&hourly=pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone` +
    `&timezone=Asia%2FKolkata&past_days=7&forecast_days=2`;

  const weatherUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${latitudes}&longitude=${longitudes}` +
    `&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,surface_pressure,wind_speed_10m,wind_direction_10m` +
    `&hourly=temperature_2m,relative_humidity_2m,wind_speed_10m,boundary_layer_height,uv_index` +
    `&timezone=Asia%2FKolkata&past_days=7&forecast_days=2`;

  const [airRes, weatherRes] = await Promise.all([
    fetch(airUrl, { signal: AbortSignal.timeout(12000) }),
    fetch(weatherUrl, { signal: AbortSignal.timeout(12000) }),
  ]);

  if (!airRes.ok) {
    throw new Error(`Air quality telemetry upstream failed (${airRes.status})`);
  }
  if (!weatherRes.ok) {
    throw new Error(`Meteorology telemetry upstream failed (${weatherRes.status})`);
  }

  const airRaw = (await airRes.json()) as OpenMeteoAirResponse | OpenMeteoAirResponse[];
  const weatherRaw = (await weatherRes.json()) as OpenMeteoWeatherResponse | OpenMeteoWeatherResponse[];

  const airList = Array.isArray(airRaw) ? airRaw : [airRaw];
  const weatherList = Array.isArray(weatherRaw) ? weatherRaw : [weatherRaw];

  if (airList.length !== STATIONS.length || weatherList.length !== STATIONS.length) {
    throw new Error('Telemetry array length mismatch from atmospheric service.');
  }

  const rawStations: StationTelemetry[] = STATIONS.map((station, idx) => {
    const air = airList[idx];
    const wx = weatherList[idx];

    const curAir = air.current ?? { time: new Date().toISOString() };
    const curWx = wx.current ?? { time: curAir.time };

    const pm25 = round1(curAir.pm2_5 ?? 0);
    const pm10 = round1(curAir.pm10 ?? 0);
    const no2 = round1(curAir.nitrogen_dioxide ?? 0);
    const so2 = round1(curAir.sulphur_dioxide ?? 0);
    const o3 = round1(curAir.ozone ?? 0);
    const coMg = round2((curAir.carbon_monoxide ?? 0) / 1000);
    const dust = round1(curAir.dust ?? 0);
    const usAqi = Math.round(curAir.us_aqi ?? 0);

    const naqi = computeNaqi(pm25, pm10, no2, so2, o3, coMg);

    const hourlyTimes = air.hourly?.time ?? [];
    const currentHourPrefix = (curAir.time || '').slice(0, 13);
    let currentIdx = hourlyTimes.findIndex((t) => t.startsWith(currentHourPrefix));
    if (currentIdx === -1) {
      currentIdx = Math.min(24, Math.max(0, hourlyTimes.length - 1));
    }

    const buildHourlyPoint = (i: number): HourlyPoint => {
      const hPm25 = round1(air.hourly?.pm2_5?.[i] ?? pm25);
      const hPm10 = round1(air.hourly?.pm10?.[i] ?? pm10);
      const hNo2 = round1(air.hourly?.nitrogen_dioxide?.[i] ?? no2);
      const hSo2 = round1(air.hourly?.sulphur_dioxide?.[i] ?? so2);
      const hO3 = round1(air.hourly?.ozone?.[i] ?? o3);
      const hCo = round2((air.hourly?.carbon_monoxide?.[i] ?? coMg * 1000) / 1000);
      const hNaqi = computeNaqi(hPm25, hPm10, hNo2, hSo2, hO3, hCo);
      const hTime = hourlyTimes[i] ?? curAir.time;

      return {
        time: hTime,
        hourLabel: formatHourLabel(hTime),
        aqi: hNaqi.aqi,
        pm25: hPm25,
        pm10: hPm10,
        no2: hNo2,
        so2: hSo2,
        o3: hO3,
        co: hCo,
        temperatureC: round1(wx.hourly?.temperature_2m?.[i] ?? curWx.temperature_2m ?? 0),
        humidityPct: Math.round(wx.hourly?.relative_humidity_2m?.[i] ?? curWx.relative_humidity_2m ?? 0),
        windSpeedKmh: round1(wx.hourly?.wind_speed_10m?.[i] ?? curWx.wind_speed_10m ?? 0),
        boundaryLayerHeightM: Math.round(wx.hourly?.boundary_layer_height?.[i] ?? 500),
      };
    };

    const startPast = Math.max(0, currentIdx - 23);
    const hourly24h: HourlyPoint[] = [];
    for (let i = startPast; i <= currentIdx && i < hourlyTimes.length; i++) {
      hourly24h.push(buildHourlyPoint(i));
    }

    const forecast24h: HourlyPoint[] = [];
    for (let i = currentIdx + 1; i <= currentIdx + 24 && i < hourlyTimes.length; i++) {
      forecast24h.push(buildHourlyPoint(i));
    }

    // Aggregate 7 trailing days (up to currentIdx inclusive)
    const dailyBuckets = new Map<string, HourlyPoint[]>();
    for (let i = 0; i <= currentIdx && i < hourlyTimes.length; i++) {
      const pt = buildHourlyPoint(i);
      const dateStr = pt.time.slice(0, 10);
      const bucket = dailyBuckets.get(dateStr) ?? [];
      bucket.push(pt);
      dailyBuckets.set(dateStr, bucket);
    }
    const sortedDates = Array.from(dailyBuckets.keys()).sort().slice(-7);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const currentDateStr = (curAir.time || '').slice(0, 10);
    const history7d: DailyHistoryPoint[] = sortedDates.map((dateStr) => {
      const pts = dailyBuckets.get(dateStr) ?? [];
      const count = Math.max(1, pts.length);
      const avgAqi = Math.round(pts.reduce((s, p) => s + p.aqi, 0) / count);
      const maxAqi = Math.max(...pts.map((p) => p.aqi));
      const minAqi = Math.min(...pts.map((p) => p.aqi));
      const avgPm25 = round1(pts.reduce((s, p) => s + p.pm25, 0) / count);
      const maxPm25 = round1(Math.max(...pts.map((p) => p.pm25)));
      const avgPm10 = round1(pts.reduce((s, p) => s + p.pm10, 0) / count);
      const avgWindKmh = round1(pts.reduce((s, p) => s + p.windSpeedKmh, 0) / count);
      const avgBlhM = Math.round(pts.reduce((s, p) => s + p.boundaryLayerHeightM, 0) / count);

      let dayLabel = dateStr.slice(5);
      const parts = dateStr.split('-');
      if (parts.length === 3) {
        const mIdx = Number(parts[1]) - 1;
        const dayNum = Number(parts[2]);
        dayLabel = dateStr === currentDateStr ? 'Today' : `${months[mIdx] ?? parts[1]} ${dayNum}`;
      }

      return {
        date: dateStr,
        dayLabel,
        avgAqi,
        maxAqi,
        minAqi,
        avgPm25,
        maxPm25,
        avgPm10,
        avgWindKmh,
        avgBlhM,
      };
    });

    const currentBlh = Math.round(wx.hourly?.boundary_layer_height?.[currentIdx] ?? 500);
    const currentUv = round1(wx.hourly?.uv_index?.[currentIdx] ?? 0);
    const windSpeed = round1(curWx.wind_speed_10m ?? 0);
    const windDeg = Math.round(curWx.wind_direction_10m ?? 0);

    const meteorology: MeteorologyReadings = {
      temperatureC: round1(curWx.temperature_2m ?? 0),
      apparentTempC: round1(curWx.apparent_temperature ?? 0),
      humidityPct: Math.round(curWx.relative_humidity_2m ?? 0),
      windSpeedKmh: windSpeed,
      windDirectionDeg: windDeg,
      windCompass: degToCompass(windDeg),
      surfacePressureHpa: round1(curWx.surface_pressure ?? 1013),
      boundaryLayerHeightM: currentBlh,
      uvIndex: currentUv,
      precipitationMm: round1(curWx.precipitation ?? 0),
      dispersionClass: classifyDispersion(windSpeed, currentBlh),
    };

    const current: PollutantReadings = {
      aqi: naqi.aqi,
      naqiCategory: naqi.category,
      dominantPollutant: naqi.dominant,
      pm25,
      pm10,
      no2,
      so2,
      o3,
      co: coMg,
      dust,
      usAqi,
    };

    const earliest = hourly24h[0] ?? buildHourlyPoint(currentIdx);
    const prevHour =
      hourly24h.length >= 2
        ? hourly24h[hourly24h.length - 2]
        : earliest;
    const aqiChangePct =
      prevHour.aqi > 0 ? round1(((current.aqi - prevHour.aqi) / prevHour.aqi) * 100) : 0;
    const pm25ChangePct =
      prevHour.pm25 > 0 ? round1(((current.pm25 - prevHour.pm25) / prevHour.pm25) * 100) : 0;

    return {
      station,
      current,
      meteorology,
      deltas24h: {
        aqi: current.aqi - earliest.aqi,
        pm25: round1(current.pm25 - earliest.pm25),
        pm10: round1(current.pm10 - earliest.pm10),
        tempC: round1(meteorology.temperatureC - earliest.temperatureC),
      },
      hourlyTrend: {
        previousAqi: prevHour.aqi,
        previousPm25: prevHour.pm25,
        previousHourLabel: prevHour.hourLabel,
        aqiChangePct,
        pm25ChangePct,
        isDeteriorating: aqiChangePct > 20,
      },
      vsControl: {
        aqiDiff: 0,
        aqiRatio: 1,
        pm25Diff: 0,
        pm25Ratio: 1,
        pm10Diff: 0,
        no2Diff: 0,
        so2Diff: 0,
      },
      hourly24h,
      forecast24h,
      history7d,
      whoExceedances: {
        pm25Multiple: round1(pm25 / 15),
        pm10Multiple: round1(pm10 / 45),
        no2Multiple: round1(no2 / 25),
      },
      observedAt: curAir.time,
    };
  });

  const control = rawStations.find((s) => s.station.id === 'roorkee') ?? rawStations[rawStations.length - 1];

  const stations = rawStations.map((st) => ({
    ...st,
    vsControl: {
      aqiDiff: st.current.aqi - control.current.aqi,
      aqiRatio: round2(st.current.aqi / Math.max(1, control.current.aqi)),
      pm25Diff: round1(st.current.pm25 - control.current.pm25),
      pm25Ratio: round2(st.current.pm25 / Math.max(0.5, control.current.pm25)),
      pm10Diff: round1(st.current.pm10 - control.current.pm10),
      no2Diff: round1(st.current.no2 - control.current.no2),
      so2Diff: round1(st.current.so2 - control.current.so2),
    },
  }));

  const trendAlerts: MonitoringAlert[] = [];
  const otherAlerts: MonitoringAlert[] = [];

  for (const st of stations) {
    if (st.hourlyTrend.isDeteriorating) {
      trendAlerts.push({
        id: `${st.station.id}-trend-deterioration`,
        stationId: st.station.id,
        stationName: st.station.name,
        severity: st.hourlyTrend.aqiChangePct >= 35 ? 'Critical' : 'Warning',
        category: 'trend',
        title: `${st.station.name} air quality deteriorated +${st.hourlyTrend.aqiChangePct}% in 1h`,
        detail: `NAQI rose from ${st.hourlyTrend.previousAqi} (${st.hourlyTrend.previousHourLabel} IST) to ${st.current.aqi}; PM2.5 ${st.hourlyTrend.pm25ChangePct >= 0 ? '+' : ''}${st.hourlyTrend.pm25ChangePct}%.`,
        metric: `+${st.hourlyTrend.aqiChangePct}% / 1h`,
        observedAt: st.observedAt,
      });
    }

    if (st.current.aqi >= 301) {
      otherAlerts.push({
        id: `${st.station.id}-naqi-severe`,
        stationId: st.station.id,
        stationName: st.station.name,
        severity: 'Critical',
        category: 'threshold',
        title: `${st.station.name} reached ${st.current.naqiCategory} NAQI (${st.current.aqi})`,
        detail: `Dominant pollutant ${st.current.dominantPollutant}; PM2.5 is ${st.whoExceedances.pm25Multiple}x WHO 24h guideline.`,
        metric: `NAQI ${st.current.aqi}`,
        observedAt: st.observedAt,
      });
    } else if (st.current.aqi >= 201) {
      otherAlerts.push({
        id: `${st.station.id}-naqi-poor`,
        stationId: st.station.id,
        stationName: st.station.name,
        severity: 'Warning',
        category: 'threshold',
        title: `${st.station.name} air quality in ${st.current.naqiCategory} band`,
        detail: `PM2.5 at ${st.current.pm25} µg/m³ (${st.vsControl.pm25Diff >= 0 ? '+' : ''}${st.vsControl.pm25Diff} µg/m³ vs Roorkee control).`,
        metric: `PM2.5 ${st.current.pm25} µg/m³`,
        observedAt: st.observedAt,
      });
    }

    if (st.meteorology.dispersionClass === 'Stagnant' && !st.station.isControl) {
      otherAlerts.push({
        id: `${st.station.id}-inversion`,
        stationId: st.station.id,
        stationName: st.station.name,
        severity: 'Advisory',
        category: 'inversion',
        title: `Shallow boundary layer inversion in ${st.station.name}`,
        detail: `Mixing height compressed to ${st.meteorology.boundaryLayerHeightM} m with ${st.meteorology.windSpeedKmh} km/h wind, trapping surface particulates.`,
        metric: `BLH ${st.meteorology.boundaryLayerHeightM} m`,
        observedAt: st.observedAt,
      });
    }

    if (!st.station.isControl && st.vsControl.aqiRatio >= 1.5 && st.current.aqi > 100) {
      otherAlerts.push({
        id: `${st.station.id}-control-divergence`,
        stationId: st.station.id,
        stationName: st.station.name,
        severity: 'Advisory',
        category: 'divergence',
        title: `${st.station.name} exceeds Roorkee control by ${st.vsControl.aqiRatio}x`,
        detail: `NAQI differential of +${st.vsControl.aqiDiff} points relative to Roorkee control baseline (${control.current.aqi}).`,
        metric: `+${st.vsControl.aqiDiff} vs Control`,
        observedAt: st.observedAt,
      });
    }
  }

  const anomalies: MonitoringAlert[] = [...trendAlerts, ...otherAlerts].slice(0, 12);

  const snapshot: AirQualitySnapshot = {
    fetchedAt: new Date().toISOString(),
    source: 'Open-Meteo CAMS / ERA5 Live Atmospheric Telemetry & CPCB NAQI Engine',
    controlStationId: 'roorkee',
    stations,
    anomalies,
  };

  cachedSnapshot = snapshot;
  cacheTimestamp = now;
  return snapshot;
}
