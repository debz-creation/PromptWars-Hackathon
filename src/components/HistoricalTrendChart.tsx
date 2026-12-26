import React, { useEffect, useMemo, useState } from 'react';
import type { StationId, StationTelemetry } from '../types/airQuality.ts';

type TrendMetric = 'aqi' | 'pm25';
type AggregationMode = 'avg' | 'max';

const CITY_COLORS: Record<StationId, { hex: string; dotClass: string }> = {
  kolkata: { hex: '#0284C7', dotClass: 'bg-sky-600' },
  delhi: { hex: '#DC2626', dotClass: 'bg-rose-600' },
  mumbai: { hex: '#D97706', dotClass: 'bg-amber-600' },
  chennai: { hex: '#059669', dotClass: 'bg-emerald-600' },
  bangalore: { hex: '#7C3AED', dotClass: 'bg-violet-600' },
  hyderabad: { hex: '#0D9488', dotClass: 'bg-teal-600' },
  roorkee: { hex: '#64748B', dotClass: 'bg-slate-500' },
};

const CUSTOM_PALETTE = [
  { hex: '#EC4899', dotClass: 'bg-pink-500' },
  { hex: '#F97316', dotClass: 'bg-orange-500' },
  { hex: '#6366F1', dotClass: 'bg-indigo-500' },
  { hex: '#14B8A6', dotClass: 'bg-teal-500' },
  { hex: '#8B5CF6', dotClass: 'bg-violet-500' },
];

function getCityColor(id: string): { hex: string; dotClass: string } {
  if (CITY_COLORS[id]) return CITY_COLORS[id];
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return CUSTOM_PALETTE[hash % CUSTOM_PALETTE.length];
}

interface HistoricalTrendChartProps {
  stations: StationTelemetry[];
  selectedStationId: StationId;
  controlStationId: StationId;
  baselineLabel?: string;
}

