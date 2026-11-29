import React, { useMemo, useState } from 'react';
import type { StationId, StationTelemetry } from '../types/airQuality.ts';
import { formatSigned, getNaqiVisual } from '../utils/naqi.ts';

type PlumeMetric = 'aqi' | 'pm25';

interface AirshedSpatialViewProps {
  stations: StationTelemetry[];
  selectedStationId: StationId;
  controlStation: StationTelemetry;
  onSelectStation: (id: StationId) => void;
}

// Simplified geographic outline of mainland India (lon, lat)
const INDIA_OUTLINE_COORDS: [number, number][] = [
  [74.7, 34.1],
  [77.5, 34.4],
  [79.1, 31.8],
  [80.8, 30.2],
  [81.1, 28.5],
  [84.5, 27.4],
  [88.1, 27.1],
  [89.8, 26.7],
  [92.1, 27.6],
  [95.2, 28.0],
  [93.6, 24.5],
  [92.6, 22.2],
  [89.2, 21.8],
  [87.4, 21.5],
  [85.2, 19.6],
  [83.1, 17.6],
  [80.8, 15.8],
  [80.3, 13.1],
  [79.8, 10.3],
  [77.5, 8.1],
  [76.2, 9.9],
  [74.8, 12.9],
  [73.7, 15.5],
  [72.8, 19.1],
  [72.6, 21.6],
  [70.2, 20.8],
  [68.6, 23.6],
  [70.9, 24.6],
  [70.3, 27.1],
  [73.8, 30.1],
  [74.7, 32.3],
  [74.7, 34.1],
];

const LAT_MIN = 7.0;
const LAT_MAX = 35.5;
const LON_MIN = 67.5;
const LON_MAX = 96.0;

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function compassBearing(lat1: number, lon1: number, lat2: number, lon2: number): string {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const y = Math.sin(toRad(lon2 - lon1)) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lon2 - lon1));
  const brng = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(brng / 45) % 8];
}

