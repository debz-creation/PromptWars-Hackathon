import React, { useMemo, useState } from 'react';
import { Download, RotateCcw } from 'lucide-react';
import type { Forecast48hPoint, StationId, StationTelemetry } from '../types/airQuality.ts';
import {
  calcPm25SubIndex,
  exportForecast48hCsv,
  formatSigned,
  getNaqiVisual,
} from '../utils/naqi.ts';

type ForecastMetric = 'aqi' | 'pm25' | 'pm10' | 'no2' | 'o3';

const METRIC_META: Record<
  ForecastMetric,
  { label: string; unit: string; threshold?: number; thresholdLabel?: string }
> = {
  aqi: { label: 'NAQI', unit: 'index', threshold: 200, thresholdLabel: 'CPCB Poor (200)' },
  pm25: { label: 'PM2.5', unit: 'µg/m³', threshold: 60, thresholdLabel: 'CPCB 24h Limit (60)' },
  pm10: { label: 'PM10', unit: 'µg/m³', threshold: 100, thresholdLabel: 'CPCB 24h Limit (100)' },
  no2: { label: 'NO₂', unit: 'µg/m³', threshold: 80, thresholdLabel: 'CPCB 24h Limit (80)' },
  o3: { label: 'O₃', unit: 'µg/m³', threshold: 100, thresholdLabel: 'CPCB 8h Limit (100)' },
};

interface Forecast48hPanelProps {
  station: StationTelemetry;
  control: StationTelemetry;
  allStations: StationTelemetry[];
  onSelectStation: (id: StationId) => void;
}

function getCategoryFromAqi(aqi: number) {
  if (aqi <= 50) return 'Good' as const;
  if (aqi <= 100) return 'Satisfactory' as const;
  if (aqi <= 200) return 'Moderate' as const;
  if (aqi <= 300) return 'Poor' as const;
  if (aqi <= 400) return 'Very Poor' as const;
  return 'Severe' as const;
}

