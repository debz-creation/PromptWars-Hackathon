import type { AirQualitySnapshot, NaqiCategory, StationTelemetry } from '../types/airQuality.ts';

export interface NaqiVisualSpec {
  glyph: string;
  label: NaqiCategory;
  textClass: string;
  surfaceClass: string;
  strokeHex: string;
  barClass: string;
}

export function getNaqiVisual(category: NaqiCategory): NaqiVisualSpec {
  switch (category) {
    case 'Good':
      return {
        glyph: '●',
        label: 'Good',
        textClass: 'text-emerald-700 dark:text-emerald-400',
        surfaceClass: 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60',
        strokeHex: '#059669',
        barClass: 'bg-emerald-600',
      };
    case 'Satisfactory':
      return {
        glyph: '●',
        label: 'Satisfactory',
        textClass: 'text-lime-700 dark:text-lime-400',
        surfaceClass: 'bg-lime-50/70 dark:bg-lime-950/30 border-lime-200 dark:border-lime-900/60',
        strokeHex: '#65A30D',
        barClass: 'bg-lime-600',
      };
    case 'Moderate':
      return {
        glyph: '▲',
        label: 'Moderate',
        textClass: 'text-amber-700 dark:text-amber-400',
        surfaceClass: 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/60',
        strokeHex: '#D97706',
        barClass: 'bg-amber-600',
      };
    case 'Poor':
      return {
        glyph: '▲',
        label: 'Poor',
        textClass: 'text-orange-700 dark:text-orange-400',
        surfaceClass: 'bg-orange-50/70 dark:bg-orange-950/30 border-orange-200 dark:border-orange-900/60',
        strokeHex: '#EA580C',
        barClass: 'bg-orange-600',
      };
    case 'Very Poor':
      return {
        glyph: '✖',
        label: 'Very Poor',
        textClass: 'text-rose-700 dark:text-rose-400',
        surfaceClass: 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/60',
        strokeHex: '#DC2626',
        barClass: 'bg-rose-600',
      };
    case 'Severe':
      return {
        glyph: '✖',
        label: 'Severe',
        textClass: 'text-red-800 dark:text-red-300',
        surfaceClass: 'bg-red-100/80 dark:bg-red-950/50 border-red-300 dark:border-red-900',
        strokeHex: '#991B1B',
        barClass: 'bg-red-700',
      };
  }
}

export function getRiskTextClass(risk: string): string {
  switch (risk) {
    case 'Low':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'Moderate':
      return 'text-amber-700 dark:text-amber-400';
    case 'Elevated':
      return 'text-orange-700 dark:text-orange-400';
    case 'High':
    case 'Critical':
      return 'text-rose-700 dark:text-rose-400';
    default:
      return 'text-slate-700 dark:text-slate-300';
  }
}

export function formatSigned(value: number, suffix = ''): string {
  const prefix = value > 0 ? '+' : '';
  return `${prefix}${value}${suffix}`;
}

export function formatObservedTime(iso: string): string {
  if (!iso) return '—';
  const [datePart, timePart] = iso.split('T');
  if (!timePart) return iso;
  return `${datePart} ${timePart.slice(0, 5)} IST`;
}

export function exportSnapshotCsv(snapshot: AirQualitySnapshot): void {
  const headers = [
    'Station',
    'Role',
    'Region',
    'Observed_IST',
    'NAQI',
    'Category',
    'Dominant_Pollutant',
    'PM2.5_ug_m3',
    'PM10_ug_m3',
    'NO2_ug_m3',
    'SO2_ug_m3',
    'O3_ug_m3',
    'CO_mg_m3',
    'Temp_C',
    'Humidity_Pct',
    'Wind_kmh',
    'Boundary_Layer_m',
    'Dispersion',
    'NAQI_Delta_vs_Roorkee_Control',
    'PM2.5_Delta_vs_Roorkee_Control',
  ];

  const rows = snapshot.stations.map((s: StationTelemetry) => [
    `"${s.station.name}"`,
    s.station.isControl ? 'Control Baseline' : s.station.role,
    `"${s.station.region}"`,
    s.observedAt,
    s.current.aqi,
    s.current.naqiCategory,
    s.current.dominantPollutant,
    s.current.pm25,
    s.current.pm10,
    s.current.no2,
    s.current.so2,
    s.current.o3,
    s.current.co,
    s.meteorology.temperatureC,
    s.meteorology.humidityPct,
    s.meteorology.windSpeedKmh,
    s.meteorology.boundaryLayerHeightM,
    s.meteorology.dispersionClass,
    s.vsControl.aqiDiff,
    s.vsControl.pm25Diff,
  ]);

  const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `vayuscope_telemetry_${snapshot.fetchedAt.slice(0, 16).replace(/[:T]/g, '-')}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