export const HistoricalTrendChart: React.FC<HistoricalTrendChartProps> = ({
  stations,
  selectedStationId,
  controlStationId,
  baselineLabel = 'Roorkee control',
}) => {
  const [metric, setMetric] = useState<TrendMetric>('aqi');
  const [aggMode, setAggMode] = useState<AggregationMode>('avg');
  const [activeIds, setActiveIds] = useState<StationId[]>(() => {
    const initial = new Set<StationId>([selectedStationId, controlStationId, 'delhi']);
    return Array.from(initial);
  });
  const [hoverDayIdx, setHoverDayIdx] = useState<number | null>(null);

  // Ensure newly selected station tab is always visible in comparison
  useEffect(() => {
    setActiveIds((prev) => (prev.includes(selectedStationId) ? prev : [...prev, selectedStationId]));
  }, [selectedStationId]);

  const toggleStation = (id: StationId) => {
    setActiveIds((prev) => {
      if (prev.includes(id)) {
        if (prev.length <= 1) return prev; // Keep at least 1 active series
        return prev.filter((item) => item !== id);
      }
      return [...prev, id];
    });
  };

  const activeStations = useMemo(
    () => stations.filter((s) => activeIds.includes(s.station.id)),
    [stations, activeIds]
  );

  const dayLabels = useMemo(() => {
    const ref = activeStations[0]?.history7d ?? stations[0]?.history7d ?? [];
    return ref.map((d) => d.dayLabel);
  }, [activeStations, stations]);

  const getValue = (st: StationTelemetry, dayIndex: number): number => {
    const pt = st.history7d[dayIndex];
    if (!pt) return 0;
    if (metric === 'aqi') {
      return aggMode === 'avg' ? pt.avgAqi : pt.maxAqi;
    }
    return aggMode === 'avg' ? pt.avgPm25 : pt.maxPm25;
  };

  const width = 960;
  const height = 300;
  const pad = { top: 24, right: 24, bottom: 36, left: 52 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const { minVal, maxVal, seriesCoords } = useMemo(() => {
    const numDays = Math.max(1, dayLabels.length);
    const allVals: number[] = [];
    for (const st of activeStations) {
      for (let i = 0; i < st.history7d.length; i++) {
        allVals.push(getValue(st, i));
      }
    }

    const rawMax = Math.max(...allVals, metric === 'aqi' ? 120 : 40);
    const rawMin = Math.min(...allVals, 0);
    const step = metric === 'aqi' ? 50 : 20;
    const upper = Math.ceil((rawMax * 1.12) / step) * step;
    const lower = Math.max(0, Math.floor((rawMin * 0.85) / step) * step);
    const span = Math.max(1, upper - lower);

    const coords = activeStations.map((st) => {
      const points = st.history7d.map((pt, i) => {
        const x = pad.left + (numDays > 1 ? (i / (numDays - 1)) * plotW : plotW / 2);
        const val = metric === 'aqi'
          ? aggMode === 'avg' ? pt.avgAqi : pt.maxAqi
          : aggMode === 'avg' ? pt.avgPm25 : pt.maxPm25;
        const y = pad.top + plotH - ((val - lower) / span) * plotH;
        return { x, y, val, pt };
      });
      return { station: st, points };
    });

    return { minVal: lower, maxVal: upper, seriesCoords: coords };
  }, [activeStations, dayLabels.length, metric, aggMode, plotW, plotH, pad.left, pad.top]);

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => ({
    val: Math.round(minVal + (maxVal - minVal) * (1 - t)),
    y: pad.top + plotH * t,
  }));

  const thresholdValue = metric === 'aqi' ? 200 : 60;
  const thresholdLabel = metric === 'aqi' ? 'CPCB Poor (200)' : 'CPCB 24h Limit (60 µg/m³)';
  const thresholdY =
    thresholdValue >= minVal && thresholdValue <= maxVal
      ? pad.top + plotH - ((thresholdValue - minVal) / Math.max(1, maxVal - minVal)) * plotH
      : null;

  const activeDayIdx =
    hoverDayIdx !== null && hoverDayIdx >= 0 && hoverDayIdx < dayLabels.length
      ? hoverDayIdx
      : Math.max(0, dayLabels.length - 1);

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (dayLabels.length <= 1) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    const clamped = Math.max(pad.left, Math.min(pad.left + plotW, relX));
    const ratio = (clamped - pad.left) / plotW;
    setHoverDayIdx(Math.round(ratio * (dayLabels.length - 1)));
  };

  const buildPath = (pts: { x: number; y: number }[]) =>
    pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');

  return (
    <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            7-Day Historical Comparative Trend
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Toggle cities below to compare trailing 7-day {metric === 'aqi' ? 'Indian NAQI' : 'PM2.5 (µg/m³)'} trajectories against {baselineLabel}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setMetric('aqi')}
              className={`px-3 py-1.5 text-xs font-mono font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                metric === 'aqi'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              NAQI
            </button>
            <button
              type="button"
              onClick={() => setMetric('pm25')}
              className={`px-3 py-1.5 text-xs font-mono font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                metric === 'pm25'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              PM2.5
            </button>
          </div>

          <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setAggMode('avg')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                aggMode === 'avg'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Daily Avg
            </button>
            <button
              type="button"
              onClick={() => setAggMode('max')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                aggMode === 'max'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Daily Peak
            </button>
          </div>
        </div>
      </div>

      {/* Multi-City Toggle Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 py-4 border-b border-slate-100 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-1.5">
          {stations.map((st) => {
            const isOn = activeIds.includes(st.station.id);
            const color = getCityColor(st.station.id);
            return (
              <button
                key={st.station.id}
                type="button"
                onClick={() => toggleStation(st.station.id)}
                className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  isOn
                    ? 'bg-slate-900 dark:bg-slate-100 border-slate-900 dark:border-slate-100 text-white dark:text-slate-900'
                    : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${isOn ? color.dotClass : 'bg-slate-400 dark:bg-slate-600'}`}
                  aria-hidden="true"
                />
                <span>
                  {st.station.name}
                  {st.station.isAggregate
                    ? ' · Baseline'
                    : st.station.isControl
                      ? ' · Control'
                      : st.station.isCustom
                        ? ' · Custom'
                        : ''}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() =>
              setActiveIds(
                Array.from(new Set<StationId>([selectedStationId, controlStationId]))
              )
            }
            className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 underline underline-offset-4 whitespace-nowrap shrink-0"
          >
            Focus + Control
          </button>
          <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
            /
          </span>
          <button
            type="button"
            onClick={() => setActiveIds(stations.map((s) => s.station.id))}
            className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 underline underline-offset-4 whitespace-nowrap shrink-0"
          >
            Compare All {stations.length}
          </button>
        </div>
      </div>

      {/* Hover Probe Readout */}
      <div className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
        <span className="text-slate-500 dark:text-slate-400">
          {dayLabels[activeDayIdx] ?? '—'} ({aggMode === 'avg' ? '24h Mean' : 'Daily Max'})
        </span>
        <div className="flex flex-wrap items-center gap-4">
          {seriesCoords.map(({ station, points }) => {
            const pt = points[activeDayIdx];
            const color = getCityColor(station.station.id).hex;
            return (
              <span key={station.station.id} className="inline-flex items-center gap-1.5">
                <span
                  className="w-2.5 h-0.5 inline-block"
                  style={{ backgroundColor: color }}
                />
                <span className="text-slate-700 dark:text-slate-200 font-medium">
                  {station.station.name}:
                </span>
                <span className="font-semibold text-slate-900 dark:text-slate-50">
                  {pt ? pt.val : '—'}
                  {metric === 'pm25' ? ' µg/m³' : ''}
                </span>
              </span>
            );
          })}
        </div>
      </div>

      {/* SVG Multi-City Chart */}
      <div className="w-full">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto cursor-crosshair select-none overflow-visible"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverDayIdx(null)}
          role="img"
          aria-label="7-day historical air quality comparison chart"
        >
          {/* Y-axis Grid */}
          {yTicks.map((tick, idx) => (
            <g key={idx}>
              <line
                x1={pad.left}
                x2={pad.left + plotW}
                y1={tick.y}
                y2={tick.y}
                className="stroke-slate-200 dark:stroke-slate-800"
                strokeWidth="1"
              />
              <text
                x={pad.left - 10}
                y={tick.y + 4}
                textAnchor="end"
                className="fill-slate-400 dark:fill-slate-500 font-mono text-[10px]"
              >
                {tick.val}
              </text>
            </g>
          ))}

          {/* CPCB Threshold Guide */}
          {thresholdY !== null && (
            <g>
              <line
                x1={pad.left}
                x2={pad.left + plotW}
                y1={thresholdY}
                y2={thresholdY}
                stroke="#EA580C"
                strokeOpacity="0.45"
                strokeWidth="1"
                strokeDasharray="4 4"
              />
              <text
                x={pad.left + plotW}
                y={thresholdY - 5}
                textAnchor="end"
                className="fill-orange-600 dark:fill-orange-400 font-mono text-[10px]"
              >
                {thresholdLabel}
              </text>
            </g>
          )}

          {/* X-axis Day Labels */}
          {dayLabels.map((lbl, i) => {
            const x =
              pad.left +
              (dayLabels.length > 1 ? (i / (dayLabels.length - 1)) * plotW : plotW / 2);
            return (
              <text
                key={lbl + i}
                x={x}
                y={height - 10}
                textAnchor="middle"
                className={`font-mono text-[11px] ${
                  i === activeDayIdx
                    ? 'fill-slate-900 dark:fill-slate-100 font-semibold'
                    : 'fill-slate-400 dark:fill-slate-500'
                }`}
              >
                {lbl}
              </text>
            );
          })}

          {/* Vertical Hover Crosshair */}
          {dayLabels.length > 0 && (
            <line
              x1={
                pad.left +
                (dayLabels.length > 1
                  ? (activeDayIdx / (dayLabels.length - 1)) * plotW
                  : plotW / 2)
              }
              x2={
                pad.left +
                (dayLabels.length > 1
                  ? (activeDayIdx / (dayLabels.length - 1)) * plotW
                  : plotW / 2)
              }
              y1={pad.top}
              y2={pad.top + plotH}
              className="stroke-slate-300 dark:stroke-slate-700"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
          )}

          {/* Multi-City Curves */}
          {seriesCoords.map(({ station, points }) => {
            const color = getCityColor(station.station.id).hex;
            const isBaseline =
              station.station.id === controlStationId || Boolean(station.station.isAggregate);
            const activePt = points[activeDayIdx];

            return (
              <g key={station.station.id}>
                <path
                  d={buildPath(points)}
                  fill="none"
                  stroke={color}
                  strokeWidth={isBaseline ? 2 : 2.25}
                  strokeDasharray={isBaseline ? '6 4' : undefined}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                {points.map((pt, idx) => (
                  <circle
                    key={idx}
                    cx={pt.x}
                    cy={pt.y}
                    r={idx === activeDayIdx ? 4.5 : 2.5}
                    fill={color}
                    className="stroke-white dark:stroke-slate-900"
                    strokeWidth="1.25"
                  />
                ))}
                {activePt && (
                  <circle
                    cx={activePt.x}
                    cy={activePt.y}
                    r="5.5"
                    fill="none"
                    stroke={color}
                    strokeWidth="1.5"
                    strokeOpacity="0.4"
                  />
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* 7-Day Comparative Summary Strip */}
      <div className="pt-4 mt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        {activeStations.map((st) => {
          const vals = st.history7d.map((_, i) => getValue(st, i));
          const mean7 =
            vals.length > 0
              ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10
              : 0;
          const peak7 = vals.length > 0 ? Math.max(...vals) : 0;
          const first = vals[0] ?? 0;
          const last = vals[vals.length - 1] ?? 0;
          const deltaPct = first > 0 ? Math.round(((last - first) / first) * 100) : 0;
          const color = getCityColor(st.station.id).hex;

          return (
            <div
              key={st.station.id}
              className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800"
            >
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: color }}
                />
                <span className="truncate">{st.station.name}</span>
              </div>
              <div className="mt-1 font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300">
                7d Mean: <span className="font-semibold">{mean7}</span>
              </div>
              <div className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                Peak: {peak7} · {deltaPct > 0 ? `+${deltaPct}%` : `${deltaPct}%`}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
