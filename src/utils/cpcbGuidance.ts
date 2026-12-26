import type { HealthAdvisoryResponse, HealthProfileId, StationTelemetry } from '../types/airQuality.ts';

const PROFILE_META: Record<HealthProfileId, { label: string; sensitivityBoost: number }> = {
  general: { label: 'General Adult Commuter', sensitivityBoost: 0 },
  respiratory: { label: 'Asthma / COPD / Respiratory', sensitivityBoost: 1 },
  cardiac_elderly: { label: 'Elderly (65+) / Cardiac Risk', sensitivityBoost: 1 },
  child_school: { label: 'Child / School Activity', sensitivityBoost: 1 },
  outdoor_athlete: { label: 'Outdoor Runner / Athlete', sensitivityBoost: 0.7 },
};

function computeRiskLevel(
  aqi: number,
  sensitivityBoost: number
): HealthAdvisoryResponse['riskLevel'] {
  const effective = aqi + sensitivityBoost * 45;
  if (effective <= 65) return 'Low';
  if (effective <= 135) return 'Moderate';
  if (effective <= 220) return 'Elevated';
  if (effective <= 325) return 'High';
  return 'Critical';
}

export function buildCpcbBaselineGuidance(
  station: StationTelemetry,
  baseline: StationTelemetry,
  profileId: HealthProfileId
): HealthAdvisoryResponse {
  const meta = PROFILE_META[profileId] ?? PROFILE_META.general;
  const aqi = station.current.aqi;
  const pm25 = station.current.pm25;
  const blh = station.meteorology.boundaryLayerHeightM;
  const wind = station.meteorology.windSpeedKmh;
  const rh = station.meteorology.humidityPct;
  const dominant = station.current.dominantPollutant;
  const riskLevel = computeRiskLevel(aqi, meta.sensitivityBoost);
  const f48 = station.forecast48h;
  const bestWin = f48?.summary.bestOutdoorWindow || 'Early afternoon (13:00–16:00 IST)';
  const bestAvg = f48?.summary.bestWindowAvgAqi ?? aqi;

  const isSameAsBaseline = station.station.id === baseline.station.id;
  const aqiDiff = station.current.aqi - baseline.current.aqi;
  const aqiRatio = (station.current.aqi / Math.max(1, baseline.current.aqi)).toFixed(2);
  const pm25Diff = Math.round((station.current.pm25 - baseline.current.pm25) * 10) / 10;

  let summary = '';
  let maskAndFiltration = '';
  let indoorVentilation = '';
  let actionItems: string[] = [];

  if (aqi <= 50) {
    summary = `${station.station.name} is currently in the CPCB Good band (NAQI ${aqi}, PM2.5 ${pm25.toFixed(1)} µg/m³). Minimal ambient inhalation risk for ${meta.label.toLowerCase()}.`;
    maskAndFiltration = 'No respiratory mask required for routine outdoor travel. Standard indoor air circulation is adequate.';
    indoorVentilation = `Favorable ambient air (${wind} km/h wind). Open windows freely for cross-ventilation throughout the day.`;
    actionItems = [
      'Normal outdoor activity and exercise are safe across daytime and evening hours.',
      `Keep monitoring ${dominant} levels if heading into dense traffic corridors.`,
      'Use natural ventilation to refresh indoor CO₂ levels.',
      `Review 48h peak outlook (${f48.summary.peakAqi} NAQI at ${f48.summary.peakTimeLabel}) before planning extended trips.`,
    ];
  } else if (aqi <= 100) {
    summary = `${station.station.name} sits in the Satisfactory band (NAQI ${aqi}), though PM2.5 (${pm25.toFixed(1)} µg/m³) is ${station.whoExceedances.pm25Multiple}x the WHO 24h guideline. Sensitive groups should pace heavy exertion.`;
    maskAndFiltration =
      profileId === 'respiratory' || profileId === 'cardiac_elderly'
        ? 'Consider a light N95/FFP2 mask along busy arterial roads during peak traffic hours.'
        : 'Mask optional for general commuters; use N95 during dusty roadside commutes or prolonged exposure.';
    indoorVentilation = `Cross-ventilate during higher mixing-height hours (BLH ${blh} m) and close road-facing windows during morning/evening rush hours.`;
    actionItems = [
      `Plan longer outdoor workouts during ${bestWin} (forecast avg ${bestAvg} NAQI).`,
      profileId === 'respiratory'
        ? 'Keep quick-relief inhaler accessible during prolonged outdoor exposure.'
        : 'Choose tree-lined or low-traffic routes when walking or cycling.',
      'Close windows overnight if local boundary layer height drops below 350 m.',
      `Track 48h forecast trend (${f48.summary.trendDirection.toLowerCase()}, ${f48.summary.netAqiChange >= 0 ? '+' : ''}${f48.summary.netAqiChange} NAQI).`,
    ];
  } else if (aqi <= 200) {
    summary = `${station.station.name} is in the Moderate band (NAQI ${aqi}, dominant ${dominant}). At ${station.whoExceedances.pm25Multiple}x the WHO PM2.5 limit, ${meta.label.toLowerCase()} should limit prolonged vigorous exertion near traffic.`;
    maskAndFiltration =
      'Well-fitted N95/FFP2 mask recommended for outdoor commutes >20 minutes, especially for respiratory, elderly, or child profiles.';
    indoorVentilation = `Ventilate briefly only during peak afternoon mixing (${bestWin}). Keep windows sealed during stagnant night/early-morning hours.`;
    actionItems = [
      `Shift outdoor cardio or school recess toward ${bestWin} (projected avg ${bestAvg} NAQI).`,
      'Run a HEPA air purifier in bedrooms if indoor PM2.5 exceeds 25 µg/m³.',
      'Stay hydrated and avoid burning incense or indoor cooking without exhaust ventilation.',
      profileId === 'outdoor_athlete'
        ? 'Reduce high-intensity outdoor duration by 25–40% or move intervals indoors.'
        : 'Monitor for mild throat irritation, coughing, or nasal congestion after commuting.',
    ];
  } else if (aqi <= 300) {
    summary = `${station.station.name} is in the Poor band (NAQI ${aqi}, PM2.5 ${pm25.toFixed(1)} µg/m³). Extended exposure can cause breathing discomfort for most people, with elevated risk for ${meta.label.toLowerCase()}.`;
    maskAndFiltration = 'Wear a tight-fitting N95/N99 respirator outdoors; cloth or loose surgical masks do not filter fine PM2.5 particles effectively.';
    indoorVentilation = `Keep windows closed during low BLH (${blh} m) periods. Run HEPA filtration continuously on medium-high speed in occupied rooms.`;
    actionItems = [
      `Restrict strenuous outdoor activity strictly to indoor spaces until NAQI drops below 200 (best forecast window: ${bestWin}, avg ${bestAvg}).`,
      'Use recirculation mode on vehicle air conditioning while commuting through congestion.',
      profileId === 'respiratory' || profileId === 'cardiac_elderly'
        ? 'Follow prescribed controller medication schedule and seek care for wheezing or chest tightness.'
        : 'Shorten outdoor errands and combine trips to minimize cumulative inhalation dose.',
      `Prepare for upcoming 48h peak of ${f48.summary.peakAqi} NAQI (${f48.summary.peakTimeLabel} IST).`,
    ];
  } else {
    summary = `${station.station.name} is experiencing ${station.current.naqiCategory} air quality (NAQI ${aqi}, PM2.5 ${pm25.toFixed(1)} µg/m³ — ${station.whoExceedances.pm25Multiple}x WHO limit). All groups face acute respiratory and cardiovascular stress.`;
    maskAndFiltration = 'Avoid outdoor exposure wherever possible. If going outside is unavoidable, wear a certified N95/N99 respirator with a sealed nose-bridge fit.';
    indoorVentilation = 'Seal windows and door gaps to reduce infiltration. Operate true-HEPA air purifiers continuously at maximum clean-air delivery rate.';
    actionItems = [
      'Cancel outdoor running, school sports, and non-essential errands immediately.',
      'Isolate indoor sleeping spaces with HEPA filtration and keep indoor humidity comfortable (40–55%).',
      profileId === 'cardiac_elderly' || profileId === 'respiratory'
        ? 'Consult a physician if experiencing shortness of breath, dizziness, or elevated pulse.'
        : 'Check in on elderly relatives, children, and anyone with asthma or heart conditions.',
      `Watch the 48h forecast for relief; cleanest projected window is ${bestWin} (avg ${bestAvg} NAQI).`,
    ];
  }

  const atmosphericDiagnosis =
    blh < 350 && wind < 8
      ? `Shallow boundary layer (${blh} m) paired with weak winds (${wind} km/h, ${rh}% RH) is trapping ${dominant} near the surface under ${station.meteorology.dispersionClass.toLowerCase()} dispersion.`
      : wind >= 14 && blh >= 850
        ? `Active mixing height (${blh} m) and steady ${wind} km/h ${station.meteorology.windCompass} winds are aiding vertical dilution and horizontal dispersion across ${station.station.name}.`
        : `Moderate dispersion regime (BLH ${blh} m, wind ${wind} km/h ${station.meteorology.windCompass}, RH ${rh}%). Diurnal cooling overnight typically compresses mixing depth and lifts particulate levels.`;

  const controlComparisonNote = isSameAsBaseline
    ? `${station.station.name} is currently serving as your active comparison baseline (NAQI ${baseline.current.aqi}). Switch baseline in the toolbar to compare against ${baseline.station.id === 'roorkee' ? 'the 7-City Average' : 'Roorkee control'}.`
    : `${station.station.name} is ${aqiDiff >= 0 ? '+' : ''}${aqiDiff} NAQI (${aqiRatio}x) and ${pm25Diff >= 0 ? '+' : ''}${pm25Diff} µg/m³ PM2.5 relative to ${baseline.station.name} (${baseline.current.aqi} NAQI).`;

  return {
    stationId: station.station.id,
    stationName: station.station.name,
    profileId,
    profileLabel: meta.label,
    generatedAt: station.observedAt,
    riskLevel,
    summary,
    atmosphericDiagnosis,
    bestOutdoorWindow: `${bestWin} (forecast avg ${bestAvg} NAQI, lowest 3h exposure over next 48h).`,
    maskAndFiltration,
    indoorVentilation,
    controlComparisonNote,
    actionItems,
  };
}
