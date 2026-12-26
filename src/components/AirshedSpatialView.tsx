import React, { useMemo, useState } from 'react';
import { geoContains, geoGraticule, geoMercator, geoPath } from 'd3-geo';
import * as topojson from 'topojson-client';
import type { FeatureCollection, Geometry } from 'geojson';
import type { GeometryCollection, MultiPolygon, Polygon, Topology } from 'topojson-specification';
import indiaTopoData from '../data/india-states.topo.json';
import type { StationId, StationTelemetry } from '../types/airQuality.ts';
import { formatSigned, getNaqiVisual } from '../utils/naqi.ts';

type PlumeMetric = 'aqi' | 'pm25';

interface StateProperties {
  st_nm: string;
  st_code?: string;
}

interface AirshedSpatialViewProps {
  stations: StationTelemetry[];
  selectedStationId: StationId;
  controlStation: StationTelemetry;
  baselineLabel?: string;
  onSelectStation: (id: StationId) => void;
}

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
  baselineLabel,
  onSelectStation,
}) => {
  const resolvedBaselineLabel =
    baselineLabel ??
    (controlStation.station.isAggregate ? '7-City Avg' : `${controlStation.station.name} Control`);
  const [plumeMetric, setPlumeMetric] = useState<PlumeMetric>('aqi');
  const [showWindVectors, setShowWindVectors] = useState(true);
  const [showControlLinks, setShowControlLinks] = useState(true);
  const [showStateBorders, setShowStateBorders] = useState(true);
  const [hoveredId, setHoveredId] = useState<StationId | null>(null);
  const [hoveredState, setHoveredState] = useState<string | null>(null);

  const width = 560;
  const height = 600;

  const {
    projection,
    stateFeatures,
    statePaths,
    countryOutlinePath,
    graticulePath,
    latLabels,
    lonLabels,
  } = useMemo(() => {
    const topology = indiaTopoData as unknown as Topology<{
      states: GeometryCollection<StateProperties>;
    }>;

    const statesFc = topojson.feature(
      topology,
      topology.objects.states
    ) as FeatureCollection<Geometry, StateProperties>;

    const stateGeometries = topology.objects.states.geometries.filter(
      (g): g is Polygon<StateProperties> | MultiPolygon<StateProperties> =>
        g.type === 'Polygon' || g.type === 'MultiPolygon'
    );
    const mergedCountry = topojson.merge(topology, stateGeometries);

    const proj = geoMercator().fitExtent(
      [
        [34, 20],
        [width - 20, height - 28],
      ],
      statesFc
    );

    const pathGen = geoPath(proj);

    const grat = geoGraticule()
      .extent([
        [66, 6],
        [99, 38],
      ])
      .step([5, 5]);

    const paths = statesFc.features.map((feature, idx) => ({
      id: `${feature.properties?.st_code ?? idx}-${feature.properties?.st_nm ?? 'state'}`,
      name: feature.properties?.st_nm ?? 'India',
      d: pathGen(feature) ?? '',
      feature,
    }));

    const lats = [10, 15, 20, 25, 30, 35].map((lat) => {
      const pt = proj([68.0, lat]);
      return { lat, y: pt ? pt[1] : 0 };
    });

    const lons = [70, 75, 80, 85, 90, 95].map((lon) => {
      const pt = proj([lon, 6.7]);
      return { lon, x: pt ? pt[0] : 0 };
    });

    return {
      projection: proj,
      stateFeatures: statesFc.features,
      statePaths: paths,
      countryOutlinePath: pathGen(mergedCountry) ?? '',
      graticulePath: pathGen(grat()) ?? '',
      latLabels: lats,
      lonLabels: lons,
    };
  }, []);

  const activeStation =
    stations.find((s) => s.station.id === selectedStationId) ?? stations[0];
  const inspectedStation =
    stations.find((s) => s.station.id === hoveredId) ?? activeStation;

  const activeStateName = useMemo(() => {
    const match = stateFeatures.find((f) =>
      geoContains(f, [inspectedStation.station.longitude, inspectedStation.station.latitude])
    );
    return match?.properties?.st_nm ?? '';
  }, [stateFeatures, inspectedStation]);

  const isSameAsControl = activeStation.station.id === controlStation.station.id;
  const controlLat = controlStation.station.isAggregate ? 21.14 : controlStation.station.latitude;
  const controlLon = controlStation.station.isAggregate ? 79.09 : controlStation.station.longitude;

  const controlPt = projection([controlLon, controlLat]) ?? [0, 0];

  const distanceToControl = isSameAsControl
    ? 0
    : haversineKm(
        controlLat,
        controlLon,
        activeStation.station.latitude,
        activeStation.station.longitude
      );

  const bearingFromControl = isSameAsControl
    ? 'Baseline'
    : compassBearing(
        controlLat,
        controlLon,
        activeStation.station.latitude,
        activeStation.station.longitude
      );

  const deltaAqi = activeStation.current.aqi - controlStation.current.aqi;
  const deltaPm25 = Math.round((activeStation.current.pm25 - controlStation.current.pm25) * 10) / 10;

  const isInMapBounds = (pt: [number, number] | null): pt is [number, number] =>
    Boolean(pt && pt[0] >= -8 && pt[0] <= width + 8 && pt[1] >= -8 && pt[1] <= height + 8);

  const offMapStations = stations.filter(
    (s) => !isInMapBounds(projection([s.station.longitude, s.station.latitude]))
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
            Mercator-projected map of India (36 states &amp; UTs) · Click any station node to inspect atmospheric dispersion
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
            onClick={() => setShowStateBorders((v) => !v)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              showStateBorders
                ? 'bg-slate-900 dark:bg-slate-100 border-slate-900 dark:border-slate-100 text-white dark:text-slate-900'
                : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
            }`}
          >
            State Borders
          </button>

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
        {/* Left: Mercator-Projected SVG Map of India */}
        <div className="lg:col-span-7 bg-slate-50/70 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex flex-col justify-between">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full max-h-[540px] h-auto mx-auto select-none"
            role="img"
            aria-label={`Mercator spatial airshed map of India showing ${stations.length} urban air quality stations`}
          >
            {/* Geographic Graticule */}
            <path
              d={graticulePath}
              fill="none"
              className="stroke-slate-200/80 dark:stroke-slate-800/80"
              strokeWidth="0.75"
              strokeDasharray="2 3"
            />

            {/* Coordinate Ticks */}
            {latLabels.map(({ lat, y }) => (
              <text
                key={`lat-${lat}`}
                x={28}
                y={y + 3}
                textAnchor="end"
                className="fill-slate-400 dark:fill-slate-500 font-mono text-[9px]"
              >
                {lat}°N
              </text>
            ))}

            {lonLabels.map(({ lon, x }) => (
              <text
                key={`lon-${lon}`}
                x={x}
                y={height - 8}
                textAnchor="middle"
                className="fill-slate-400 dark:fill-slate-500 font-mono text-[9px]"
              >
                {lon}°E
              </text>
            ))}

            {/* Individual Indian States & Union Territories */}
            <g>
              {statePaths.map((st) => {
                const isStationState = st.name === activeStateName;
                const isHoveredState = st.name === hoveredState;
                return (
                  <path
                    key={st.id}
                    d={st.d}
                    onMouseEnter={() => setHoveredState(st.name)}
                    onMouseLeave={() => setHoveredState(null)}
                    className={`transition-colors ${
                      isStationState
                        ? 'fill-sky-50/90 dark:fill-sky-950/35'
                        : isHoveredState
                          ? 'fill-slate-100 dark:fill-slate-800/70'
                          : 'fill-white dark:fill-slate-900'
                    } ${
                      showStateBorders
                        ? 'stroke-slate-200 dark:stroke-slate-800'
                        : 'stroke-transparent'
                    }`}
                    strokeWidth={showStateBorders ? 0.65 : 0}
                    strokeLinejoin="round"
                  />
                );
              })}
            </g>

            {/* National Coastline & External Border Silhouette */}
            <path
              d={countryOutlinePath}
              fill="none"
              className="stroke-slate-400 dark:stroke-slate-600 pointer-events-none"
              strokeWidth="1.25"
              strokeLinejoin="round"
            />

            {/* Geodesic Control Vectors from active baseline */}
            {showControlLinks &&
              stations
                .filter((s) => s.station.id !== controlStation.station.id)
                .map((st) => {
                  const pt = projection([st.station.longitude, st.station.latitude]);
                  if (!isInMapBounds(pt)) return null;
                  const isFocused =
                    st.station.id === selectedStationId || st.station.id === hoveredId;
                  return (
                    <line
                      key={`link-${st.station.id}`}
                      x1={controlPt[0]}
                      y1={controlPt[1]}
                      x2={pt[0]}
                      y2={pt[1]}
                      stroke={isFocused ? '#0284C7' : '#94A3B8'}
                      strokeOpacity={isFocused ? 0.85 : 0.3}
                      strokeWidth={isFocused ? 1.75 : 1}
                      strokeDasharray={isFocused ? '5 3' : '3 4'}
                      className="pointer-events-none"
                    />
                  );
                })}

            {/* Aggregate 7-City Centroid Origin Marker */}
            {controlStation.station.isAggregate && showControlLinks && (
              <g className="pointer-events-none">
                <circle
                  cx={controlPt[0]}
                  cy={controlPt[1]}
                  r="11"
                  fill="none"
                  stroke="#0284C7"
                  strokeWidth="1.25"
                  strokeDasharray="3 2"
                  strokeOpacity="0.7"
                />
                <circle
                  cx={controlPt[0]}
                  cy={controlPt[1]}
                  r="4"
                  fill="#0284C7"
                  className="stroke-white dark:stroke-slate-950"
                  strokeWidth="1.5"
                />
                <text
                  x={controlPt[0]}
                  y={controlPt[1] - 14}
                  textAnchor="middle"
                  className="fill-sky-700 dark:fill-sky-400 font-mono text-[9.5px] font-semibold"
                >
                  7-City Avg
                </text>
              </g>
            )}

            {/* Station Plume Halos, Wind Vectors, and Nodes */}
            {stations.map((st) => {
              const pt = projection([st.station.longitude, st.station.latitude]);
              if (!isInMapBounds(pt)) return null;
              const [x, y] = pt;
              const vis = getNaqiVisual(st.current.naqiCategory);
              const isSelected = st.station.id === selectedStationId;
              const isHovered = st.station.id === hoveredId;

              const rawVal = plumeMetric === 'aqi' ? st.current.aqi : st.current.pm25;
              const maxScale = plumeMetric === 'aqi' ? 400 : 180;
              const haloRadius = 11 + Math.min(1, rawVal / maxScale) * 20;

              // Downwind vector (meteorological windDirectionDeg = "from", so +180 deg = blowing toward)
              const downwindRad = (((st.meteorology.windDirectionDeg + 180) % 360) * Math.PI) / 180;
              const arrowLen = Math.min(34, Math.max(12, st.meteorology.windSpeedKmh * 1.9));
              const endX = x + Math.sin(downwindRad) * arrowLen;
              const endY = y - Math.cos(downwindRad) * arrowLen;

              // Clean non-overlapping label placement on Mercator India
              const labelOffset =
                st.station.id === 'roorkee'
                  ? { dx: 11, dy: -7, anchor: 'start' as const }
                  : st.station.id === 'delhi'
                    ? { dx: -11, dy: 4, anchor: 'end' as const }
                    : st.station.id === 'mumbai'
                      ? { dx: -11, dy: 4, anchor: 'end' as const }
                      : st.station.id === 'bangalore'
                        ? { dx: -11, dy: 4, anchor: 'end' as const }
                        : st.station.id === 'hyderabad'
                          ? { dx: 11, dy: -4, anchor: 'start' as const }
                          : { dx: 11, dy: 4, anchor: 'start' as const };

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
                    fillOpacity={isSelected || isHovered ? 0.26 : 0.15}
                    stroke={vis.strokeHex}
                    strokeOpacity={isSelected ? 0.9 : 0.4}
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
                        : 'fill-slate-800 dark:fill-slate-200'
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
              {inspectedStation.station.name}
              {activeStateName ? ` (${activeStateName})` : ''}:{' '}
              {inspectedStation.station.latitude.toFixed(2)}°N,{' '}
              {inspectedStation.station.longitude.toFixed(2)}°E ·{' '}
              {inspectedStation.meteorology.windSpeedKmh} km/h{' '}
              {inspectedStation.meteorology.windCompass}
            </span>
            <span>
              {hoveredState
                ? `Region: ${hoveredState}`
                : offMapStations.length > 0
                  ? `${offMapStations.length} outside India bounds (listed right)`
                  : `Halo = ${plumeMetric === 'aqi' ? 'NAQI intensity' : 'PM2.5 load'}`}
            </span>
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
                <div className="text-slate-400">Distance vs {resolvedBaselineLabel}</div>
                <div className="font-mono font-medium text-slate-800 dark:text-slate-200 mt-0.5 tabular-nums">
                  {isSameAsControl
                    ? '0 km (Control Origin)'
                    : `${distanceToControl} km ${bearingFromControl}${controlStation.station.isAggregate ? ' of centroid' : ''}`}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Advection Vector</div>
                <div className="font-mono font-medium text-slate-800 dark:text-slate-200 mt-0.5 tabular-nums">
                  {activeStation.meteorology.windSpeedKmh} km/h from{' '}
                  {activeStation.meteorology.windCompass} ({activeStation.meteorology.windDirectionDeg}°)
                </div>
              </div>
              <div>
                <div className="text-slate-400">Spatial Delta vs {resolvedBaselineLabel}</div>
                <div className="font-mono font-medium text-slate-800 dark:text-slate-200 mt-0.5 tabular-nums">
                  {isSameAsControl
                    ? 'Reference (1.00x)'
                    : `${formatSigned(deltaAqi)} NAQI · ${formatSigned(deltaPm25)} µg/m³`}
                </div>
              </div>
            </div>
          </div>

          {/* 7-Station Spatial Gradient Ranking */}
          <div className="flex-1 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
                <span>
                  Cross-Airshed Spatial Gradient ({plumeMetric === 'aqi' ? 'NAQI' : 'PM2.5'})
                </span>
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
                          ) : st.station.isCustom ? (
                            <span className="ml-1.5 font-mono text-[11px] text-indigo-600 dark:text-indigo-400">
                              [Custom]
                            </span>
                          ) : null}
                        </span>
                        <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {val}
                          {plumeMetric === 'pm25' ? ' µg/m³' : ' NAQI'} ·{' '}
                          {st.meteorology.windSpeedKmh} km/h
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
