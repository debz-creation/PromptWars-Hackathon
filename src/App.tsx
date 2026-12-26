import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Moon, Plus, RefreshCw, Sun, X } from 'lucide-react';
import { AddCityModal } from './components/AddCityModal.tsx';
import { AiHealthAssistant } from './components/AiHealthAssistant.tsx';
import { AirshedSpatialView } from './components/AirshedSpatialView.tsx';
import { DiurnalChart } from './components/DiurnalChart.tsx';
import { Forecast48hPanel } from './components/Forecast48hPanel.tsx';
import { HistoricalTrendChart } from './components/HistoricalTrendChart.tsx';
import { PollutantRadarChart } from './components/PollutantRadarChart.tsx';
import { StationMatrixTable } from './components/StationMatrixTable.tsx';
import type {
  AirQualitySnapshot,
  BaselineMode,
  CustomStationSpec,
  GeocodedLocation,
  HealthProfileId,
  MonitoringAlert,
  StationId,
  StationTelemetry,
  StreamStatus,
  TelemetryHeartbeatPayload,
  TelemetryStreamEventPayload,
  TelemetryStreamMeta,
  WorkspaceTab,
} from './types/airQuality.ts';
import {
  exportSnapshotCsv,
  formatObservedTime,
  formatSigned,
  getNaqiVisual,
} from './utils/naqi.ts';

const CUSTOM_STORAGE_KEY = 'vaayurveda_custom_stations_v1';
const LEGACY_CUSTOM_STORAGE_KEYS = ['vayu_mitra_custom_stations_v1', 'vayuscope_custom_stations_v1'];

const WORKSPACE_TABS: { id: WorkspaceTab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'forecast', label: '48h Forecast' },
  { id: 'spatial', label: 'Spatial Map' },
  { id: 'analytics', label: 'Analytics' },
  { id: 'health', label: 'Health AI' },
];

function loadSavedCustomSpecs(): CustomStationSpec[] {
  try {
    const raw =
      window.localStorage.getItem(CUSTOM_STORAGE_KEY) ??
      LEGACY_CUSTOM_STORAGE_KEYS.map((k) => window.localStorage.getItem(k)).find(Boolean) ??
      null;
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CustomStationSpec =>
        Boolean(
          item &&
            typeof item.id === 'string' &&
            typeof item.name === 'string' &&
            Number.isFinite(item.latitude) &&
            Number.isFinite(item.longitude)
        )
    );
  } catch {
    return [];
  }
}

