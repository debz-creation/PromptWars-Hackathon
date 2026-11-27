import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import type {
  AirQualitySnapshot,
  AssistantChatMessage,
  HealthAdvisoryResponse,
  HealthProfileId,
  StationId,
  StationTelemetry,
} from '../src/types/airQuality.ts';

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export const HEALTH_PROFILE_LABELS: Record<HealthProfileId, string> = {
  general: 'General Adult Commuter',
  respiratory: 'Asthma / COPD / Respiratory Sensitivity',
  cardiac_elderly: 'Elderly (65+) / Cardiovascular Risk',
  child_school: 'Child / School-Age Outdoor Activity',
  outdoor_athlete: 'Endurance Runner / Outdoor Athlete',
};

function summarizeStationForPrompt(st: StationTelemetry): string {
  const next12 = st.forecast24h.slice(0, 12).map((h) => `${h.hourLabel}: NAQI ${h.aqi}, PM2.5 ${h.pm25}, BLH ${h.boundaryLayerHeightM}m, Wind ${h.windSpeedKmh}km/h`);
  return [
    `Station: ${st.station.name} (${st.station.zoneLabel}, ${st.station.region})${st.station.isControl ? ' [CONTROL BASELINE]' : ''}`,
    `Current NAQI: ${st.current.aqi} (${st.current.naqiCategory}) | Dominant Pollutant: ${st.current.dominantPollutant}`,
    `Pollutants: PM2.5=${st.current.pm25} µg/m³ (${st.whoExceedances.pm25Multiple}x WHO), PM10=${st.current.pm10} µg/m³ (${st.whoExceedances.pm10Multiple}x WHO), NO2=${st.current.no2} µg/m³, SO2=${st.current.so2} µg/m³, O3=${st.current.o3} µg/m³, CO=${st.current.co} mg/m³`,
    `24h Deltas: NAQI ${st.deltas24h.aqi >= 0 ? '+' : ''}${st.deltas24h.aqi}, PM2.5 ${st.deltas24h.pm25 >= 0 ? '+' : ''}${st.deltas24h.pm25} µg/m³, Temp ${st.deltas24h.tempC >= 0 ? '+' : ''}${st.deltas24h.tempC}°C`,
    `Meteorology: Temp ${st.meteorology.temperatureC}°C (feels ${st.meteorology.apparentTempC}°C), RH ${st.meteorology.humidityPct}%, Wind ${st.meteorology.windSpeedKmh} km/h ${st.meteorology.windCompass}, Boundary Layer Height ${st.meteorology.boundaryLayerHeightM} m (${st.meteorology.dispersionClass} dispersion), Pressure ${st.meteorology.surfacePressureHpa} hPa`,
    !st.station.isControl
      ? `Delta vs Roorkee Control: NAQI ${st.vsControl.aqiDiff >= 0 ? '+' : ''}${st.vsControl.aqiDiff} (${st.vsControl.aqiRatio}x), PM2.5 ${st.vsControl.pm25Diff >= 0 ? '+' : ''}${st.vsControl.pm25Diff} µg/m³ (${st.vsControl.pm25Ratio}x)`
      : 'This station serves as the regional background control baseline.',
    `Next 12h Forecast Trajectory: ${next12.join(' | ')}`,
  ].join('\n');
}

