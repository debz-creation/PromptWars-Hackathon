import React, { useState } from 'react';
import type { StationTelemetry } from '../types/airQuality.ts';

interface PollutantRadarChartProps {
  station: StationTelemetry;
  control: StationTelemetry;
  baselineLabel?: string;
}

interface AxisSpec {
  key: 'pm25' | 'pm10' | 'no2' | 'so2' | 'o3' | 'co';
  label: string;
  unit: string;
  cpcbLimit: number; // CPCB 24h / 8h Satisfactory upper bound for normalization
}

const AXES: AxisSpec[] = [
  { key: 'pm25', label: 'PM2.5', unit: 'µg/m³', cpcbLimit: 60 },
  { key: 'pm10', label: 'PM10', unit: 'µg/m³', cpcbLimit: 100 },
  { key: 'no2', label: 'NO₂', unit: 'µg/m³', cpcbLimit: 80 },
  { key: 'so2', label: 'SO₂', unit: 'µg/m³', cpcbLimit: 80 },
  { key: 'o3', label: 'O₃', unit: 'µg/m³', cpcbLimit: 100 },
  { key: 'co', label: 'CO', unit: 'mg/m³', cpcbLimit: 2.0 },
];

export const PollutantRadarChart: React.FC<PollutantRadarChartProps> = ({
  station,
  control,
  baselineLabel,
}) => {
  const [hoveredAxis, setHoveredAxis] = useState<number | null>(null);
  const isSameAsControl = station.station.id === control.station.id;
  const resolvedBaselineLabel =
    baselineLabel ?? (control.station.isAggregate ? '7-City Avg' : `${control.station.name} Control`);
  const shortBaseline = control.station.isAggregate ? '7-City Avg' : control.station.name;

  const size = 340;
  const cx = size / 2;
  const cy = size / 2;
  const maxR = 112;

  // Determine dynamic scale factor if a city exceeds 2x CPCB Satisfactory
  const maxRatio = Math.max(
    1.5,
    ...AXES.map((a) => station.current[a.key] / a.cpcbLimit),
    ...AXES.map((a) => control.current[a.key] / a.cpcbLimit)
  );
  const scaleCeil = Math.min(5, Math.ceil(maxRatio * 2) / 2);

  const getPoint = (axisIndex: number, rawValue: number, cpcbLimit: number) => {
    const angle = (Math.PI * 2 * axisIndex) / AXES.length - Math.PI / 2;
    const norm = Math.min(1, rawValue / (cpcbLimit * scaleCeil));
    const r = Math.max(8, norm * maxR);
    return {
      x: cx + r * Math.cos(angle),
      y: cy + r * Math.sin(angle),
      ratioToLimit: Math.round((rawValue / cpcbLimit) * 100),
    };
  };

  const stationPoly = AXES.map((a, i) => getPoint(i, station.current[a.key], a.cpcbLimit));
  const controlPoly = AXES.map((a, i) => getPoint(i, control.current[a.key], a.cpcbLimit));

  const rings = [0.25, 0.5, 0.75, 1];

  const ringPoints = (fraction: number) =>
    AXES.map((_, i) => {
      const angle = (Math.PI * 2 * i) / AXES.length - Math.PI / 2;
      const r = maxR * fraction;
      return `${(cx + r * Math.cos(angle)).toFixed(1)},${(cy + r * Math.sin(angle)).toFixed(1)}`;
    }).join(' ');

  const activeAxis = hoveredAxis !== null ? AXES[hoveredAxis] : null;

  return (
    <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between h-full">
      <div className="pb-3 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            6-Species Pollutant Calibration
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Normalized to CPCB Satisfactory ceiling (scale 0–{scaleCeil}x)
          </p>
        </div>
      </div>

      <div className="flex flex-col items-center justify-center my-2">
        <svg
          viewBox={`0 0 ${size} ${size}`}
          className="w-full max-w-[300px] h-auto select-none"
          role="img"
          aria-label="Six pollutant radar calibration chart"
        >
          {/* Polygonal Grid Rings */}
          {rings.map((frac, rIdx) => (
            <polygon
              key={rIdx}
              points={ringPoints(frac)}
              fill="none"
              className="stroke-slate-200 dark:stroke-slate-800"
              strokeWidth="1"
            />
          ))}

          {/* CPCB 1.0x reference ring */}
          <polygon
            points={ringPoints(1 / scaleCeil)}
            fill="none"
            className="stroke-amber-400/70 dark:stroke-amber-600/60"
            strokeWidth="1"
            strokeDasharray="3 3"
          />

          {/* Radial Axes + Labels */}
          {AXES.map((axis, i) => {
            const angle = (Math.PI * 2 * i) / AXES.length - Math.PI / 2;
            const endX = cx + maxR * Math.cos(angle);
            const endY = cy + maxR * Math.sin(angle);
            const labelR = maxR + 24;
            const lblX = cx + labelR * Math.cos(angle);
            const lblY = cy + labelR * Math.sin(angle);

            return (
              <g
                key={axis.key}
                onMouseEnter={() => setHoveredAxis(i)}
                onMouseLeave={() => setHoveredAxis(null)}
                className="cursor-pointer"
              >
                <line
                  x1={cx}
                  y1={cy}
                  x2={endX}
                  y2={endY}
                  className="stroke-slate-200 dark:stroke-slate-800"
                  strokeWidth="1"
                />
                <text
                  x={lblX}
                  y={lblY + 3}
                  textAnchor="middle"
                  className={`font-mono text-[11px] font-semibold transition-colors ${
                    hoveredAxis === i
                      ? 'fill-sky-600 dark:fill-sky-400'
                      : 'fill-slate-600 dark:fill-slate-300'
                  }`}
                >
                  {axis.label}
                </text>
              </g>
            );
          })}

          {/* Baseline Control Polygon */}
          {!isSameAsControl && (
            <polygon
              points={controlPoly.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
              fill="rgba(100, 116, 139, 0.10)"
              stroke="#64748B"
              strokeWidth="1.5"
              strokeDasharray="4 3"
            />
          )}

          {/* Selected Station Polygon */}
          <polygon
            points={stationPoly.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
            fill="rgba(2, 132, 199, 0.18)"
            stroke="#0284C7"
            strokeWidth="2"
          />

          {/* Interactive Vertices */}
          {stationPoly.map((pt, i) => (
            <circle
              key={i}
              cx={pt.x}
              cy={pt.y}
              r={hoveredAxis === i ? 5 : 3.5}
              className="fill-sky-600 stroke-white dark:stroke-slate-900 cursor-pointer"
              strokeWidth="1.5"
              onMouseEnter={() => setHoveredAxis(i)}
              onMouseLeave={() => setHoveredAxis(null)}
            />
          ))}
        </svg>
      </div>

      {/* Vertex readout bar */}
      <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
        {activeAxis ? (
          <div className="flex items-center justify-between text-xs font-mono tabular-nums">
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              {activeAxis.label} (Limit {activeAxis.cpcbLimit} {activeAxis.unit})
            </span>
            <span className="text-sky-700 dark:text-sky-400">
              {station.station.name}: {station.current[activeAxis.key]} vs {shortBaseline}: {control.current[activeAxis.key]}
            </span>
          </div>
        ) : (
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-2">
              <span className="w-3 h-3 rounded-xs bg-sky-600/20 border border-sky-600 inline-block" />
              <span>{station.station.name}</span>
            </span>
            {!isSameAsControl && (
              <span className="inline-flex items-center gap-2">
                <span className="w-3 h-3 rounded-xs bg-slate-500/15 border border-dashed border-slate-500 inline-block" />
                <span>{resolvedBaselineLabel}</span>
              </span>
            )}
            <span className="font-mono text-[11px]">Dashed ring = 1.0x CPCB</span>
          </div>
        )}
      </div>
    </div>
  );
};
