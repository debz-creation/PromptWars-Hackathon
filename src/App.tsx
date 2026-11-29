import React, { useCallback, useEffect, useState } from 'react';
import { Download, Moon, RefreshCw, Sun } from 'lucide-react';
import { AiHealthAssistant } from './components/AiHealthAssistant.tsx';
import { AirshedSpatialView } from './components/AirshedSpatialView.tsx';
import { DiurnalChart } from './components/DiurnalChart.tsx';
import { HistoricalTrendChart } from './components/HistoricalTrendChart.tsx';
import { PollutantRadarChart } from './components/PollutantRadarChart.tsx';
import { StationMatrixTable } from './components/StationMatrixTable.tsx';
import type { AirQualitySnapshot, HealthProfileId, StationId } from './types/airQuality.ts';
import {
  exportSnapshotCsv,
  formatObservedTime,
  formatSigned,
  getNaqiVisual,
} from './utils/naqi.ts';

const POLL_INTERVAL_MS = 60_000;

export default function App() {
  const [snapshot, setSnapshot] = useState<AirQualitySnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedStationId, setSelectedStationId] = useState<StationId>('kolkata');
  const [profileId, setProfileId] = useState<HealthProfileId>('general');
  const [autoPolling, setAutoPolling] = useState(true);
  const [darkMode, setDarkMode] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  const fetchSnapshot = useCallback(async (force = false) => {
    if (force) {
      setSyncing(true);
    }
    setError(null);
    try {
      const res = await fetch(`/api/air-quality${force ? '?force=true' : ''}`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to retrieve live atmospheric telemetry.');
      }
      setSnapshot(data as AirQualitySnapshot);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect to telemetry stream.');
    } finally {
      setLoading(false);
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    void fetchSnapshot(false);
  }, [fetchSnapshot]);

  useEffect(() => {
    if (!autoPolling) return;
    const timer = window.setInterval(() => {
      void fetchSnapshot(false);
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [autoPolling, fetchSnapshot]);

  const stations = snapshot?.stations ?? [];
  const activeStation =
    stations.find((s) => s.station.id === selectedStationId) ?? stations[0] ?? null;
  const controlStation =
    stations.find((s) => s.station.id === (snapshot?.controlStationId ?? 'roorkee')) ??
    stations[stations.length - 1] ??
    null;

  const activeVisual = activeStation ? getNaqiVisual(activeStation.current.naqiCategory) : null;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-[#07090E] dark:text-slate-100 transition-colors">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#0B0E17]/95 backdrop-blur-xs border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand wordmark only */}
          <a
            href="#overview"
            className="text-xl font-display font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0"
          >
            VayuScope
          </a>

          {/* Zone 2: 5 concise single-line nav links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-400">
            <a
              href="#overview"
              className="hover:text-slate-900 dark:hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Overview
            </a>
            <a
              href="#spatial-airshed"
              className="hover:text-slate-900 dark:hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Spatial Map
            </a>
            <a
              href="#control-analysis"
              className="hover:text-slate-900 dark:hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Control Analysis
            </a>
            <a
              href="#historical-7d"
              className="hover:text-slate-900 dark:hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              7-Day Trends
            </a>
            <a
              href="#health-ai"
              className="hover:text-slate-900 dark:hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Health AI
            </a>
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => void fetchSnapshot(true)}
              disabled={syncing}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'Syncing...' : 'Sync Live Data'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-[1400px] mx-auto px-4 sm:px-6 py-6 space-y-8">
        {/* Workspace Toolbar: Station Selector + Agent & Theme Controls */}
        <section
          aria-label="Monitoring station and agent controls"
          className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800"
        >
          <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-800">
            {(
              [
                { id: 'kolkata', label: 'Kolkata' },
                { id: 'delhi', label: 'Delhi' },
                { id: 'mumbai', label: 'Mumbai' },
                { id: 'chennai', label: 'Chennai' },
                { id: 'bangalore', label: 'Bangalore' },
                { id: 'hyderabad', label: 'Hyderabad' },
                { id: 'roorkee', label: 'Roorkee · Control' },
              ] as { id: StationId; label: string }[]
            ).map((tab) => {
              const active = selectedStationId === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSelectedStationId(tab.id)}
                  className={`px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAutoPolling((prev) => !prev)}
              className={`px-3 py-2 text-xs font-mono rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                autoPolling
                  ? 'bg-white dark:bg-slate-900 border-sky-200 dark:border-sky-900 text-sky-700 dark:text-sky-400'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
              }`}
            >
              {autoPolling ? '● Agent Polling: 60s' : '○ Agent Paused'}
            </button>

            <button
              type="button"
              disabled={!snapshot}
              onClick={() => snapshot && exportSnapshotCsv(snapshot)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>

            <button
              type="button"
              onClick={() => setDarkMode((prev) => !prev)}
              aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
              className="inline-flex items-center justify-center w-9 h-9 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors shrink-0"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </section>

        {/* Loading / Error State */}
        {loading && !snapshot ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-pulse">
            <div className="lg:col-span-8 h-80 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl" />
            <div className="lg:col-span-4 h-80 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl" />
          </div>
        ) : error && !snapshot ? (
          <div className="bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900 rounded-xl p-6">
            <h2 className="text-base font-semibold text-rose-700 dark:text-rose-400">
              Atmospheric Telemetry Connection Error
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">{error}</p>
            <button
              type="button"
              onClick={() => void fetchSnapshot(true)}
              className="mt-4 px-4 py-2 text-xs font-medium bg-sky-600 text-white rounded-lg hover:bg-sky-700 transition-colors"
            >
              Retry Telemetry Sync
            </button>
          </div>
        ) : activeStation && controlStation && activeVisual ? (
          <>
            {error && (
              <div className="px-4 py-2.5 text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 rounded-lg">
                Latest background sync encountered an upstream delay ({error}). Displaying last verified telemetry.
              </div>
            )}

            {/* Section 1: Overview Telemetry & Monitoring Agent Alerts */}
            <section id="overview" className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              {/* Primary Telemetry Panel */}
              <div className="lg:col-span-8 bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between">
                <div>
                  <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-slate-100 dark:border-slate-800">
                    <div>
                      <div className="flex flex-wrap items-baseline gap-3">
                        <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-slate-900 dark:text-slate-50 text-balance">
                          {activeStation.station.name}
                        </h1>
                        <span className={`text-sm font-semibold ${activeVisual.textClass}`}>
                          {activeVisual.glyph} {activeVisual.label} NAQI
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-1.5 font-mono">
                        <span>
                          {activeStation.station.latitude.toFixed(2)}°N, {activeStation.station.longitude.toFixed(2)}°E
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{activeStation.station.elevationM} m ASL</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-sans">{activeStation.station.zoneLabel}</span>
                        {activeStation.station.isControl && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-sky-700 dark:text-sky-400 font-semibold font-sans">
                              Comparative Control Area
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="text-right font-mono text-xs text-slate-500 dark:text-slate-400">
                      <div>Observed: {formatObservedTime(activeStation.observedAt)}</div>
                      <div className="mt-0.5">Dominant: {activeStation.current.dominantPollutant}</div>
                    </div>
                  </div>

                  {/* 4-Column Primary KPI Strip */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 dark:divide-slate-800 py-5 border-b border-slate-100 dark:border-slate-800">
                    <div className="pr-4 pb-3 sm:pb-0">
                      <div className="text-xs uppercase tracking-wider text-slate-400 font-medium">
                        Indian NAQI
                      </div>
                      <div className="mt-1.5 flex items-baseline">
                        <span className="text-3xl font-mono font-bold tabular-nums text-slate-900 dark:text-slate-50">
                          {activeStation.current.aqi}
                        </span>
                        <span className="text-xs font-mono text-slate-400 ml-1.5">/ 500</span>
                      </div>
                      <div className="mt-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        24h: {formatSigned(activeStation.deltas24h.aqi)}
                      </div>
                    </div>

                    <div className="sm:px-4 pb-3 sm:pb-0">
                      <div className="text-xs uppercase tracking-wider text-slate-400 font-medium">
                        PM2.5 Fine
                      </div>
                      <div className="mt-1.5 flex items-baseline">
                        <span className="text-3xl font-mono font-bold tabular-nums text-slate-900 dark:text-slate-50">
                          {activeStation.current.pm25.toFixed(1)}
                        </span>
                        <span className="text-xs font-mono text-slate-400 ml-1.5">µg/m³</span>
                      </div>
                      <div className="mt-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {activeStation.whoExceedances.pm25Multiple}x WHO · 24h {formatSigned(activeStation.deltas24h.pm25)}
                      </div>
                    </div>

                    <div className="sm:px-4 pt-3 sm:pt-0">
                      <div className="text-xs uppercase tracking-wider text-slate-400 font-medium">
                        PM10 Coarse
                      </div>
                      <div className="mt-1.5 flex items-baseline">
                        <span className="text-3xl font-mono font-bold tabular-nums text-slate-900 dark:text-slate-50">
                          {activeStation.current.pm10.toFixed(1)}
                        </span>
                        <span className="text-xs font-mono text-slate-400 ml-1.5">µg/m³</span>
                      </div>
                      <div className="mt-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {activeStation.whoExceedances.pm10Multiple}x WHO · 24h {formatSigned(activeStation.deltas24h.pm10)}
                      </div>
                    </div>

                    <div className="sm:pl-4 pt-3 sm:pt-0">
                      <div className="text-xs uppercase tracking-wider text-slate-400 font-medium">
                        vs Roorkee Control
                      </div>
                      <div className="mt-1.5 flex items-baseline">
                        <span
                          className={`text-3xl font-mono font-bold tabular-nums ${
                            activeStation.station.isControl
                              ? 'text-sky-600 dark:text-sky-400'
                              : activeStation.vsControl.aqiDiff > 0
                                ? 'text-orange-600 dark:text-orange-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {activeStation.station.isControl
                            ? '1.00x'
                            : `${activeStation.vsControl.aqiRatio.toFixed(2)}x`}
                        </span>
                      </div>
                      <div className="mt-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {activeStation.station.isControl
                          ? 'Reference Baseline'
                          : `${formatSigned(activeStation.vsControl.aqiDiff)} NAQI · ${formatSigned(activeStation.vsControl.pm25Diff)} PM2.5`}
                      </div>
                    </div>
                  </div>

                  {/* Secondary 6-Parameter Chemical & Meteorological Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-4 py-5">
                    <div>
                      <div className="text-xs text-slate-400 font-mono">NO₂</div>
                      <div className="text-base font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                        {activeStation.current.no2.toFixed(1)} <span className="text-[11px] font-normal text-slate-400">µg/m³</span>
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-400 font-mono">SO₂</div>
                      <div className="text-base font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                        {activeStation.current.so2.toFixed(1)} <span className="text-[11px] font-normal text-slate-400">µg/m³</span>
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-400 font-mono">O₃ Ozone</div>
                      <div className="text-base font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                        {activeStation.current.o3.toFixed(1)} <span className="text-[11px] font-normal text-slate-400">µg/m³</span>
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-400 font-mono">CO</div>
                      <div className="text-base font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                        {activeStation.current.co.toFixed(2)} <span className="text-[11px] font-normal text-slate-400">mg/m³</span>
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-400 font-mono">Mixing Height</div>
                      <div className="text-base font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                        {activeStation.meteorology.boundaryLayerHeightM} <span className="text-[11px] font-normal text-slate-400">m</span>
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-400 font-mono">Temp · RH · Wind</div>
                      <div className="text-base font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                        {activeStation.meteorology.temperatureC}° <span className="text-[11px] font-normal text-slate-400">· {activeStation.meteorology.humidityPct}% · {activeStation.meteorology.windSpeedKmh}km/h</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>{activeStation.station.monitoringContext}</span>
                  <span className="font-mono shrink-0">
                    Dispersion: {activeStation.meteorology.dispersionClass} ({activeStation.meteorology.windCompass})
                  </span>
                </div>
              </div>

              {/* Right Column: Live Monitoring Agent Alert Feed */}
              <div className="lg:col-span-4 bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between">
                <div>
                  <div className="pb-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                        Monitoring Agent Alerts
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Real-time threshold & inversion detections across 7 stations
                      </p>
                    </div>
                    <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {snapshot?.anomalies.length ?? 0} active
                    </span>
                  </div>

                  {/* Trend Analysis 1-Hour Deterioration Indicator */}
                  {(() => {
                    const deterioratingStations = stations.filter(
                      (st) => st.hourlyTrend?.isDeteriorating
                    );
                    const activeTrend = activeStation.hourlyTrend;
                    const hasSurge = deterioratingStations.length > 0;

                    return (
                      <div
                        className={`mt-3 p-3 rounded-lg border ${
                          hasSurge
                            ? 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/70'
                            : 'bg-slate-50 dark:bg-slate-950/50 border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-xs font-semibold ${
                              hasSurge
                                ? 'text-rose-700 dark:text-rose-400'
                                : 'text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            Trend Analysis · {hasSurge ? '▲ >20% 1h Deterioration' : '● Stable 1h Rate'}
                          </span>
                          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {activeStation.station.name}: {formatSigned(activeTrend?.aqiChangePct ?? 0, '%')} / 1h
                          </span>
                        </div>
                        {hasSurge ? (
                          <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                            {deterioratingStations.map((st) => (
                              <button
                                key={st.station.id}
                                type="button"
                                onClick={() => setSelectedStationId(st.station.id)}
                                className="font-mono text-rose-700 dark:text-rose-300 hover:underline text-left"
                              >
                                {st.station.name} (+{st.hourlyTrend.aqiChangePct}% vs {st.hourlyTrend.previousHourLabel})
                              </button>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                            No station deteriorated &gt;20% vs previous hour ({activeTrend?.previousHourLabel ?? '1h ago'} NAQI {activeTrend?.previousAqi ?? activeStation.current.aqi}).
                          </p>
                        )}
                      </div>
                    );
                  })()}

                  <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[260px] overflow-y-auto mt-2">
                    {snapshot && snapshot.anomalies.length > 0 ? (
                      snapshot.anomalies.map((alert) => {
                        const sevClass =
                          alert.severity === 'Critical'
                            ? 'text-rose-700 dark:text-rose-400'
                            : alert.severity === 'Warning'
                              ? 'text-orange-700 dark:text-orange-400'
                              : 'text-amber-700 dark:text-amber-400';

                        return (
                          <button
                            key={alert.id}
                            type="button"
                            onClick={() => setSelectedStationId(alert.stationId)}
                            className="w-full text-left py-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors rounded-md px-1 -mx-1"
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className={`font-semibold ${sevClass}`}>
                                {alert.severity === 'Critical' ? '✖' : '▲'} {alert.severity} · {alert.stationName}
                                {alert.category === 'trend' ? ' · Trend Analysis' : ''}
                              </span>
                              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                {alert.metric}
                              </span>
                            </div>
                            <div className="text-xs font-medium text-slate-800 dark:text-slate-200 mt-1">
                              {alert.title}
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                              {alert.detail}
                            </p>
                          </button>
                        );
                      })
                    ) : (
                      <div className="py-8 text-center">
                        <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">
                          ● All Monitored Airsheds Nominal
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                          No NAQI Poor/Severe thresholds or stagnation inversions detected.
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                <div className="pt-4 mt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-mono">
                  <span>Control: Roorkee ({controlStation.current.aqi} NAQI)</span>
                  <span>US EPA Ref: {activeStation.current.usAqi}</span>
                </div>
              </div>
            </section>

            {/* Section 2: Spatial Airshed & Wind Dispersion Vector Map */}
            <section id="spatial-airshed">
              <AirshedSpatialView
                stations={stations}
                selectedStationId={selectedStationId}
                controlStation={controlStation}
                onSelectStation={setSelectedStationId}
              />
            </section>

            {/* Section 3: Comparative Diurnal & 6-Pollutant Radar Analysis */}
            <section id="control-analysis" className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              <div className="lg:col-span-7">
                <DiurnalChart station={activeStation} control={controlStation} />
              </div>
              <div className="lg:col-span-5">
                <PollutantRadarChart station={activeStation} control={controlStation} />
              </div>
            </section>

            {/* Section 3: 7-Day Historical Comparative Trend */}
            <section id="historical-7d">
              <HistoricalTrendChart
                stations={stations}
                selectedStationId={selectedStationId}
                controlStationId={controlStation.station.id}
              />
            </section>

            {/* Section 4: 7-City Comparative Matrix */}
            <section id="city-matrix">
              <StationMatrixTable
                stations={stations}
                selectedStationId={selectedStationId}
                onSelectStation={setSelectedStationId}
              />
            </section>

            {/* Section 4: AI Personalized Health & Atmospheric Assistant */}
            <section id="health-ai">
              <AiHealthAssistant
                station={activeStation}
                control={controlStation}
                profileId={profileId}
                onChangeProfile={setProfileId}
              />
            </section>
          </>
        ) : null}
      </main>

      <footer className="max-w-[1400px] mx-auto px-4 sm:px-6 py-6 mt-8 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
        <div>
          VayuScope Urban Air Quality Monitor · Kolkata, Delhi, Mumbai, Chennai, Bangalore, Hyderabad & Roorkee Control Baseline
        </div>
        <div className="font-mono">
          {snapshot ? `Source: ${snapshot.source}` : 'CPCB India NAQI & Open-Meteo CAMS/ERA5'}
        </div>
      </footer>
    </div>
  );
}