export const Forecast48hPanel: React.FC<Forecast48hPanelProps> = ({
  station,
  control,
  allStations,
  onSelectStation,
}) => {
  const [metric, setMetric] = useState<ForecastMetric>('aqi');
  const [viewMode, setViewMode] = useState<'forecast' | 'backtest'>('forecast');
  const [showBand, setShowBand] = useState(true);
  const [showCams, setShowCams] = useState(true);
  const [showControl, setShowControl] = useState(true);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverBtIdx, setHoverBtIdx] = useState<number | null>(null);
  const baselineLabel = control.station.isAggregate ? '7-City Avg' : `${control.station.name} Control`;

  // Interactive meteorology sensitivity modifiers
  const [windDeltaPct, setWindDeltaPct] = useState(0); // -50% .. +80%
  const [blhDeltaPct, setBlhDeltaPct] = useState(0); // -40% .. +60%
  const [extraRainMm, setExtraRainMm] = useState(0); // 0 .. 4 mm/h

  const isScenarioActive = windDeltaPct !== 0 || blhDeltaPct !== 0 || extraRainMm > 0;
  const resetScenario = () => {
    setWindDeltaPct(0);
    setBlhDeltaPct(0);
    setExtraRainMm(0);
  };

  const forecast = station.forecast48h;
  const controlPoints = control.forecast48h.points;
  const sens = forecast.diagnostics.sensitivity;

  // Apply real learned ridge-model sensitivity weights when sliders are moved
  const adjustedPoints = useMemo<Forecast48hPoint[]>(() => {
    if (!isScenarioActive) return forecast.points;

    const windMult = Math.max(0.4, 1 + windDeltaPct / 100);
    const blhMult = Math.max(0.5, 1 + blhDeltaPct / 100);

    return forecast.points.map((pt) => {
      const baseWind = Math.max(0.5, pt.windSpeedKmh);
      const baseBlh = Math.max(60, pt.boundaryLayerHeightM);
      const simWind = baseWind * windMult;
      const simBlh = baseBlh * blhMult;

      const baseVent = Math.max(50, (baseWind / 3.6) * baseBlh);
      const simVent = Math.max(50, (simWind / 3.6) * simBlh);

      const dWindZ = (simWind - baseWind) / Math.max(0.5, sens.windStd);
      const dBlhZ = (-Math.log(simBlh) - -Math.log(baseBlh)) / Math.max(0.1, sens.blhStd);
      const dVentZ = (-Math.log(simVent) - -Math.log(baseVent)) / Math.max(0.1, sens.ventStd);

      // Combine learned regression sensitivity + gentle physical dilution floor
      // so users see realistic directional response even if a single city had flat 7d weather
      const regDeltaLog =
        dWindZ * sens.windWeight + dBlhZ * sens.blhWeight + dVentZ * sens.ventWeight;
      const physDilutionLog = -0.32 * Math.log(simVent / baseVent);
      const rainLog = -sens.rainWashoutCoef * extraRainMm;
      const totalDeltaLog = Math.max(-1.1, Math.min(0.85, 0.55 * regDeltaLog + 0.45 * physDilutionLog + rainLog));
      const scale = Math.exp(totalDeltaLog);

      const pm25 = Math.max(1, Math.round(pt.pm25 * scale * 10) / 10);
      const pm25Lower = Math.max(0.5, Math.round(pt.pm25Lower * scale * 10) / 10);
      const pm25Upper = Math.min(500, Math.round(pt.pm25Upper * scale * 10) / 10);
      const pm10 = Math.max(pm25 * 1.15, Math.round(pt.pm10 * Math.pow(scale, 0.92) * 10) / 10);
      const no2 = Math.max(1, Math.round(pt.no2 * Math.pow(scale, 0.65) * 10) / 10);
      const o3 = Math.max(1, Math.round(pt.o3 * Math.pow(scale, 0.15) * 10) / 10);

      // Approximate simulated NAQI from adjusted PM2.5 ratio while keeping pollutant floor
      const pm25Aqi = calcPm25SubIndex(pm25);
      const aqi = Math.min(500, Math.max(10, Math.round(pm25Aqi)));
      const aqiLower = Math.max(0, Math.round(pt.aqiLower * (aqi / Math.max(1, pt.aqi))));
      const aqiUpper = Math.min(500, Math.round(pt.aqiUpper * (aqi / Math.max(1, pt.aqi))));

      return {
        ...pt,
        aqi,
        aqiLower: Math.min(aqi, aqiLower),
        aqiUpper: Math.max(aqi, aqiUpper),
        naqiCategory: getCategoryFromAqi(aqi),
        pm25,
        pm25Lower,
        pm25Upper,
        pm10,
        no2,
        o3,
        windSpeedKmh: Math.round(simWind * 10) / 10,
        boundaryLayerHeightM: Math.round(simBlh),
        precipitationMm: Math.round((pt.precipitationMm + extraRainMm) * 10) / 10,
        ventilationIndex: Math.round((simWind / 3.6) * simBlh),
      };
    });
  }, [forecast.points, isScenarioActive, windDeltaPct, blhDeltaPct, extraRainMm, sens]);

  const meta = METRIC_META[metric];

  // Primary chart SVG dimensions
  const width = 820;
  const height = 270;
  const pad = { top: 22, right: 20, bottom: 32, left: 48 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  // Meteorology mini-strip dimensions (exact same horizontal alignment)
  const metHeight = 96;
  const metPad = { top: 14, right: 20, bottom: 22, left: 48 };
  const metPlotH = metHeight - metPad.top - metPad.bottom;

  const getPtValue = (pt: Forecast48hPoint): number => {
    switch (metric) {
      case 'aqi':
        return pt.aqi;
      case 'pm25':
        return pt.pm25;
      case 'pm10':
        return pt.pm10;
      case 'no2':
        return pt.no2;
      case 'o3':
        return pt.o3;
    }
  };

  const getCamsValue = (pt: Forecast48hPoint): number | null => {
    if (metric === 'aqi') return pt.camsAqi;
    if (metric === 'pm25') return pt.camsPm25;
    return null;
  };

  const hasBandForMetric = metric === 'aqi' || metric === 'pm25';
  const hasCamsForMetric = metric === 'aqi' || metric === 'pm25';

  const chartData = useMemo(() => {
    const n = Math.max(1, adjustedPoints.length);
    const allVals: number[] = [];

    for (let i = 0; i < adjustedPoints.length; i++) {
      const p = adjustedPoints[i];
      allVals.push(getPtValue(p));
      if (showBand && hasBandForMetric) {
        allVals.push(metric === 'aqi' ? p.aqiUpper : p.pm25Upper);
        allVals.push(metric === 'aqi' ? p.aqiLower : p.pm25Lower);
      }
      if (showCams && hasCamsForMetric) {
        const cv = getCamsValue(p);
        if (cv !== null) allVals.push(cv);
      }
      if (showControl && !station.station.isControl && controlPoints[i]) {
        allVals.push(getPtValue(controlPoints[i]));
      }
    }

    if (meta.threshold) {
      allVals.push(meta.threshold * 1.05);
    }

    const rawMax = Math.max(...allVals, metric === 'aqi' ? 120 : 40);
    const step = metric === 'aqi' ? 50 : 20;
    const upper = Math.ceil((rawMax * 1.08) / step) * step;
    const lower = 0;
    const span = Math.max(1, upper - lower);

    const xAt = (i: number) => pad.left + (n > 1 ? (i / (n - 1)) * plotW : plotW / 2);
    const yAt = (v: number) => pad.top + plotH - ((v - lower) / span) * plotH;

    const primary = adjustedPoints.map((pt, i) => ({
      x: xAt(i),
      y: yAt(getPtValue(pt)),
      yLow: yAt(metric === 'aqi' ? pt.aqiLower : pt.pm25Lower),
      yHigh: yAt(metric === 'aqi' ? pt.aqiUpper : pt.pm25Upper),
      val: getPtValue(pt),
      pt,
    }));

    const camsPts = adjustedPoints.map((pt, i) => {
      const v = getCamsValue(pt) ?? 0;
      return { x: xAt(i), y: yAt(v), val: v };
    });

    const ctrlPts = controlPoints.slice(0, adjustedPoints.length).map((pt, i) => {
      const v = getPtValue(pt);
      return { x: xAt(i), y: yAt(v), val: v };
    });

    // Meteorology strip scales
    const maxBlh = Math.max(800, ...adjustedPoints.map((p) => p.boundaryLayerHeightM)) * 1.1;
    const maxWind = Math.max(15, ...adjustedPoints.map((p) => p.windSpeedKmh)) * 1.15;
    const metYBlh = (blh: number) => metPad.top + metPlotH - (blh / maxBlh) * metPlotH;
    const metYWind = (w: number) => metPad.top + metPlotH - (w / maxWind) * metPlotH;

    return {
      upper,
      lower,
      span,
      primary,
      camsPts,
      ctrlPts,
      xAt,
      yAt,
      maxBlh,
      maxWind,
      metYBlh,
      metYWind,
    };
  }, [
    adjustedPoints,
    controlPoints,
    metric,
    showBand,
    showCams,
    showControl,
    station.station.isControl,
    meta.threshold,
    hasBandForMetric,
    hasCamsForMetric,
    plotW,
    plotH,
    metPlotH,
    pad.left,
    pad.top,
    metPad.top,
  ]);

  const buildLine = (pts: { x: number; y: number }[]) =>
    pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');

  const bandPath = useMemo(() => {
    if (!hasBandForMetric || chartData.primary.length < 2) return '';
    const topEdge = chartData.primary
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.yHigh.toFixed(1)}`)
      .join(' ');
    const botEdge = [...chartData.primary]
      .reverse()
      .map((p) => `L ${p.x.toFixed(1)} ${p.yLow.toFixed(1)}`)
      .join(' ');
    return `${topEdge} ${botEdge} Z`;
  }, [chartData.primary, hasBandForMetric]);

  const activeIdx =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < adjustedPoints.length
      ? hoverIdx
      : 0;
  const activePt = chartData.primary[activeIdx];
  const activeCtrl = chartData.ctrlPts[activeIdx];
  const activeCams = chartData.camsPts[activeIdx];

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const n = adjustedPoints.length;
    if (n <= 1) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    const clamped = Math.max(pad.left, Math.min(pad.left + plotW, relX));
    const idx = Math.round(((clamped - pad.left) / plotW) * (n - 1));
    setHoverIdx(idx);
  };

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => ({
    val: Math.round(chartData.lower + chartData.span * (1 - t)),
    y: pad.top + plotH * t,
  }));

  const thresholdY =
    meta.threshold && meta.threshold <= chartData.upper
      ? chartData.yAt(meta.threshold)
      : null;

  const xTickIndices = adjustedPoints
    .map((_, i) => i)
    .filter((i) => i === 0 || i === adjustedPoints.length - 1 || (i + 1) % 6 === 0);

  const dayBreakIdx = adjustedPoints.findIndex(
    (p, i) => i > 0 && p.dayLabel !== adjustedPoints[i - 1].dayLabel
  );
  const secondDayBreakIdx =
    dayBreakIdx > -1
      ? adjustedPoints.findIndex(
          (p, i) => i > dayBreakIdx && p.dayLabel !== adjustedPoints[i - 1].dayLabel
        )
      : -1;

  // Scenario-aware peak & delta
  const activeSummary = useMemo(() => {
    if (!isScenarioActive) return forecast.summary;
    let peakPt = adjustedPoints[0];
    let minPt = adjustedPoints[0];
    for (const p of adjustedPoints) {
      if (p.aqi > peakPt.aqi) peakPt = p;
      if (p.aqi < minPt.aqi) minPt = p;
    }
    const lastPt = adjustedPoints[adjustedPoints.length - 1];
    const basePeak = forecast.summary.peakAqi;
    return {
      ...forecast.summary,
      peakAqi: peakPt.aqi,
      peakAqiCategory: peakPt.naqiCategory,
      peakPm25: peakPt.pm25,
      peakTimeLabel: `${peakPt.dayLabel} ${peakPt.hourLabel}`,
      minAqi: minPt.aqi,
      minTimeLabel: `${minPt.dayLabel} ${minPt.hourLabel}`,
      netAqiChange: lastPt.aqi - station.current.aqi,
      peakDeltaVsBaseline: peakPt.aqi - basePeak,
    };
  }, [isScenarioActive, adjustedPoints, forecast.summary, station.current.aqi]);

  const peakVisual = getNaqiVisual(activeSummary.peakAqiCategory);
  const trendColor =
    activeSummary.trendDirection === 'Improving'
      ? 'text-emerald-700 dark:text-emerald-400'
      : activeSummary.trendDirection === 'Deteriorating'
        ? 'text-rose-700 dark:text-rose-400'
        : 'text-slate-700 dark:text-slate-300';
  const trendGlyph =
    activeSummary.trendDirection === 'Improving'
      ? '●'
      : activeSummary.trendDirection === 'Deteriorating'
        ? '▲'
        : '●';

  const maxAbsBeta = Math.max(
    0.15,
    ...forecast.diagnostics.drivers.map((d) => Math.abs(d.beta))
  );

  const rankedByPeak = useMemo(() => {
    return [...allStations].sort(
      (a, b) => b.forecast48h.summary.peakAqi - a.forecast48h.summary.peakAqi
    );
  }, [allStations]);

  const maxStationPeak = Math.max(100, ...rankedByPeak.map((s) => s.forecast48h.summary.peakAqi));

  return (
    <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            48-Hour Atmospheric Forecast Model · {station.station.name}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {forecast.diagnostics.modelName} · Trained on {forecast.diagnostics.trainingHours}h observed history + wet deposition washout · Zero API token usage
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setViewMode('forecast')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'forecast'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              48h Forecast
            </button>
            <button
              type="button"
              onClick={() => setViewMode('backtest')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'backtest'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Backtest Error Plot
            </button>
          </div>

          <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700">
            {(Object.keys(METRIC_META) as ForecastMetric[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMetric(m)}
                className={`px-2.5 py-1.5 text-xs font-mono font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  metric === m
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {METRIC_META[m].label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => exportForecast48hCsv(station)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export 48h CSV</span>
          </button>
        </div>
      </div>

      {/* Top KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-100 dark:divide-slate-800 pb-5 border-b border-slate-100 dark:border-slate-800">
        <div className="pr-4 pb-3 lg:pb-0">
          <div className="text-xs uppercase tracking-wider text-slate-400 font-medium">
            48h Peak NAQI
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-mono font-bold tabular-nums text-slate-900 dark:text-slate-50">
              {activeSummary.peakAqi}
            </span>
            <span className={`text-xs font-semibold ${peakVisual.textClass}`}>
              {peakVisual.glyph} {peakVisual.label}
            </span>
          </div>
          <div className="mt-0.5 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {activeSummary.peakTimeLabel} IST · PM2.5 {activeSummary.peakPm25} µg/m³
          </div>
        </div>

        <div className="lg:px-4 pb-3 lg:pb-0">
          <div className="text-xs uppercase tracking-wider text-slate-400 font-medium">
            Best 3h Outdoor Window
          </div>
          <div className="mt-1 text-lg font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
            {forecast.summary.bestOutdoorWindow}
          </div>
          <div className="mt-0.5 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Avg {forecast.summary.bestWindowAvgAqi} NAQI · Min {activeSummary.minAqi} ({activeSummary.minTimeLabel})
          </div>
        </div>

        <div className="lg:px-4 pt-3 lg:pt-0">
          <div className="text-xs uppercase tracking-wider text-slate-400 font-medium">
            48h Trajectory &amp; 7d Slope
          </div>
          <div className={`mt-1 text-lg font-semibold ${trendColor}`}>
            {trendGlyph} {activeSummary.trendDirection}
            <span className="ml-2 text-sm font-mono font-normal tabular-nums text-slate-500 dark:text-slate-400">
              {formatSigned(activeSummary.netAqiChange)} NAQI
            </span>
          </div>
          <div className="mt-0.5 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            7d trend: {formatSigned(forecast.summary.historicalTrendPctPerDay, '%/day')} · Inv: {forecast.summary.inversionHoursCount}h · Rain: {forecast.summary.rainWashoutHoursCount}h
          </div>
        </div>

        <div className="lg:pl-4 pt-3 lg:pt-0">
          <div className="text-xs uppercase tracking-wider text-slate-400 font-medium">
            24h Backtest Accuracy
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-mono font-bold tabular-nums text-slate-900 dark:text-slate-50">
              ±{forecast.diagnostics.backtestMaeAqi}
            </span>
            <span className="text-xs font-mono text-slate-400">
              MAE (raw ±{forecast.diagnostics.rawBacktestMaeAqi})
            </span>
          </div>
          <div className="mt-0.5 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Bias adj {formatSigned(forecast.diagnostics.biasCorrectionAppliedPct, '%')} · R² {forecast.diagnostics.rSquaredPm25.toFixed(2)}
          </div>
        </div>
      </div>

      {/* Main Split: 48h Trajectory Chart + Right Analytical Rail */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Primary Forecast Chart OR 24h Backtest Error Plot */}
        <div className="lg:col-span-8 flex flex-col justify-between space-y-3">
          {viewMode === 'backtest' ? (
            (() => {
              const bt = forecast.diagnostics.backtestSeries ?? [];
              const btMetric = metric === 'pm25' ? 'pm25' : 'aqi';
              const btUnit = btMetric === 'pm25' ? 'µg/m³' : 'NAQI';
              const n = Math.max(1, bt.length);
              const vals = bt.flatMap((p) =>
                btMetric === 'pm25'
                  ? [p.observedPm25, p.rawModelPm25, p.correctedPm25]
                  : [p.observedAqi, p.rawModelAqi, p.correctedAqi]
              );
              const step = btMetric === 'pm25' ? 20 : 50;
              const upper = Math.ceil((Math.max(...vals, btMetric === 'pm25' ? 40 : 120) * 1.12) / step) * step;
              const xAt = (i: number) => pad.left + (n > 1 ? (i / (n - 1)) * plotW : plotW / 2);
              const yAt = (v: number) => pad.top + plotH - (v / Math.max(1, upper)) * plotH;

              const obsLine = bt.map((p, i) => ({ x: xAt(i), y: yAt(btMetric === 'pm25' ? p.observedPm25 : p.observedAqi) }));
              const rawLine = bt.map((p, i) => ({ x: xAt(i), y: yAt(btMetric === 'pm25' ? p.rawModelPm25 : p.rawModelAqi) }));
              const corrLine = bt.map((p, i) => ({ x: xAt(i), y: yAt(btMetric === 'pm25' ? p.correctedPm25 : p.correctedAqi) }));
              const maxAbsRes = Math.max(15, ...bt.map((p) => Math.abs(p.residualAqi)));

              const idx = hoverBtIdx !== null && hoverBtIdx >= 0 && hoverBtIdx < bt.length ? hoverBtIdx : bt.length - 1;
              const probe = bt[idx];

              const handleBtMove = (e: React.MouseEvent<SVGSVGElement>) => {
                if (bt.length <= 1) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const relX = ((e.clientX - rect.left) / rect.width) * width;
                const clamped = Math.max(pad.left, Math.min(pad.left + plotW, relX));
                setHoverBtIdx(Math.round(((clamped - pad.left) / plotW) * (bt.length - 1)));
              };

              return (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
                    <span className="text-slate-600 dark:text-slate-300 font-sans font-medium">
                      Out-of-Sample 24h Backtest · Observed vs. Raw vs. Adaptive Bias-Corrected ({btUnit})
                    </span>
                    {probe && (
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="text-slate-500">{probe.hourLabel} IST</span>
                        <span className="text-slate-900 dark:text-slate-100 font-semibold">
                          Obs: {btMetric === 'pm25' ? probe.observedPm25 : probe.observedAqi}
                        </span>
                        <span className="text-amber-700 dark:text-amber-400">
                          Raw: {btMetric === 'pm25' ? probe.rawModelPm25 : probe.rawModelAqi}
                        </span>
                        <span className="text-sky-700 dark:text-sky-400 font-semibold">
                          Corr: {btMetric === 'pm25' ? probe.correctedPm25 : probe.correctedAqi}
                        </span>
                        <span className={probe.residualAqi > 0 ? 'text-orange-600' : 'text-emerald-600'}>
                          Err: {formatSigned(probe.residualAqi)} NAQI
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="bg-slate-50/50 dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-2">
                    <svg
                      viewBox={`0 0 ${width} ${height}`}
                      className="w-full h-auto cursor-crosshair select-none overflow-visible"
                      onMouseMove={handleBtMove}
                      onMouseLeave={() => setHoverBtIdx(null)}
                      role="img"
                      aria-label={`24-hour out-of-sample forecast validation plot for ${station.station.name}`}
                    >
                      {[0, 0.25, 0.5, 0.75, 1].map((t, i) => {
                        const y = pad.top + plotH * t;
                        const val = Math.round(upper * (1 - t));
                        return (
                          <g key={i}>
                            <line
                              x1={pad.left}
                              x2={pad.left + plotW}
                              y1={y}
                              y2={y}
                              className="stroke-slate-200/80 dark:stroke-slate-800/90"
                              strokeWidth="1"
                            />
                            <text x={pad.left - 8} y={y + 4} textAnchor="end" className="fill-slate-400 font-mono text-[10px]">
                              {val}
                            </text>
                          </g>
                        );
                      })}

                      {rawLine.length > 1 && (
                        <path
                          d={buildLine(rawLine)}
                          fill="none"
                          stroke="#D97706"
                          strokeWidth="1.75"
                          strokeDasharray="4 3"
                        />
                      )}
                      {corrLine.length > 1 && (
                        <path
                          d={buildLine(corrLine)}
                          fill="none"
                          stroke="#0284C7"
                          strokeWidth="2.25"
                          strokeLinejoin="round"
                        />
                      )}
                      {obsLine.length > 1 && (
                        <path
                          d={buildLine(obsLine)}
                          fill="none"
                          className="stroke-slate-900 dark:stroke-slate-100"
                          strokeWidth="2.25"
                          strokeLinejoin="round"
                        />
                      )}

                      {bt.map((p, i) =>
                        i === 0 || i === bt.length - 1 || i % 4 === 0 ? (
                          <text
                            key={i}
                            x={xAt(i)}
                            y={height - 10}
                            textAnchor="middle"
                            className="fill-slate-400 font-mono text-[10px]"
                          >
                            {p.hourLabel}
                          </text>
                        ) : null
                      )}

                      {probe && (
                        <line
                          x1={xAt(idx)}
                          x2={xAt(idx)}
                          y1={pad.top}
                          y2={pad.top + plotH}
                          className="stroke-slate-400 dark:stroke-slate-600"
                          strokeDasharray="3 3"
                        />
                      )}
                    </svg>

                    {/* Residual Error Bars */}
                    <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800">
                      <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-slate-400 px-1 mb-1">
                        <span>Hourly Residual Error (Corrected − Observed NAQI)</span>
                        <span>
                          Raw MAE ±{forecast.diagnostics.rawBacktestMaeAqi} → Corrected MAE ±{forecast.diagnostics.backtestMaeAqi}
                        </span>
                      </div>
                      <svg
                        viewBox={`0 0 ${width} 82`}
                        className="w-full h-auto cursor-crosshair select-none"
                        onMouseMove={handleBtMove}
                        onMouseLeave={() => setHoverBtIdx(null)}
                        role="img"
                        aria-label="Hourly residual error bars for adaptive bias corrected forecast"
                      >
                        <line x1={pad.left} x2={pad.left + plotW} y1={41} y2={41} className="stroke-slate-300 dark:stroke-slate-700" strokeWidth="1" />
                        <text x={pad.left - 8} y={14} textAnchor="end" className="fill-slate-400 font-mono text-[9px]">+{Math.round(maxAbsRes)}</text>
                        <text x={pad.left - 8} y={44} textAnchor="end" className="fill-slate-400 font-mono text-[9px]">0</text>
                        <text x={pad.left - 8} y={76} textAnchor="end" className="fill-slate-400 font-mono text-[9px]">-{Math.round(maxAbsRes)}</text>
                        {bt.map((p, i) => {
                          const x = xAt(i);
                          const bw = Math.max(6, plotW / Math.max(1, bt.length) - 4);
                          const h = Math.max(2, (Math.abs(p.residualAqi) / maxAbsRes) * 32);
                          const y = p.residualAqi >= 0 ? 41 - h : 41;
                          return (
                            <rect
                              key={i}
                              x={x - bw / 2}
                              y={y}
                              width={bw}
                              height={h}
                              rx="1.5"
                              className={
                                p.residualAqi >= 0
                                  ? i === idx ? 'fill-orange-600' : 'fill-orange-500/65'
                                  : i === idx ? 'fill-emerald-600' : 'fill-emerald-500/65'
                              }
                            />
                          );
                        })}
                      </svg>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1 px-1 text-xs text-slate-500 dark:text-slate-400">
                      <div className="flex flex-wrap items-center gap-4">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-4 h-0.5 bg-slate-900 dark:bg-slate-100 inline-block" />
                          <span>Observed</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-4 h-0.5 bg-sky-600 inline-block" />
                          <span>Bias-Corrected</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-4 border-t-2 border-dashed border-amber-600 inline-block" />
                          <span>Raw Model</span>
                        </span>
                      </div>
                      <span className="font-mono text-[11px]">
                        Adaptive EWMA bias updated causally at each hour
                      </span>
                    </div>
                  </div>
                </>
              );
            })()
          ) : (
            <>
              {/* Layer Toggles & Live Probe HUD */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {hasBandForMetric && (
                    <button
                      type="button"
                      onClick={() => setShowBand((v) => !v)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                        showBand
                          ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-300'
                          : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      80% Confidence Band
                    </button>
                  )}
                  {hasCamsForMetric && (
                    <button
                      type="button"
                      onClick={() => setShowCams((v) => !v)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                        showCams
                          ? 'bg-slate-900 dark:bg-slate-100 border-slate-900 dark:border-slate-100 text-white dark:text-slate-900'
                          : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      CAMS Ref
                    </button>
                  )}
                  {station.station.id !== control.station.id && (
                    <button
                      type="button"
                      onClick={() => setShowControl((v) => !v)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                        showControl
                          ? 'bg-slate-900 dark:bg-slate-100 border-slate-900 dark:border-slate-100 text-white dark:text-slate-900'
                          : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {baselineLabel}
                    </button>
                  )}
                  {isScenarioActive && (
                    <span className="text-xs font-mono text-amber-700 dark:text-amber-400 ml-1">
                      · Simulated meteorology active
                    </span>
                  )}
                </div>

                {activePt && (
                  <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
                    <span className="text-slate-500 dark:text-slate-400">
                      {activePt.pt.shortLabel} ({activePt.pt.dayLabel} {activePt.pt.hourLabel})
                    </span>
                    <span className="font-semibold text-sky-700 dark:text-sky-400">
                      Model: {activePt.val} {metric === 'aqi' ? '' : meta.unit}
                      {hasBandForMetric
                        ? ` [${metric === 'aqi' ? `${activePt.pt.aqiLower}–${activePt.pt.aqiUpper}` : `${activePt.pt.pm25Lower}–${activePt.pt.pm25Upper}`}]`
                        : ''}
                    </span>
                    {showCams && hasCamsForMetric && activeCams && (
                      <span className="text-amber-700 dark:text-amber-400">
                        CAMS: {activeCams.val}
                      </span>
                    )}
                    {showControl && station.station.id !== control.station.id && activeCtrl && (
                      <span className="text-slate-500 dark:text-slate-400">
                        {control.station.name}: {activeCtrl.val}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Primary 48h SVG Chart */}
              <div className="bg-slate-50/50 dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-2">
                <svg
                  viewBox={`0 0 ${width} ${height}`}
                  className="w-full h-auto cursor-crosshair select-none overflow-visible"
                  onMouseMove={handleMouseMove}
                  onMouseLeave={() => setHoverIdx(null)}
                  role="img"
                  aria-label={`48-hour ${meta.label} forecast trajectory for ${station.station.name}`}
                >
                  {/* Horizontal grid lines */}
                  {yTicks.map((t, i) => (
                    <g key={i}>
                      <line
                        x1={pad.left}
                        x2={pad.left + plotW}
                        y1={t.y}
                        y2={t.y}
                        className="stroke-slate-200/80 dark:stroke-slate-800/90"
                        strokeWidth="1"
                      />
                      <text
                        x={pad.left - 8}
                        y={t.y + 4}
                        textAnchor="end"
                        className="fill-slate-400 dark:fill-slate-500 font-mono text-[10px]"
                      >
                        {t.val}
                      </text>
                    </g>
                  ))}

                  {/* Day boundary vertical dividers */}
                  {[dayBreakIdx, secondDayBreakIdx]
                    .filter((idx) => idx > 0)
                    .map((idx) => {
                      const x = chartData.xAt(idx);
                      const lbl = adjustedPoints[idx]?.dayLabel ?? '';
                      return (
                        <g key={`day-${idx}`}>
                          <line
                            x1={x}
                            x2={x}
                            y1={pad.top}
                            y2={pad.top + plotH}
                            className="stroke-slate-300 dark:stroke-slate-700"
                            strokeWidth="1"
                            strokeDasharray="2 3"
                          />
                          <text
                            x={x + 4}
                            y={pad.top + 10}
                            className="fill-slate-500 dark:fill-slate-400 font-mono text-[9.5px]"
                          >
                            {lbl}
                          </text>
                        </g>
                      );
                    })}

                  {/* CPCB threshold guide */}
                  {thresholdY !== null && meta.thresholdLabel && (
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
                        y={thresholdY - 4}
                        textAnchor="end"
                        className="fill-orange-600 dark:fill-orange-400 font-mono text-[9.5px]"
                      >
                        {meta.thresholdLabel}
                      </text>
                    </g>
                  )}

                  {/* 80% Uncertainty Band */}
                  {showBand && bandPath && (
                    <path d={bandPath} fill="#0284C7" fillOpacity="0.14" stroke="none" />
                  )}

                  {/* Control Baseline Curve */}
                  {showControl && station.station.id !== control.station.id && chartData.ctrlPts.length > 1 && (
                    <path
                      d={buildLine(chartData.ctrlPts)}
                      fill="none"
                      stroke="#64748B"
                      strokeWidth="1.5"
                      strokeDasharray="5 4"
                    />
                  )}

                  {/* Upstream CAMS Reference Curve */}
                  {showCams && hasCamsForMetric && chartData.camsPts.length > 1 && (
                    <path
                      d={buildLine(chartData.camsPts)}
                      fill="none"
                      stroke="#D97706"
                      strokeWidth="1.75"
                      strokeDasharray="3 3"
                      strokeOpacity="0.85"
                    />
                  )}

                  {/* Hybrid Model Primary Forecast Curve */}
                  {chartData.primary.length > 1 && (
                    <path
                      d={buildLine(chartData.primary)}
                      fill="none"
                      stroke="#0284C7"
                      strokeWidth="2.5"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  )}

                  {/* X-axis tick labels */}
                  {xTickIndices.map((idx) => {
                    const pt = adjustedPoints[idx];
                    if (!pt) return null;
                    return (
                      <text
                        key={`x-${idx}`}
                        x={chartData.xAt(idx)}
                        y={height - 10}
                        textAnchor="middle"
                        className="fill-slate-400 dark:fill-slate-500 font-mono text-[10px]"
                      >
                        {pt.shortLabel} ({pt.hourLabel})
                      </text>
                    );
                  })}

                  {/* Hover Crosshair */}
                  {activePt && (
                    <g>
                      <line
                        x1={activePt.x}
                        x2={activePt.x}
                        y1={pad.top}
                        y2={pad.top + plotH}
                        className="stroke-slate-400 dark:stroke-slate-600"
                        strokeWidth="1"
                        strokeDasharray="3 3"
                      />
                      {showCams && hasCamsForMetric && activeCams && (
                        <circle
                          cx={activeCams.x}
                          cy={activeCams.y}
                          r="3.5"
                          className="fill-amber-600 stroke-white dark:stroke-slate-900"
                          strokeWidth="1.25"
                        />
                      )}
                      {showControl && station.station.id !== control.station.id && activeCtrl && (
                        <circle
                          cx={activeCtrl.x}
                          cy={activeCtrl.y}
                          r="3.5"
                          className="fill-slate-500 stroke-white dark:stroke-slate-900"
                          strokeWidth="1.25"
                        />
                      )}
                      <circle
                        cx={activePt.x}
                        cy={activePt.y}
                        r="5"
                        className="fill-sky-600 stroke-white dark:stroke-slate-900"
                        strokeWidth="2"
                      />
                    </g>
                  )}
                </svg>

                {/* Aligned Meteorology Dispersion Strip (BLH Bars + Wind Speed Curve + Rain ticks) */}
                <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400 px-1 mb-1">
                    <span>Meteorology Drivers: BLH Mixing Height (bars) · Wind Speed (line) · Rain (blue ticks)</span>
                    {activePt && (
                      <span className="tabular-nums text-slate-700 dark:text-slate-300">
                        BLH {activePt.pt.boundaryLayerHeightM} m · Wind {activePt.pt.windSpeedKmh} km/h · RH {activePt.pt.humidityPct}% · Rain {activePt.pt.precipitationMm} mm
                      </span>
                    )}
                  </div>
                  <svg
                    viewBox={`0 0 ${width} ${metHeight}`}
                    className="w-full h-auto cursor-crosshair select-none"
                    onMouseMove={handleMouseMove}
                    onMouseLeave={() => setHoverIdx(null)}
                    role="img"
                    aria-label="48-hour meteorological drivers including boundary layer height, wind speed, and precipitation"
                  >
                    <text
                      x={metPad.left - 8}
                      y={metPad.top + 8}
                      textAnchor="end"
                      className="fill-slate-400 dark:fill-slate-500 font-mono text-[9px]"
                    >
                      {Math.round(chartData.maxBlh)}m
                    </text>
                    <text
                      x={metPad.left - 8}
                      y={metPad.top + metPlotH}
                      textAnchor="end"
                      className="fill-slate-400 dark:fill-slate-500 font-mono text-[9px]"
                    >
                      0
                    </text>

                    {adjustedPoints.map((pt, i) => {
                      const x = chartData.xAt(i);
                      const barW = Math.max(4, plotW / Math.max(1, adjustedPoints.length) - 2);
                      const yTop = chartData.metYBlh(pt.boundaryLayerHeightM);
                      const barH = Math.max(1, metPad.top + metPlotH - yTop);
                      const isInv = pt.boundaryLayerHeightM < 350;
                      return (
                        <g key={`blh-${i}`}>
                          <rect
                            x={x - barW / 2}
                            y={yTop}
                            width={barW}
                            height={barH}
                            rx="1.5"
                            className={
                              i === activeIdx
                                ? 'fill-sky-500/70'
                                : isInv
                                  ? 'fill-amber-400/45 dark:fill-amber-500/35'
                                  : 'fill-slate-300/70 dark:fill-slate-700/70'
                            }
                          />
                          {pt.precipitationMm >= 0.1 && (
                            <rect
                              x={x - 1.5}
                              y={metPad.top + metPlotH + 3}
                              width={3}
                              height={Math.min(10, 3 + pt.precipitationMm * 2.5)}
                              rx="1"
                              className="fill-sky-600 dark:fill-sky-400"
                            />
                          )}
                        </g>
                      );
                    })}

                    <path
                      d={buildLine(
                        adjustedPoints.map((pt, i) => ({
                          x: chartData.xAt(i),
                          y: chartData.metYWind(pt.windSpeedKmh),
                        }))
                      )}
                      fill="none"
                      className="stroke-slate-800 dark:stroke-slate-200"
                      strokeWidth="1.6"
                      strokeLinejoin="round"
                    />

                    {activePt && (
                      <line
                        x1={activePt.x}
                        x2={activePt.x}
                        y1={metPad.top}
                        y2={metPad.top + metPlotH}
                        className="stroke-slate-500 dark:stroke-slate-400"
                        strokeWidth="1"
                        strokeDasharray="2 2"
                      />
                    )}
                  </svg>
                </div>

                {/* Compact Chart Legend */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1 px-1 text-xs text-slate-500 dark:text-slate-400">
                  <div className="flex flex-wrap items-center gap-4">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-4 h-0.5 bg-sky-600 inline-block" />
                      <span className="font-medium text-slate-700 dark:text-slate-300">Hybrid Model</span>
                    </span>
                    {hasCamsForMetric && (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-4 border-t-2 border-dashed border-amber-600 inline-block" />
                        <span>CAMS Ref</span>
                      </span>
                    )}
                    {station.station.id !== control.station.id && (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-4 border-t-2 border-dashed border-slate-500 inline-block" />
                        <span>{baselineLabel}</span>
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 bg-amber-400/50 rounded-xs inline-block" />
                      <span>Shallow BLH (&lt;350 m)</span>
                    </span>
                  </div>
                  <span className="font-mono text-[11px]">Hover to probe hourly meteorology</span>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Right Rail: Driver Weights + Interactive What-If Meteorology Simulator */}
        <div className="lg:col-span-4 flex flex-col justify-between space-y-5">
          {/* Learned Meteorological Driver Weights */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Learned Driver Sensitivity (log PM2.5)
              </h3>
              <span className="text-[11px] font-mono text-slate-400">Std β</span>
            </div>

            <div className="space-y-2.5">
              {forecast.diagnostics.drivers.map((drv) => {
                const widthPct = Math.min(100, Math.round((Math.abs(drv.beta) / maxAbsBeta) * 100));
                const isIncrease = drv.beta > 0;
                const valColor =
                  drv.direction === 'Increases'
                    ? 'text-orange-700 dark:text-orange-400'
                    : drv.direction === 'Reduces'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-400';

                return (
                  <div key={drv.key} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-700 dark:text-slate-200 font-medium">
                        {drv.label} <span className="text-slate-400 font-normal">· {drv.unitHint}</span>
                      </span>
                      <span className={`font-mono tabular-nums text-[11px] font-semibold ${valColor}`}>
                        {drv.beta > 0 ? `+${drv.beta.toFixed(2)}` : drv.beta.toFixed(2)} ({drv.direction})
                      </span>
                    </div>
                    <div className="relative h-1.5 w-full bg-slate-200/80 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div className="absolute left-1/2 top-0 bottom-0 w-px bg-slate-400/60 dark:bg-slate-600" />
                      <div
                        className={`absolute top-0 bottom-0 rounded-full ${
                          isIncrease ? 'bg-orange-500' : 'bg-emerald-600'
                        }`}
                        style={{
                          width: `${Math.max(4, widthPct / 2)}%`,
                          left: isIncrease ? '50%' : `${50 - Math.max(4, widthPct / 2)}%`,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed pt-1">
              Fitted via ridge regression on {station.station.name}&apos;s trailing {forecast.diagnostics.trainingHours}h observations (bias: {formatSigned(forecast.diagnostics.backtestBiasAqi)} NAQI).
            </p>
          </div>

          {/* Interactive Meteorology What-If Controls */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 space-y-3.5 flex-1 flex flex-col justify-between">
            <div className="space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Meteorology Scenario Simulator
                </h3>
                {isScenarioActive && (
                  <button
                    type="button"
                    onClick={resetScenario}
                    className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 dark:text-sky-400 hover:underline whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset
                  </button>
                )}
              </div>

              <label className="block space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-700 dark:text-slate-300">Wind Speed Adjustment</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                    {windDeltaPct > 0 ? `+${windDeltaPct}%` : `${windDeltaPct}%`}
                  </span>
                </div>
                <input
                  type="range"
                  min={-50}
                  max={80}
                  step={5}
                  value={windDeltaPct}
                  onChange={(e) => setWindDeltaPct(Number(e.target.value))}
                  className="w-full accent-sky-600 cursor-pointer"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-700 dark:text-slate-300">Mixing Height (BLH) Shift</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                    {blhDeltaPct > 0 ? `+${blhDeltaPct}%` : `${blhDeltaPct}%`}
                  </span>
                </div>
                <input
                  type="range"
                  min={-40}
                  max={60}
                  step={5}
                  value={blhDeltaPct}
                  onChange={(e) => setBlhDeltaPct(Number(e.target.value))}
                  className="w-full accent-sky-600 cursor-pointer"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-700 dark:text-slate-300">Added Rain Washout</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                    +{extraRainMm.toFixed(1)} mm/h
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={4}
                  step={0.5}
                  value={extraRainMm}
                  onChange={(e) => setExtraRainMm(Number(e.target.value))}
                  className="w-full accent-sky-600 cursor-pointer"
                />
              </label>
            </div>

            <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-mono tabular-nums">
              <span className="text-slate-500 dark:text-slate-400">Scenario Peak Impact</span>
              <span
                className={
                  isScenarioActive
                    ? activeSummary.peakAqi < forecast.summary.peakAqi
                      ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                      : activeSummary.peakAqi > forecast.summary.peakAqi
                        ? 'text-rose-700 dark:text-rose-400 font-semibold'
                        : 'text-slate-700 dark:text-slate-300'
                    : 'text-slate-400'
                }
              >
                {isScenarioActive
                  ? `${formatSigned(activeSummary.peakAqi - forecast.summary.peakAqi)} NAQI vs Base`
                  : 'Baseline forecast'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 4 x 12-Hour Outlook Blocks */}
      <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
        <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
          12-Hour Forecast Windows
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {forecast.blocks.map((blk) => {
            const vis = getNaqiVisual(blk.dominantCategory);
            return (
              <div
                key={blk.label}
                className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">{blk.label}</span>
                  <span className="font-mono text-slate-400">{blk.rangeText}</span>
                </div>
                <div className="mt-2 flex items-baseline justify-between gap-2">
                  <span className="text-xl font-mono font-bold tabular-nums text-slate-900 dark:text-slate-50">
                    {blk.avgAqi}
                    <span className="text-[11px] font-normal text-slate-400 ml-1">avg</span>
                  </span>
                  <span className={`text-xs font-semibold ${vis.textClass}`}>
                    {vis.glyph} {vis.label}
                  </span>
                </div>
                <div className="mt-1.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  Peak {blk.maxAqi} · PM2.5 {blk.avgPm25} µg/m³ · {blk.avgWindKmh} km/h · BLH {blk.avgBlhM}m
                  {blk.totalRainMm > 0 ? ` · ${blk.totalRainMm}mm rain` : ''}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Cross-City 48-Hour Peak Comparison Strip */}
      <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
        <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
          <span>Cross-City 48h Peak NAQI Comparison</span>
          <span className="font-mono font-normal">Click city to switch forecast</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5">
          {rankedByPeak.map((st) => {
            const pk = st.forecast48h.summary.peakAqi;
            const vis = getNaqiVisual(st.forecast48h.summary.peakAqiCategory);
            const pct = Math.max(8, Math.round((pk / maxStationPeak) * 100));
            const isSelected = st.station.id === station.station.id;

            return (
              <button
                key={st.station.id}
                type="button"
                onClick={() => onSelectStation(st.station.id)}
                className={`text-left p-2.5 rounded-lg border transition-colors ${
                  isSelected
                    ? 'bg-sky-50/70 dark:bg-sky-950/35 border-sky-300 dark:border-sky-800'
                    : 'bg-slate-50/50 dark:bg-slate-950/40 border-slate-200 dark:border-slate-800 hover:bg-slate-100/70 dark:hover:bg-slate-800/50'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-xs">
                  <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                    {st.station.name}
                    {st.station.isControl ? ' [C]' : ''}
                  </span>
                  <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-50">
                    {pk}
                  </span>
                </div>
                <div className="w-full h-1.5 bg-slate-200/80 dark:bg-slate-800 rounded-full overflow-hidden my-1.5">
                  <div className={`h-full rounded-full ${vis.barClass}`} style={{ width: `${pct}%` }} />
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                  {st.forecast48h.summary.trendDirection} · ±{st.forecast48h.diagnostics.backtestMaeAqi} MAE
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
