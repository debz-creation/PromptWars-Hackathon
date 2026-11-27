import React, { useMemo, useState } from 'react';
import { ArrowUpDown } from 'lucide-react';
import type { StationId, StationTelemetry } from '../types/airQuality.ts';
import { formatSigned, getNaqiVisual } from '../utils/naqi.ts';

type SortKey = 'aqi' | 'pm25' | 'pm10' | 'no2' | 'wind' | 'delta';

interface StationMatrixTableProps {
  stations: StationTelemetry[];
  selectedStationId: StationId;
  onSelectStation: (id: StationId) => void;
}

export const StationMatrixTable: React.FC<StationMatrixTableProps> = ({
  stations,
  selectedStationId,
  onSelectStation,
}) => {
  const [sortKey, setSortKey] = useState<SortKey>('aqi');
  const [sortAsc, setSortAsc] = useState(false);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc(!sortAsc);
    } else {
      setSortKey(key);
      setSortAsc(false);
    }
  };

  const sorted = useMemo(() => {
    const copy = [...stations];
    copy.sort((a, b) => {
      const getVal = (s: StationTelemetry): number => {
        switch (sortKey) {
          case 'aqi':
            return s.current.aqi;
          case 'pm25':
            return s.current.pm25;
          case 'pm10':
            return s.current.pm10;
          case 'no2':
            return s.current.no2;
          case 'wind':
            return s.meteorology.windSpeedKmh;
          case 'delta':
            return s.vsControl.aqiDiff;
        }
      };
      const diff = getVal(a) - getVal(b);
      return sortAsc ? diff : -diff;
    });
    return copy;
  }, [stations, sortKey, sortAsc]);

  const SortHeader: React.FC<{ label: string; k: SortKey; align?: 'left' | 'right' }> = ({
    label,
    k,
    align = 'right',
  }) => (
    <th
      className={`py-2.5 px-3 text-xs font-medium text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 whitespace-nowrap ${
        align === 'right' ? 'text-right' : 'text-left'
      }`}
    >
      <button
        type="button"
        onClick={() => handleSort(k)}
        className={`inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 transition-colors ${
          sortKey === k ? 'text-sky-700 dark:text-sky-400 font-semibold' : ''
        }`}
      >
        <span>{label}</span>
        <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
      </button>
    </th>
  );

  return (
    <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            7-Station Comparative Airshed Matrix
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Indian metro hubs benchmarked against Roorkee control baseline · Click any row to inspect
          </p>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="bg-slate-50/70 dark:bg-slate-950/40">
              <th className="py-2.5 px-4 text-left text-xs font-medium text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 whitespace-nowrap">
                Station & Zone
              </th>
              <SortHeader label="NAQI" k="aqi" />
              <th className="py-2.5 px-3 text-left text-xs font-medium text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 whitespace-nowrap">
                Status
              </th>
              <SortHeader label="PM2.5 (µg/m³)" k="pm25" />
              <SortHeader label="PM10 (µg/m³)" k="pm10" />
              <SortHeader label="NO₂ (µg/m³)" k="no2" />
              <th className="py-2.5 px-3 text-right text-xs font-medium text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 whitespace-nowrap">
                SO₂ / O₃
              </th>
              <SortHeader label="Wind · BLH" k="wind" />
              <SortHeader label="Δ vs Roorkee" k="delta" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {sorted.map((st) => {
              const vis = getNaqiVisual(st.current.naqiCategory);
              const isSelected = st.station.id === selectedStationId;
              return (
                <tr
                  key={st.station.id}
                  onClick={() => onSelectStation(st.station.id)}
                  className={`cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-sky-50/70 dark:bg-sky-950/30'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <td className="py-3 px-4 whitespace-nowrap">
                    <div className="flex flex-col">
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {st.station.name}
                        {st.station.isControl ? (
                          <span className="ml-2 text-xs font-mono text-sky-700 dark:text-sky-400">
                            [Control]
                          </span>
                        ) : null}
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {st.station.region} · {st.station.zoneLabel}
                      </span>
                    </div>
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {st.current.aqi}
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    <span className={`text-xs font-medium ${vis.textClass}`}>
                      {vis.glyph} {vis.label}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {st.current.pm25.toFixed(1)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {st.current.pm10.toFixed(1)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {st.current.no2.toFixed(1)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {st.current.so2.toFixed(1)} / {st.current.o3.toFixed(0)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {st.meteorology.windSpeedKmh.toFixed(1)} km/h · {st.meteorology.boundaryLayerHeightM} m
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                    {st.station.isControl ? (
                      <span className="text-slate-500 dark:text-slate-400">Baseline (0)</span>
                    ) : (
                      <span
                        className={
                          st.vsControl.aqiDiff > 0
                            ? 'text-orange-700 dark:text-orange-400 font-medium'
                            : 'text-emerald-700 dark:text-emerald-400 font-medium'
                        }
                      >
                        {formatSigned(st.vsControl.aqiDiff)} ({st.vsControl.aqiRatio.toFixed(2)}x)
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