export async function generateHealthAdvisory(
  snapshot: AirQualitySnapshot,
  stationId: StationId,
  profileId: HealthProfileId
): Promise<HealthAdvisoryResponse> {
  const ai = getClient();
  const target = snapshot.stations.find((s) => s.station.id === stationId) ?? snapshot.stations[0];
  const control = snapshot.stations.find((s) => s.station.id === snapshot.controlStationId) ?? snapshot.stations[snapshot.stations.length - 1];
  const profileLabel = HEALTH_PROFILE_LABELS[profileId] ?? HEALTH_PROFILE_LABELS.general;

  const prompt = `
Analyze the live atmospheric telemetry below and generate a personalized, evidence-based daily health & exposure advisory.

TARGET HEALTH PROFILE: ${profileLabel}
OBSERVED AT: ${target.observedAt} (Asia/Kolkata)

TARGET STATION TELEMETRY:
${summarizeStationForPrompt(target)}

CONTROL BASELINE TELEMETRY (ROORKEE):
${summarizeStationForPrompt(control)}

ALL MONITORED CITIES SNAPSHOT:
${snapshot.stations.map((s) => `- ${s.station.name}: NAQI ${s.current.aqi} (${s.current.naqiCategory}), PM2.5 ${s.current.pm25} µg/m³, PM10 ${s.current.pm10} µg/m³, Wind ${s.meteorology.windSpeedKmh} km/h, BLH ${s.meteorology.boundaryLayerHeightM}m`).join('\n')}

Requirements:
- Base every recommendation strictly on the live pollutant numbers, 24h changes, boundary layer height, humidity/wind dispersion, and the next 12h forecast hours.
- Explicitly reference how ${target.station.name} compares to the Roorkee control baseline.
- Keep language crisp, clinical, and actionable for ${profileLabel}.
- Provide 4 specific, concrete action items.
`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      systemInstruction:
        'You are VayuScope Atmospheric Health AI, a clinical environmental health and atmospheric dispersion specialist for Indian metro airsheds (Kolkata, Delhi, Mumbai, Chennai, Bangalore, Hyderabad) benchmarked against the Roorkee control station. Provide precise, non-alarmist, science-backed guidance citing actual telemetry values.',
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          riskLevel: {
            type: Type.STRING,
            description: 'One of: Low, Moderate, Elevated, High, Critical',
          },
          summary: {
            type: Type.STRING,
            description: '2-sentence personalized health exposure summary for this profile and city.',
          },
          atmosphericDiagnosis: {
            type: Type.STRING,
            description: 'Concise diagnosis of how wind, humidity, temperature, and boundary layer height are driving pollutant accumulation or dispersion today.',
          },
          bestOutdoorWindow: {
            type: Type.STRING,
            description: 'Specific clock-hour window from the next 12-24h forecast with lowest exposure or explicit advise to avoid outdoor exertion.',
          },
          maskAndFiltration: {
            type: Type.STRING,
            description: 'Specific respiratory protection guidance (e.g., N95/FFP2 fit, surgical vs unmasked) calibrated to current PM2.5/PM10 and profile.',
          },
          indoorVentilation: {
            type: Type.STRING,
            description: 'When to open windows for cross-ventilation vs seal and run HEPA filtration based on diurnal BLH shifts.',
          },
          controlComparisonNote: {
            type: Type.STRING,
            description: 'Quantitative comparison between the target station and Roorkee control baseline.',
          },
          actionItems: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Exactly 4 concise, actionable daily health steps.',
          },
        },
        required: [
          'riskLevel',
          'summary',
          'atmosphericDiagnosis',
          'bestOutdoorWindow',
          'maskAndFiltration',
          'indoorVentilation',
          'controlComparisonNote',
          'actionItems',
        ],
      },
    },
  });

  const rawText = (response.text ?? '{}').trim();
  const parsed = JSON.parse(rawText) as {
    riskLevel?: string;
    summary?: string;
    atmosphericDiagnosis?: string;
    bestOutdoorWindow?: string;
    maskAndFiltration?: string;
    indoorVentilation?: string;
    controlComparisonNote?: string;
    actionItems?: string[];
  };

  const validRiskLevels = new Set(['Low', 'Moderate', 'Elevated', 'High', 'Critical']);
  const riskLevel = (validRiskLevels.has(parsed.riskLevel ?? '')
    ? parsed.riskLevel
    : 'Moderate') as HealthAdvisoryResponse['riskLevel'];

  return {
    stationId: target.station.id,
    stationName: target.station.name,
    profileId,
    profileLabel,
    generatedAt: new Date().toISOString(),
    riskLevel,
    summary: parsed.summary ?? 'Telemetry analyzed.',
    atmosphericDiagnosis: parsed.atmosphericDiagnosis ?? '',
    bestOutdoorWindow: parsed.bestOutdoorWindow ?? '',
    maskAndFiltration: parsed.maskAndFiltration ?? '',
    indoorVentilation: parsed.indoorVentilation ?? '',
    controlComparisonNote: parsed.controlComparisonNote ?? '',
    actionItems: Array.isArray(parsed.actionItems) ? parsed.actionItems : [],
  };
}

export async function chatWithAtmosphericAssistant(
  snapshot: AirQualitySnapshot,
  stationId: StationId,
  profileId: HealthProfileId,
  messages: AssistantChatMessage[]
): Promise<string> {
  const ai = getClient();
  const target = snapshot.stations.find((s) => s.station.id === stationId) ?? snapshot.stations[0];
  const control = snapshot.stations.find((s) => s.station.id === snapshot.controlStationId) ?? snapshot.stations[snapshot.stations.length - 1];
  const profileLabel = HEALTH_PROFILE_LABELS[profileId] ?? HEALTH_PROFILE_LABELS.general;

  const liveContext = [
    `ACTIVE FOCUS STATION: ${target.station.name} | HEALTH PROFILE: ${profileLabel}`,
    summarizeStationForPrompt(target),
    '',
    `CONTROL BASELINE: ${summarizeStationForPrompt(control)}`,
    '',
    'ALL MONITORED STATIONS SUMMARY:',
    ...snapshot.stations.map(
      (s) =>
        `- ${s.station.name} (${s.station.role}): NAQI ${s.current.aqi} [${s.current.naqiCategory}], Dominant ${s.current.dominantPollutant}, PM2.5 ${s.current.pm25}, PM10 ${s.current.pm10}, NO2 ${s.current.no2}, SO2 ${s.current.so2}, O3 ${s.current.o3}, CO ${s.current.co}, Temp ${s.meteorology.temperatureC}°C, RH ${s.meteorology.humidityPct}%, Wind ${s.meteorology.windSpeedKmh} km/h, BLH ${s.meteorology.boundaryLayerHeightM}m`
    ),
  ].join('\n');

  const conversationTranscript = messages
    .slice(-10)
    .map((m) => `${m.role === 'user' ? 'USER' : 'ASSISTANT'}: ${m.content}`)
    .join('\n');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `LIVE TELEMETRY CONTEXT:\n${liveContext}\n\nCONVERSATION:\n${conversationTranscript}\n\nRespond clearly to the user's latest message using exact numbers from the live telemetry context.`,
    config: {
      systemInstruction:
        'You are VayuScope Atmospheric Health Assistant. Answer questions about air quality in Kolkata, Delhi, Mumbai, Chennai, Bangalore, Hyderabad, and the Roorkee control area, atmospheric dispersion (wind, humidity, boundary layer height), and personalized health actions. Cite specific live measurements and keep responses concise, structured, and easy to act on (no markdown hype, plain crisp prose or short bullet points).',
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });

  return (response.text ?? 'Unable to generate atmospheric guidance at this moment.').trim();
}