export const AirshedSpatialView: React.FC<AirshedSpatialViewProps> = ({
  stations,
  selectedStationId,
  controlStation,
  onSelectStation,
}) => {
  const [plumeMetric, setPlumeMetric] = useState<PlumeMetric>('aqi');
  const [showWindVectors, setShowWindVectors] = useState(true);
  const [showControlLinks, setShowControlLinks] = useState(true);
  const [hoveredId, setHoveredId] = useState<StationId | null>(null);

  const width = 620;
  const height = 430;
  const pad = { top: 20, right: 24, bottom: 28, left: 38 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const project = (lat: number, lon: number) => {
    const x = pad.left + ((lon - LON_MIN) / (LON_MAX - LON_MIN)) * plotW;
    const y = pad.top + ((LAT_MAX - lat) / (LAT_MAX - LAT_MIN)) * plotH;
    return { x, y };
  };

  const indiaPath = useMemo(() => {
    return (
      INDIA_OUTLINE_COORDS.map(([lon, lat], idx) => {
        const { x, y } = project(lat, lon);
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      }).join(' ') + ' Z'
    );
  }, []);

  const latGrid = [10, 15, 20, 25, 30];
  const lonGrid = [70, 75, 80, 85, 90, 95];

  const activeStation =
    stations.find((s) => s.station.id === selectedStationId) ?? stations[0];
  const inspectedStation =
    stations.find((s) => s.station.id === hoveredId) ?? activeStation;

  const controlCoord = project(controlStation.station.latitude, controlStation.station.longitude);

  const distanceToControl = activeStation.station.isControl
    ? 0
    : haversineKm(
        controlStation.station.latitude,
        controlStation.station.longitude,
        activeStation.station.latitude,
        activeStation.station.longitude
      );

  const bearingFromControl = activeStation.station.isControl
    ? 'Baseline'
    : compassBearing(
        controlStation.station.latitude,
        controlStation.station.longitude,
        activeStation.station.latitude,
        activeStation.station.longitude
      );

  const getTerrainClass = (elevationM: number): string => {
    if (elevationM <= 30) return 'Coastal / Deltaic (<30 m)';
    if (elevationM >= 450) return 'Deccan Plateau (>450 m)';
    return 'Indo-Gangetic Basin (200–300 m)';
  };

  const sortedByMetric = useMemo(() => {
    return [...stations].sort((a, b) =>
      plumeMetric === 'aqi' ? b.current.aqi - a.current.aqi : b.current.pm25 - a.current.pm25
    );
  }, [stations, plumeMetric]);

  const maxBarVal = Math.max(
    1,
    ...stations.map((s) => (plumeMetric === 'aqi' ? s.current.aqi : s.current.pm25))
  );

  return (
    <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Subcontinental Spatial Airshed &amp; Wind Dispersion Map
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Coordinate-projected telemetry across 7 stations (67.5°E–96°E, 7°N–35.5°N) · Click any station node to inspect
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setPlumeMetric('aqi')}
              className={`px-2.5 py-1 text-xs font-mono font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                plumeMetric === 'aqi'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              NAQI Plume
            </button>
            <button
              type="button"
              onClick={() => setPlumeMetric('pm25')}
              className={`px-2.5 py-1 text-xs font-mono font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                plumeMetric === 'pm25'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              PM2.5 Plume
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowWindVectors((v) => !v)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              showWindVectors
                ? 'bg-slate-900 dark:bg-slate-100 border-slate-900 dark:border-slate-100 text-white dark:text-slate-900'
                : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
            }`}
          >
            Wind Vectors
          </button>

          <button
            type="button"
            onClick={() => setShowControlLinks((v) => !v)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              showControlLinks
                ? 'bg-slate-900 dark:bg-slate-100 border-slate-900 dark:border-slate-100 text-white dark:text-slate-900'
                : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
            }`}
          >
            Control Links
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-5 items-stretch">
        {/* Left: Geospatial SVG Canvas */}
        <div className="lg:col-span-7 bg-slate-50/70 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex flex-col justify-between">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-auto select-none"
            role="img"
            aria-label="Spatial distribution map of Indian urban airshed monitoring stations"
          >
            {/* Graticule Lines */}
            {latGrid.map((lat) => {
              const { y } = project(lat, LON_MIN);
              return (
                <g key={`lat-${lat}`}>
                  <line
                    x1={pad.left}
                    x2={pad.left + plotW}
                    y1={y}
                    y2={y}
                    className="stroke-slate-200/80 dark:stroke-slate-800/80"
                    strokeWidth="1"
                    strokeDasharray="2 3"
                  />
                  <text
                    x={pad.left - 6}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-slate-400 dark:fill-slate-500 font-mono text-[9px]"
                  >
                    {lat}°N
                  </text>
                </g>
              );
            })}

            {lonGrid.map((lon) => {
              const { x } = project(LAT_MIN, lon);
              return (
                <g key={`lon-${lon}`}>
                  <line
                    x1={x}
                    x2={x}
                    y1={pad.top}
                    y2={pad.top + plotH}
                    className="stroke-slate-200/80 dark:stroke-slate-800/80"
                    strokeWidth="1"
                    strokeDasharray="2 3"
                  />
                  <text
                    x={x}
                    y={height - 8}
                    textAnchor="middle"
                    className="fill-slate-400 dark:fill-slate-500 font-mono text-[9px]"
                  >
                    {lon}°E
                  </text>
                </g>
              );
            })}

            {/* Subcontinental Landmass */}
            <path
              d={indiaPath}
              className="fill-white dark:fill-slate-900 stroke-slate-300 dark:stroke-slate-700"
              strokeWidth="1.25"
              strokeLinejoin="round"
            />

            {/* Geodesic Control Vectors from Roorkee */}
            {showControlLinks &&
              stations
                .filter((s) => !s.station.isControl)
                .map((st) => {
                  const pt = project(st.station.latitude, st.station.longitude);
                  const isFocused = st.station.id === selectedStationId || st.station.id === hoveredId;
                  return (
                    <line
                      key={`link-${st.station.id}`}
                      x1={controlCoord.x}
                      y1={controlCoord.y}
                      x2={pt.x}
                      y2={pt.y}
                      stroke={isFocused ? '#0284C7' : '#94A3B8'}
                      strokeOpacity={isFocused ? 0.8 : 0.25}
                      strokeWidth={isFocused ? 1.75 : 1}
                      strokeDasharray={isFocused ? '5 3' : '3 4'}
                    />
                  );
                })}

            {/* Station Plume Halos, Wind Vectors, and Nodes */}
            {stations.map((st) => {
              const { x, y } = project(st.station.latitude, st.station.longitude);
              const vis = getNaqiVisual(st.current.naqiCategory);
              const isSelected = st.station.id === selectedStationId;
              const isHovered = st.station.id === hoveredId;

              const rawVal = plumeMetric === 'aqi' ? st.current.aqi : st.current.pm25;
              const maxScale = plumeMetric === 'aqi' ? 400 : 180;
              const haloRadius = 11 + Math.min(1, rawVal / maxScale) * 18;

              // Downwind vector (windDirectionDeg is meteorological "from", so +180 deg = blowing toward)
              const downwindRad = (((st.meteorology.windDirectionDeg + 180) % 360) * Math.PI) / 180;
              const arrowLen = Math.min(34, Math.max(12, st.meteorology.windSpeedKmh * 1.9));
              const endX = x + Math.sin(downwindRad) * arrowLen;
              const endY = y - Math.cos(downwindRad) * arrowLen;

              // Label offset to prevent overlap between Delhi & Roorkee
              const labelOffset =
                st.station.id === 'roorkee'
                  ? { dx: 12, dy: -8, anchor: 'start' as const }
                  : st.station.id === 'delhi'
                    ? { dx: -12, dy: 4, anchor: 'end' as const }
                    : st.station.id === 'mumbai'
                      ? { dx: -12, dy: 4, anchor: 'end' as const }
                      : { dx: 12, dy: 4, anchor: 'start' as const };

              return (
                <g
                  key={st.station.id}
                  onClick={() => onSelectStation(st.station.id)}
                  onMouseEnter={() => setHoveredId(st.station.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  className="cursor-pointer"
                >
                  {/* Dispersion Halo */}
                  <circle
                    cx={x}
                    cy={y}
                    r={haloRadius}
                    fill={vis.strokeHex}
                    fillOpacity={isSelected || isHovered ? 0.24 : 0.14}
                    stroke={vis.strokeHex}
                    strokeOpacity={isSelected ? 0.85 : 0.35}
                    strokeWidth={isSelected ? 1.5 : 1}
                  />

                  {/* Wind Dispersion Vector */}
                  {showWindVectors && (
                    <g>
                      <line
                        x1={x}
                        y1={y}
                        x2={endX}
                        y2={endY}
                        className="stroke-slate-700 dark:stroke-slate-300"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                      />
                      <circle
                        cx={endX}
                        cy={endY}
                        r="2.2"
                        className="fill-slate-700 dark:fill-slate-300"
                      />
                    </g>
                  )}

                  {/* Station Core Marker */}
                  <circle
                    cx={x}
                    cy={y}
                    r={isSelected ? 6.5 : 5}
                    fill={st.station.isControl ? '#0284C7' : vis.strokeHex}
                    className="stroke-white dark:stroke-slate-950"
                    strokeWidth="2"
                  />

                  {/* Station Label */}
                  <text
                    x={x + labelOffset.dx}
                    y={y + labelOffset.dy}
                    textAnchor={labelOffset.anchor}
                    className={`text-[11px] font-medium ${
                      isSelected
                        ? 'fill-slate-950 dark:fill-white font-semibold'
                        : 'fill-slate-700 dark:fill-slate-300'
                    }`}
                  >
                    {st.station.name}
                    {st.station.isControl ? ' [C]' : ''}
                  </text>
                  <text
                    x={x + labelOffset.dx}
                    y={y + labelOffset.dy + 11}
                    textAnchor={labelOffset.anchor}
                    className="fill-slate-500 dark:fill-slate-400 font-mono text-[9.5px]"
                  >
                    {plumeMetric === 'aqi'
                      ? `${st.current.aqi} NAQI`
                      : `${st.current.pm25} µg/m³`}
                  </text>
                </g>
              );
            })}
          </svg>

          {/* Compact Map Legend & Hover HUD */}
          <div className="pt-2 mt-1 border-t border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400 px-1">
            <span>
              {inspectedStation.station.name}: {inspectedStation.station.latitude.toFixed(2)}°N, {inspectedStation.station.longitude.toFixed(2)}°E · {inspectedStation.meteorology.windSpeedKmh} km/h {inspectedStation.meteorology.windCompass}
            </span>
            <span>Halo = {plumeMetric === 'aqi' ? 'NAQI intensity' : 'PM2.5 load'}</span>
          </div>
        </div>

        {/* Right: Spatial Gradient & Topographic Dispersion Readout */}
        <div className="lg:col-span-5 flex flex-col justify-between space-y-5">
          {/* Selected Airshed Spatial Telemetry */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Spatial Vector · {activeStation.station.name}
              </span>
              <span className="text-xs font-mono tabular-nums text-sky-700 dark:text-sky-400">
                {activeStation.station.elevationM} m ASL
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <div className="text-slate-400">Topographic Regime</div>
                <div className="font-medium text-slate-800 dark:text-slate-200 mt-0.5">
                  {getTerrainClass(activeStation.station.elevationM)}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Distance vs Roorkee Control</div>
                <div className="font-mono font-medium text-slate-800 dark:text-slate-200 mt-0.5 tabular-nums">
                  {activeStation.station.isControl
                    ? '0 km (Control Origin)'
                    : `${distanceToControl} km ${bearingFromControl}`}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Advection Vector</div>
                <div className="font-mono font-medium text-slate-800 dark:text-slate-200 mt-0.5 tabular-nums">
                  {activeStation.meteorology.windSpeedKmh} km/h from {activeStation.meteorology.windCompass} ({activeStation.meteorology.windDirectionDeg}°)
                </div>
              </div>
              <div>
                <div className="text-slate-400">Spatial Delta vs Control</div>
                <div className="font-mono font-medium text-slate-800 dark:text-slate-200 mt-0.5 tabular-nums">
                  {activeStation.station.isControl
                    ? 'Reference (1.00x)'
                    : `${formatSigned(activeStation.vsControl.aqiDiff)} NAQI · ${formatSigned(activeStation.vsControl.pm25Diff)} µg/m³`}
                </div>
              </div>
            </div>
          </div>

          {/* 7-Station Spatial Gradient Ranking */}
          <div className="flex-1 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
                <span>Cross-Airshed Spatial Gradient ({plumeMetric === 'aqi' ? 'NAQI' : 'PM2.5'})</span>
                <span className="font-mono font-normal">High → Low</span>
              </div>

              <div className="space-y-2.5">
                {sortedByMetric.map((st) => {
                  const val = plumeMetric === 'aqi' ? st.current.aqi : st.current.pm25;
                  const pct = Math.max(4, Math.round((val / maxBarVal) * 100));
                  const vis = getNaqiVisual(st.current.naqiCategory);
                  const isSelected = st.station.id === selectedStationId;

                  return (
                    <button
                      key={st.station.id}
                      type="button"
                      onClick={() => onSelectStation(st.station.id)}
                      className={`w-full text-left group rounded-lg p-1.5 -mx-1.5 transition-colors ${
                        isSelected
                          ? 'bg-sky-50/70 dark:bg-sky-950/30'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {st.station.name}
                          {st.station.isControl ? (
                            <span className="ml-1.5 font-mono text-[11px] text-sky-700 dark:text-sky-400">
                              [Control]
                            </span>
                          ) : null}
                        </span>
                        <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {val}
                          {plumeMetric === 'pm25' ? ' µg/m³' : ' NAQI'} · {st.meteorology.windSpeedKmh} km/h
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${vis.barClass}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