export default function App() {
  const [snapshot, setSnapshot] = useState<AirQualitySnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [baselineMode, setBaselineMode] = useState<BaselineMode>('roorkee');
  const [selectedStationId, setSelectedStationId] = useState<StationId>('kolkata');
  const [profileId, setProfileId] = useState<HealthProfileId>('general');
  const [streamEnabled, setStreamEnabled] = useState(true);
  const [streamStatus, setStreamStatus] = useState<StreamStatus>('connecting');
  const [streamMeta, setStreamMeta] = useState<TelemetryStreamMeta | null>(null);
  const [liveAlertToast, setLiveAlertToast] = useState<MonitoringAlert | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [darkMode, setDarkMode] = useState(false);

  const [customSpecs, setCustomSpecs] = useState<CustomStationSpec[]>(() =>
    loadSavedCustomSpecs()
  );
  const customSpecsRef = useRef<CustomStationSpec[]>(customSpecs);
  const [customTelemetryMap, setCustomTelemetryMap] = useState<Record<string, StationTelemetry>>(
    {}
  );
  const [addCityOpen, setAddCityOpen] = useState(false);

  useEffect(() => {
    customSpecsRef.current = customSpecs;
  }, [customSpecs]);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  useEffect(() => {
    try {
      window.localStorage.setItem(CUSTOM_STORAGE_KEY, JSON.stringify(customSpecs));
    } catch {
      // Ignore storage quota errors
    }
  }, [customSpecs]);

  const fetchCustomStation = useCallback(
    async (spec: CustomStationSpec, force = false): Promise<StationTelemetry> => {
      const params = new URLSearchParams({
        id: spec.id,
        name: spec.name,
        region: spec.region,
        lat: String(spec.latitude),
        lon: String(spec.longitude),
        elevation: String(spec.elevationM),
      });
      if (force) params.set('force', 'true');
      const res = await fetch(`/api/air-quality/custom?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `Failed to load telemetry for ${spec.name}.`);
      }
      return data as StationTelemetry;
    },
    []
  );

  const refreshCustomStations = useCallback(
    async (specs: CustomStationSpec[], force = false) => {
      if (specs.length === 0) return;
      const results = await Promise.allSettled(
        specs.map((spec) => fetchCustomStation(spec, force))
      );
      setCustomTelemetryMap((prev) => {
        const next = { ...prev };
        results.forEach((result, idx) => {
          if (result.status === 'fulfilled') {
            next[specs[idx].id] = result.value;
          }
        });
        return next;
      });
    },
    [fetchCustomStation]
  );

  const fetchSnapshot = useCallback(
    async (force = false) => {
      if (force) {
        setSyncing(true);
      }
      setError(null);
      try {
        const res = force
          ? await fetch('/api/telemetry/refresh', { method: 'POST' })
          : await fetch('/api/air-quality');
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Failed to retrieve live atmospheric telemetry.');
        }
        if (force && data.snapshot) {
          setSnapshot(data.snapshot as AirQualitySnapshot);
          if (data.meta) setStreamMeta(data.meta as TelemetryStreamMeta);
        } else {
          setSnapshot(data as AirQualitySnapshot);
        }
        if (customSpecsRef.current.length > 0) {
          await refreshCustomStations(customSpecsRef.current, force);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to connect to telemetry stream.');
      } finally {
        setLoading(false);
        setSyncing(false);
      }
    },
    [refreshCustomStations]
  );

  // Local 1s clock tick purely to render elapsed age & countdown from real server timestamps
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Auto-dismiss live incoming alert toast after 12s
  useEffect(() => {
    if (!liveAlertToast) return;
    const timer = window.setTimeout(() => setLiveAlertToast(null), 12_000);
    return () => window.clearTimeout(timer);
  }, [liveAlertToast]);

  // Authoritative Server-Sent Events (SSE) live telemetry stream
  useEffect(() => {
    if (!streamEnabled) {
      setStreamStatus('paused');
      return;
    }

    setStreamStatus('connecting');
    const es = new EventSource('/api/telemetry/stream');

    const applySnapshotPayload = (payload: TelemetryStreamEventPayload, forceCustom: boolean) => {
      setSnapshot(payload.snapshot);
      setStreamMeta(payload.meta);
      setStreamStatus('live');
      setLoading(false);
      setSyncing(false);
      setError(null);
      if (customSpecsRef.current.length > 0) {
        void refreshCustomStations(customSpecsRef.current, forceCustom);
      }
    };

    es.addEventListener('telemetry:init', (evt) => {
      try {
        const payload = JSON.parse((evt as MessageEvent).data) as TelemetryStreamEventPayload;
        applySnapshotPayload(payload, false);
      } catch {
        setStreamStatus('error');
      }
    });

    es.addEventListener('telemetry:update', (evt) => {
      try {
        const payload = JSON.parse((evt as MessageEvent).data) as TelemetryStreamEventPayload;
        applySnapshotPayload(payload, false);
      } catch {
        setStreamStatus('error');
      }
    });

    es.addEventListener('telemetry:alerts', (evt) => {
      try {
        const payload = JSON.parse((evt as MessageEvent).data) as {
          alerts?: MonitoringAlert[];
          meta?: TelemetryStreamMeta;
        };
        if (payload.meta) setStreamMeta(payload.meta);
        if (payload.alerts && payload.alerts.length > 0) {
          setLiveAlertToast(payload.alerts[0]);
        }
      } catch {
        // Ignore malformed alert event
      }
    });

    es.addEventListener('telemetry:heartbeat', (evt) => {
      try {
        const payload = JSON.parse((evt as MessageEvent).data) as TelemetryHeartbeatPayload;
        setStreamMeta(payload.meta);
        setStreamStatus('live');
      } catch {
        // Ignore malformed heartbeat
      }
    });

    es.addEventListener('telemetry:error', (evt) => {
      try {
        const payload = JSON.parse((evt as MessageEvent).data) as { message?: string };
        if (payload.message) setError(payload.message);
      } catch {
        setError('Upstream telemetry delay.');
      }
    });

    es.onerror = () => {
      // Browser EventSource automatically reconnects; reflect real state
      setStreamStatus(es.readyState === EventSource.CLOSED ? 'error' : 'reconnecting');
    };

    return () => {
      es.close();
    };
  }, [streamEnabled, refreshCustomStations]);

  const handleAddLocation = useCallback(
    async (loc: GeocodedLocation) => {
      const slug = loc.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      const id = `custom-${slug || 'loc'}-${loc.latitude.toFixed(2)}-${loc.longitude.toFixed(2)}`;

      if (customSpecs.some((s) => s.id === id)) {
        setSelectedStationId(id);
        setAddCityOpen(false);
        return;
      }

      const spec: CustomStationSpec = {
        id,
        name: loc.name,
        region: [loc.region, loc.country].filter(Boolean).join(', ') || 'Custom Location',
        latitude: loc.latitude,
        longitude: loc.longitude,
        elevationM: loc.elevationM,
      };

      const telemetry = await fetchCustomStation(spec, true);
      setCustomSpecs((prev) => [...prev, spec]);
      setCustomTelemetryMap((prev) => ({ ...prev, [id]: telemetry }));
      setSelectedStationId(id);
      setAddCityOpen(false);
    },
    [customSpecs, fetchCustomStation]
  );

  const handleRemoveCustom = useCallback(
    (id: StationId) => {
      setCustomSpecs((prev) => prev.filter((s) => s.id !== id));
      setCustomTelemetryMap((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      if (selectedStationId === id) {
        setSelectedStationId('kolkata');
      }
    },
    [selectedStationId]
  );

  const coreStations = snapshot?.stations ?? [];
  const customTelemetries = useMemo(
    () =>
      customSpecs
        .map((spec) => customTelemetryMap[spec.id])
        .filter((item): item is StationTelemetry => Boolean(item)),
    [customSpecs, customTelemetryMap]
  );
  const allStations = useMemo(
    () => [...coreStations, ...customTelemetries],
    [coreStations, customTelemetries]
  );

  const roorkeeControl =
    coreStations.find((s) => s.station.id === (snapshot?.controlStationId ?? 'roorkee')) ??
    coreStations[coreStations.length - 1] ??
    null;

  const activeBaseline: StationTelemetry | null =
    baselineMode === 'network_avg'
      ? snapshot?.networkAverage ?? roorkeeControl
      : roorkeeControl;

  const baselineLabel = baselineMode === 'network_avg' ? '7-City Avg' : 'Roorkee Control';
  const baselineLongLabel =
    baselineMode === 'network_avg' ? '7-city national average' : 'Roorkee control baseline';

  const activeStation =
    allStations.find((s) => s.station.id === selectedStationId) ?? allStations[0] ?? null;

  const activeVisual = activeStation ? getNaqiVisual(activeStation.current.naqiCategory) : null;

  const isSelectedBaseline = Boolean(
    activeStation && activeBaseline && activeStation.station.id === activeBaseline.station.id
  );
  const activeDeltaAqi =
    activeStation && activeBaseline ? activeStation.current.aqi - activeBaseline.current.aqi : 0;
  const activeDeltaPm25 =
    activeStation && activeBaseline
      ? Math.round((activeStation.current.pm25 - activeBaseline.current.pm25) * 10) / 10
      : 0;
  const activeRatioAqi =
    activeStation && activeBaseline
      ? Math.round((activeStation.current.aqi / Math.max(1, activeBaseline.current.aqi)) * 100) /
        100
      : 1;

  const trendStations = useMemo(() => {
    if (baselineMode === 'network_avg' && snapshot?.networkAverage) {
      return [...allStations, snapshot.networkAverage];
    }
    return allStations;
  }, [allStations, baselineMode, snapshot?.networkAverage]);

  const existingIds = useMemo(() => {
    const ids = new Set<string>(coreStations.map((s) => s.station.id));
    customSpecs.forEach((s) => {
      ids.add(s.id);
      ids.add(`${s.name.toLowerCase()}|${s.latitude.toFixed(1)}|${s.longitude.toFixed(1)}`);
    });
    return ids;
  }, [coreStations, customSpecs]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-[#07090E] dark:text-slate-100 transition-colors">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#0B0E17]/95 backdrop-blur-xs border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand wordmark only */}
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className="text-xl font-display font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Vaayurveda
          </button>

          {/* Zone 2: 5 concise single-line workspace tabs */}
          <nav
            aria-label="Workspace views"
            className="hidden md:flex items-center gap-6 text-sm font-medium h-full"
          >
            {WORKSPACE_TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`h-full inline-flex items-center border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'border-sky-600 text-slate-900 dark:text-slate-50 font-semibold'
                      : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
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

        {/* Mobile Tab Strip */}
        <div className="md:hidden border-t border-slate-100 dark:border-slate-800 px-4 overflow-x-auto">
          <div className="flex items-center gap-4 min-w-max">
            {WORKSPACE_TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'border-sky-600 text-sky-700 dark:text-sky-400 font-semibold'
                      : 'border-transparent text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-[1400px] mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Workspace Toolbar: Station Selector + Add City + Baseline Switcher + Controls */}
        <section
          aria-label="Monitoring station and baseline controls"
          className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800"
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
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}

            {customSpecs.map((spec) => {
              const active = selectedStationId === spec.id;
              return (
                <div
                  key={spec.id}
                  className={`inline-flex items-center rounded-lg transition-colors shrink-0 ${
                    active
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedStationId(spec.id)}
                    className="pl-3 pr-1 py-1.5 text-xs font-medium whitespace-nowrap"
                  >
                    {spec.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveCustom(spec.id)}
                    aria-label={`Remove ${spec.name}`}
                    className="pr-2 pl-0.5 py-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })}

            <button
              type="button"
              onClick={() => setAddCityOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-sky-700 dark:text-sky-400 hover:bg-white/70 dark:hover:bg-slate-800/70 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add City</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Baseline Mode Switcher */}
            <div
              role="group"
              aria-label="Comparison baseline"
              className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800"
            >
              <button
                type="button"
                onClick={() => setBaselineMode('roorkee')}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  baselineMode === 'roorkee'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Roorkee Control
              </button>
              <button
                type="button"
                onClick={() => setBaselineMode('network_avg')}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  baselineMode === 'network_avg'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                7-City Avg
              </button>
            </div>

            <button
              type="button"
              onClick={() => setStreamEnabled((prev) => !prev)}
              title={
                streamEnabled
                  ? 'Live SSE push stream active — click to pause'
                  : 'Stream paused — click to resume live updates'
              }
              className={`px-3 py-1.5 text-xs font-mono rounded-lg border transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                !streamEnabled
                  ? 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                  : streamStatus === 'live'
                    ? 'bg-white dark:bg-slate-900 border-sky-200 dark:border-sky-900 text-sky-700 dark:text-sky-400'
                    : streamStatus === 'reconnecting' || streamStatus === 'connecting'
                      ? 'bg-white dark:bg-slate-900 border-amber-200 dark:border-amber-900 text-amber-700 dark:text-amber-400'
                      : 'bg-white dark:bg-slate-900 border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-400'
              }`}
            >
              {(() => {
                if (!streamEnabled) return '○ Stream Paused';
                if (streamStatus === 'connecting') return '◐ Connecting...';
                if (streamStatus === 'reconnecting') return '◐ Reconnecting...';
                if (streamStatus === 'error') return '▲ Stream Offline';
                const ageSec = streamMeta
                  ? Math.max(0, Math.floor((nowMs - new Date(streamMeta.lastSyncedAt).getTime()) / 1000))
                  : 0;
                return `● Stream Live · ${ageSec}s ago`;
              })()}
            </button>

            <button
              type="button"
              disabled={!snapshot}
              onClick={() => snapshot && exportSnapshotCsv({ ...snapshot, stations: allStations })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>

            <button
              type="button"
              onClick={() => setDarkMode((prev) => !prev)}
              aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
              className="inline-flex items-center justify-center w-8 h-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors shrink-0"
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
        ) : activeStation && activeBaseline && activeVisual ? (
          <>
            {error && (
              <div className="px-4 py-2.5 text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 rounded-lg">
                Latest stream update encountered an upstream delay ({error}). Displaying last verified telemetry.
              </div>
            )}

            {liveAlertToast && (
              <div className="px-4 py-2.5 text-xs bg-rose-50/80 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-lg flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-rose-800 dark:text-rose-200">
                  <span className="font-semibold">
                    ▲ Live Alert · {liveAlertToast.stationName}
                  </span>
                  <span className="text-rose-700 dark:text-rose-300">{liveAlertToast.title}</span>
                  <span className="font-mono text-rose-600 dark:text-rose-400">
                    ({liveAlertToast.metric})
                  </span>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedStationId(liveAlertToast.stationId);
                      setActiveTab('overview');
                      setLiveAlertToast(null);
                    }}
                    className="font-medium text-rose-800 dark:text-rose-200 underline underline-offset-4 hover:opacity-80"
                  >
                    Inspect
                  </button>
                  <button
                    type="button"
                    onClick={() => setLiveAlertToast(null)}
                    aria-label="Dismiss alert"
                    className="text-rose-500 hover:text-rose-800 dark:hover:text-rose-200"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {streamMeta && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 -mt-2">
                <span>
                  {streamEnabled && streamStatus === 'live'
                    ? `Live push stream #${streamMeta.sequence} · Next sync in ${Math.max(0, Math.ceil((new Date(streamMeta.nextSyncAt).getTime() - nowMs) / 1000))}s`
                    : `Last server sync #${streamMeta.sequence} (${formatObservedTime(streamMeta.lastSyncedAt)})`}
                </span>
                <span>
                  {streamMeta.connectedClients > 1
                    ? `${streamMeta.connectedClients} tabs synced via SSE`
                    : 'SSE push channel'}
                </span>
              </div>
            )}

            {/* TAB 1: OVERVIEW */}
            {activeTab === 'overview' && (
              <div className="space-y-6">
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
                            {activeStation.station.isCustom && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-indigo-600 dark:text-indigo-400 font-semibold font-sans">
                                  Custom Pin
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
                            vs {baselineLabel}
                          </div>
                          <div className="mt-1.5 flex items-baseline">
                            <span
                              className={`text-3xl font-mono font-bold tabular-nums ${
                                isSelectedBaseline
                                  ? 'text-sky-600 dark:text-sky-400'
                                  : activeDeltaAqi > 0
                                    ? 'text-orange-600 dark:text-orange-400'
                                    : 'text-emerald-600 dark:text-emerald-400'
                              }`}
                            >
                              {isSelectedBaseline ? '1.00x' : `${activeRatioAqi.toFixed(2)}x`}
                            </span>
                          </div>
                          <div className="mt-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {isSelectedBaseline
                              ? 'Reference Baseline'
                              : `${formatSigned(activeDeltaAqi)} NAQI · ${formatSigned(activeDeltaPm25)} PM2.5`}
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
                            Threshold & inversion detections across {allStations.length} stations
                          </p>
                        </div>
                        <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {snapshot?.anomalies.length ?? 0} active
                        </span>
                      </div>

                      {/* Trend Analysis 1-Hour Deterioration Indicator */}
                      {(() => {
                        const deterioratingStations = allStations.filter(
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
                      <span>
                        Baseline: {baselineLabel} ({activeBaseline.current.aqi} NAQI)
                      </span>
                      <span>US EPA Ref: {activeStation.current.usAqi}</span>
                    </div>
                  </div>
                </section>

                <section id="city-matrix">
                  <StationMatrixTable
                    stations={allStations}
                    selectedStationId={selectedStationId}
                    baselineStation={activeBaseline}
                    baselineLabel={baselineLongLabel}
                    onSelectStation={setSelectedStationId}
                    onRemoveCustom={handleRemoveCustom}
                  />
                </section>
              </div>
            )}

            {/* TAB 2: 48-HOUR FORECAST & BACKTEST ERROR PLOT */}
            {activeTab === 'forecast' && (
              <section id="forecast-48h">
                <Forecast48hPanel
                  station={activeStation}
                  control={activeBaseline}
                  allStations={allStations}
                  onSelectStation={setSelectedStationId}
                />
              </section>
            )}

            {/* TAB 3: SPATIAL MAP */}
            {activeTab === 'spatial' && (
              <section id="spatial-airshed">
                <AirshedSpatialView
                  stations={allStations}
                  selectedStationId={selectedStationId}
                  controlStation={activeBaseline}
                  baselineLabel={baselineLabel}
                  onSelectStation={setSelectedStationId}
                />
              </section>
            )}

            {/* TAB 4: ANALYTICS (DIURNAL, RADAR & 7-DAY TRENDS) */}
            {activeTab === 'analytics' && (
              <div className="space-y-6">
                <section
                  id="control-analysis"
                  className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch"
                >
                  <div className="lg:col-span-7">
                    <DiurnalChart
                      station={activeStation}
                      control={activeBaseline}
                      baselineLabel={baselineLabel}
                    />
                  </div>
                  <div className="lg:col-span-5">
                    <PollutantRadarChart
                      station={activeStation}
                      control={activeBaseline}
                      baselineLabel={baselineLabel}
                    />
                  </div>
                </section>

                <section id="historical-7d">
                  <HistoricalTrendChart
                    stations={trendStations}
                    selectedStationId={selectedStationId}
                    controlStationId={activeBaseline.station.id}
                    baselineLabel={baselineLongLabel}
                  />
                </section>
              </div>
            )}

            {/* TAB 5: HEALTH AI (ZERO-TOKEN CPCB + OPTIONAL GEMINI Q&A) */}
            {activeTab === 'health' && (
              <section id="health-ai">
                <AiHealthAssistant
                  station={activeStation}
                  control={activeBaseline}
                  profileId={profileId}
                  onChangeProfile={setProfileId}
                />
              </section>
            )}
          </>
        ) : null}
      </main>

      <AddCityModal
        open={addCityOpen}
        existingIds={existingIds}
        onClose={() => setAddCityOpen(false)}
        onAddLocation={handleAddLocation}
      />

      <footer className="max-w-[1400px] mx-auto px-4 sm:px-6 py-6 mt-8 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
        <div>
          Vaayurveda Urban Air Quality Monitor · {allStations.length} active stations · Baseline: {baselineLabel}
        </div>
        <div className="font-mono">
          {snapshot ? `Source: ${snapshot.source}` : 'CPCB India NAQI & Open-Meteo CAMS/ERA5'}
        </div>
      </footer>
    </div>
  );
}
