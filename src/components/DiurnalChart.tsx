import React, { useMemo, useState } from 'react';
import type { HourlyPoint, StationTelemetry } from '../types/airQuality.ts';

type MetricKey = 'aqi' | 'pm25' | 'pm10' | 'no2' | 'o3' | 'boundaryLayerHeightM';
type WindowMode = 'past' | 'forecast';

interface MetricConfig {
  key: MetricKey;
  label: string;
  unit: string;
}

const METRICS: MetricConfig[] = [
  { key: 'aqi', label: 'NAQI', unit: 'index' },
  { key: 'pm25', label: 'PM2.5', unit: 'µg/m³' },
  { key: 'pm10', label: 'PM10', unit: 'µg/m³' },
  { key: 'no2', label: 'NO₂', unit: 'µg/m³' },
  { key: 'o3', label: 'O₃', unit: 'µg/m³' },
  { key: 'boundaryLayerHeightM', label: 'BLH', unit: 'm' },
];

interface DiurnalChartProps {
  station: StationTelemetry;
  control: StationTelemetry;
  baselineLabel?: string;
}

export const DiurnalChart: React.FC<DiurnalChartProps> = ({
  station,
  control,
  baselineLabel,
}) => {
  const [metric, setMetric] = useState<MetricKey>('pm25');
  const [windowMode, setWindowMode] = useState<WindowMode>('past');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const isSameAsControl = station.station.id === control.station.id;
  const resolvedBaselineLabel =
    baselineLabel ?? (control.station.isAggregate ? '7-City Avg' : `${control.station.name} Control`);

  const metricMeta = METRICS.find((m) => m.key === metric) ?? METRICS[0];
  const primarySeries: HourlyPoint[] = windowMode === 'past' ? station.hourly24h : station.forecast24h;
  const controlSeries: HourlyPoint[] = windowMode === 'past' ? control.hourly24h : control.forecast24h;

  const width = 760;
  const height = 290;
  const pad = { top: 20, right: 20, bottom: 34, left: 50 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const { maxVal, minVal, primaryPoints, controlPoints } = useMemo(() => {
    const len = Math.max(primarySeries.length, 1);
    const allVals = [
      ...primarySeries.map((p) => Number(p[metric])),
      ...controlSeries.map((p) => Number(p[metric])),
    ];
    const rawMax = Math.max(...allVals, 10);
    const rawMin = Math.min(...allVals, 0);
    const upper = Math.ceil((rawMax * 1.12) / 10) * 10;
    const lower = Math.max(0, Math.floor((rawMin * 0.85) / 10) * 10);
    const span = Math.max(1, upper - lower);

    const toCoords = (series: HourlyPoint[]) =>
      series.map((pt, i) => {
        const x = pad.left + (len > 1 ? (i / (len - 1)) * plotW : plotW / 2);
        const val = Number(pt[metric]);
        const y = pad.top + plotH - ((val - lower) / span) * plotH;
        return { x, y, val, pt };
      });

    return {
      maxVal: upper,
      minVal: lower,
      primaryPoints: toCoords(primarySeries),
      controlPoints: toCoords(controlSeries),
    };
  }, [primarySeries, controlSeries, metric, plotW, plotH, pad.left, pad.top]);

  const buildPath = (pts: { x: number; y: number }[]) =>
    pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');

  const areaPath =
    primaryPoints.length > 1
      ? `${buildPath(primaryPoints)} L ${primaryPoints[primaryPoints.length - 1].x.toFixed(1)} ${(pad.top + plotH).toFixed(1)} L ${primaryPoints[0].x.toFixed(1)} ${(pad.top + plotH).toFixed(1)} Z`
      : '';

  const activeIdx =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < primaryPoints.length
      ? hoverIdx
      : primaryPoints.length - 1;
  const activePrimary = primaryPoints[activeIdx];
  const activeControl = controlPoints[activeIdx];

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (primaryPoints.length <= 1) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    const clamped = Math.max(pad.left, Math.min(pad.left + plotW, relX));
    const ratio = (clamped - pad.left) / plotW;
    const idx = Math.round(ratio * (primaryPoints.length - 1));
    setHoverIdx(idx);
  };

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => {
    const val = Math.round(minVal + (maxVal - minVal) * (1 - t));
    const y = pad.top + plotH * t;
    return { val, y };
  });

  const xTickIndices = primaryPoints
    .map((_, i) => i)
    .filter((i) => i === 0 || i === primaryPoints.length - 1 || i % 4 === 0);

  return (
    <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between h-full">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
        <div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Diurnal Trajectory vs. {resolvedBaselineLabel}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {windowMode === 'past' ? 'Trailing 24-hour hourly observations' : 'Next 24-hour atmospheric dispersion forecast'} · {metricMeta.label} ({metricMeta.unit})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setWindowMode('past')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                windowMode === 'past'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Past 24h
            </button>
            <button
              type="button"
              onClick={() => setWindowMode('forecast')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                windowMode === 'forecast'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Next 24h Forecast
            </button>
          </div>
        </div>
      </div>

      {/* Parameter switcher & live probe HUD */}
      <div className="flex flex-wrap items-center justify-between gap-3 py-3">
        <div className="flex flex-wrap items-center gap-1 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-lg">
          {METRICS.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => setMetric(m.key)}
              className={`px-2.5 py-1 text-xs font-mono font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                metric === m.key
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {activePrimary && (
          <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
            <span className="text-slate-500 dark:text-slate-400">
              {activePrimary.pt.hourLabel} IST
            </span>
            <span className="text-sky-700 dark:text-sky-400 font-semibold">
              {station.station.name}: {activePrimary.val} {metricMeta.unit}
            </span>
            {!isSameAsControl && activeControl && (
              <span className="text-slate-500 dark:text-slate-400">
                {control.station.isAggregate ? '7-City Avg' : control.station.name}: {activeControl.val} {metricMeta.unit}
              </span>
            )}
          </div>
        )}
      </div>

      {/* SVG Canvas */}
      <div className="relative w-full">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto cursor-crosshair select-none overflow-visible"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverIdx(null)}
          role="img"
          aria-label={`Diurnal ${metricMeta.label} comparison chart for ${station.station.name} and ${resolvedBaselineLabel}`}
        >
          <defs>
            <linearGradient id="primaryAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0284C7" stopOpacity="0.18" />
              <stop offset="100%" stopColor="#0284C7" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Horizontal Grid Lines */}
          {yTicks.map((tick, i) => (
            <g key={i}>
              <line
                x1={pad.left}
                x2={pad.left + plotW}
                y1={tick.y}
                y2={tick.y}
                className="stroke-slate-200 dark:stroke-slate-800"
                strokeWidth="1"
              />
              <text
                x={pad.left - 8}
                y={tick.y + 4}
                textAnchor="end"
                className="fill-slate-400 dark:fill-slate-500 font-mono text-[10px]"
              >
                {tick.val}
              </text>
            </g>
          ))}

          {/* X-axis ticks */}
          {xTickIndices.map((idx) => {
            const pt = primaryPoints[idx];
            if (!pt) return null;
            return (
              <text
                key={idx}
                x={pt.x}
                y={height - 8}
                textAnchor="middle"
                className="fill-slate-400 dark:fill-slate-500 font-mono text-[10px]"
              >
                {pt.pt.hourLabel}
              </text>
            );
          })}

          {/* Primary area fill */}
          {areaPath && <path d={areaPath} fill="url(#primaryAreaGrad)" />}

          {/* Control Baseline Curve (Dashed) */}
          {!isSameAsControl && controlPoints.length > 1 && (
            <path
              d={buildPath(controlPoints)}
              fill="none"
              stroke="#64748B"
              strokeWidth="1.75"
              strokeDasharray="5 4"
            />
          )}

          {/* Primary Station Curve (Solid) */}
          {primaryPoints.length > 1 && (
            <path
              d={buildPath(primaryPoints)}
              fill="none"
              stroke="#0284C7"
              strokeWidth="2.5"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}

          {/* Interactive Crosshair Probe */}
          {activePrimary && (
            <g>
              <line
                x1={activePrimary.x}
                x2={activePrimary.x}
                y1={pad.top}
                y2={pad.top + plotH}
                className="stroke-slate-300 dark:stroke-slate-700"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              {!isSameAsControl && activeControl && (
                <circle
                  cx={activeControl.x}
                  cy={activeControl.y}
                  r="4"
                  className="fill-slate-500 stroke-white dark:stroke-slate-900"
                  strokeWidth="1.5"
                />
              )}
              <circle
                cx={activePrimary.x}
                cy={activePrimary.y}
                r="5"
                className="fill-sky-600 stroke-white dark:stroke-slate-900"
                strokeWidth="2"
              />
            </g>
          )}
        </svg>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 mt-1 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
        <div className="flex items-center gap-5">
          <span className="inline-flex items-center gap-2">
            <span className="w-4 h-0.5 bg-sky-600 inline-block" />
            <span className="font-medium text-slate-700 dark:text-slate-300">{station.station.name}</span>
          </span>
          {!isSameAsControl && (
            <span className="inline-flex items-center gap-2">
              <span className="w-4 border-t-2 border-dashed border-slate-500 inline-block" />
              <span>{resolvedBaselineLabel}</span>
            </span>
          )}
        </div>
        <span className="font-mono">Hover plot to inspect hourly coordinates</span>
      </div>
    </div>
  );
};
