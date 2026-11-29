import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, Send } from 'lucide-react';
import type {
  AssistantChatMessage,
  HealthAdvisoryResponse,
  HealthProfileId,
  StationTelemetry,
} from '../types/airQuality.ts';
import { getRiskTextClass } from '../utils/naqi.ts';

export const HEALTH_PROFILES: { id: HealthProfileId; label: string; shortLabel: string }[] = [
  { id: 'general', label: 'General Adult Commuter', shortLabel: 'General Adult' },
  { id: 'respiratory', label: 'Asthma / COPD / Respiratory', shortLabel: 'Respiratory' },
  { id: 'cardiac_elderly', label: 'Elderly (65+) / Cardiac Risk', shortLabel: 'Elderly / Cardiac' },
  { id: 'child_school', label: 'Child / School Activity', shortLabel: 'Child / School' },
  { id: 'outdoor_athlete', label: 'Outdoor Runner / Athlete', shortLabel: 'Outdoor Athlete' },
];

interface AiHealthAssistantProps {
  station: StationTelemetry;
  control: StationTelemetry;
  profileId: HealthProfileId;
  onChangeProfile: (id: HealthProfileId) => void;
}

export const AiHealthAssistant: React.FC<AiHealthAssistantProps> = ({
  station,
  control,
  profileId,
  onChangeProfile,
}) => {
  const [advisory, setAdvisory] = useState<HealthAdvisoryResponse | null>(null);
  const [advisoryLoading, setAdvisoryLoading] = useState(false);
  const [advisoryError, setAdvisoryError] = useState<string | null>(null);

  const localAdvisoryCacheRef = useRef<Map<string, HealthAdvisoryResponse>>(new Map());

  const [messages, setMessages] = useState<AssistantChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);

  const cacheKey = `${station.station.id}:${profileId}:${station.observedAt}`;
  const activeProfile = HEALTH_PROFILES.find((p) => p.id === profileId) ?? HEALTH_PROFILES[0];

  const generateAdvisory = useCallback(
    async (force = false) => {
      setAdvisoryLoading(true);
      setAdvisoryError(null);
      try {
        const res = await fetch('/api/assistant/advisory', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            stationId: station.station.id,
            profileId,
            force,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Failed to generate personalized advisory.');
        }
        const parsed = data as HealthAdvisoryResponse;
        localAdvisoryCacheRef.current.set(cacheKey, parsed);
        setAdvisory(parsed);
      } catch (err) {
        setAdvisoryError(err instanceof Error ? err.message : 'Unable to reach Gemini Health Assistant.');
      } finally {
        setAdvisoryLoading(false);
      }
    },
    [station.station.id, profileId, cacheKey]
  );

  useEffect(() => {
    setAdvisoryError(null);
    const localHit = localAdvisoryCacheRef.current.get(cacheKey);
    if (localHit) {
      setAdvisory(localHit);
      return;
    }

    setAdvisory(null);
    let cancelled = false;

    const checkServerCache = async () => {
      try {
        const res = await fetch(
          `/api/assistant/advisory?stationId=${encodeURIComponent(station.station.id)}&profileId=${encodeURIComponent(profileId)}`
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          cached?: boolean;
          advisory?: HealthAdvisoryResponse | null;
        };
        if (!cancelled && data.cached && data.advisory) {
          localAdvisoryCacheRef.current.set(cacheKey, data.advisory);
          setAdvisory(data.advisory);
        }
      } catch {
        // Ignore silent cache probe errors
      }
    };

    void checkServerCache();
    return () => {
      cancelled = true;
    };
  }, [station.station.id, profileId, cacheKey]);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [messages, chatLoading]);

  const sendMessage = async (textToSend?: string) => {
    const prompt = (textToSend ?? input).trim();
    if (!prompt || chatLoading) return;

    const userMsg: AssistantChatMessage = {
      role: 'user',
      content: prompt,
      timestamp: new Date().toISOString(),
    };

    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    if (!textToSend) setInput('');
    setChatLoading(true);
    setChatError(null);

    try {
      const res = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stationId: station.station.id,
          profileId,
          messages: nextMessages,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Assistant chat failed.');
      }
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: data.reply,
          timestamp: data.timestamp || new Date().toISOString(),
        },
      ]);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Failed to receive assistant response.');
    } finally {
      setChatLoading(false);
    }
  };

  const quickPrompts = [
    `Compare ${station.station.name} vs Roorkee control today`,
    `Safest outdoor hours in ${station.station.name} over next 24h?`,
    `Should I wear an N95 mask or run HEPA filtration tonight?`,
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
      {/* Left: Personalized Health Advisory */}
      <div className="lg:col-span-7 bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between">
        <div>
          <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                Personalized Atmospheric Health Advisory
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Calibrated for {station.station.name} (NAQI {station.current.aqi}) · vs Roorkee baseline ({control.current.aqi})
              </p>
            </div>
            <button
              type="button"
              onClick={() => void generateAdvisory(Boolean(advisory))}
              disabled={advisoryLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${advisoryLoading ? 'animate-spin' : ''}`} />
              <span>
                {advisoryLoading
                  ? 'Analyzing...'
                  : advisory
                    ? 'Refresh Advisory'
                    : 'Generate Advisory'}
              </span>
            </button>
          </div>

          {/* Profile Segmented Selector */}
          <div className="py-4 border-b border-slate-100 dark:border-slate-800">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
              Sensitivity Profile
            </div>
            <div className="flex flex-wrap gap-1.5">
              {HEALTH_PROFILES.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onChangeProfile(p.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    profileId === p.id
                      ? 'bg-sky-600 border-sky-600 text-white'
                      : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600'
                  }`}
                >
                  {p.shortLabel}
                </button>
              ))}
            </div>
          </div>

          {/* Advisory Body */}
          {advisoryLoading && !advisory ? (
            <div className="py-8 space-y-4 animate-pulse">
              <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded w-1/3" />
              <div className="h-16 bg-slate-100 dark:bg-slate-800/60 rounded w-full" />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="h-24 bg-slate-100 dark:bg-slate-800/60 rounded" />
                <div className="h-24 bg-slate-100 dark:bg-slate-800/60 rounded" />
              </div>
            </div>
          ) : advisoryError ? (
            <div className="my-6 p-4 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30">
              <p className="text-sm font-medium text-rose-800 dark:text-rose-300">
                Unable to load AI health advisory
              </p>
              <p className="text-xs text-rose-700 dark:text-rose-400 mt-1 leading-relaxed">
                {advisoryError}
              </p>
              <button
                type="button"
                onClick={() => void generateAdvisory(false)}
                className="mt-3 px-3 py-1.5 text-xs font-medium bg-rose-700 hover:bg-rose-800 text-white rounded-md transition-colors"
              >
                Retry Advisory
              </button>
            </div>
          ) : advisory ? (
            <div className={`pt-4 space-y-5 transition-opacity ${advisoryLoading ? 'opacity-60' : 'opacity-100'}`}>
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className={`text-xs font-semibold uppercase tracking-wider ${getRiskTextClass(advisory.riskLevel)}`}>
                    Exposure Risk: {advisory.riskLevel}
                  </span>
                  <span className="text-xs font-mono text-slate-400">
                    {advisory.profileLabel}
                  </span>
                </div>
                <p className="text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                  {advisory.summary}
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    Atmospheric Dispersion
                  </h4>
                  <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300 mt-1">
                    {advisory.atmosphericDiagnosis}
                  </p>
                </div>
                <div>
                  <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    Optimal Outdoor Window
                  </h4>
                  <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300 mt-1">
                    {advisory.bestOutdoorWindow}
                  </p>
                </div>
                <div>
                  <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    Mask & Filtration Protocol
                  </h4>
                  <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300 mt-1">
                    {advisory.maskAndFiltration}
                  </p>
                </div>
                <div>
                  <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    Indoor Ventilation Timing
                  </h4>
                  <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300 mt-1">
                    {advisory.indoorVentilation}
                  </p>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-2">
                  Control Baseline Context (Roorkee)
                </h4>
                <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                  {advisory.controlComparisonNote}
                </p>
              </div>

              {advisory.actionItems.length > 0 && (
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                  <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-2">
                    Priority Daily Checklist
                  </h4>
                  <ol className="space-y-1.5">
                    {advisory.actionItems.map((item, idx) => (
                      <li key={idx} className="text-xs text-slate-700 dark:text-slate-300 flex gap-2">
                        <span className="font-mono text-sky-600 dark:text-sky-400 font-semibold shrink-0">
                          0{idx + 1}.
                        </span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          ) : (
            <div className="py-10 text-center max-w-md mx-auto">
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                Ready to generate guidance for {station.station.name}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                Profile selected: {activeProfile.label}. Generate a personalized daily exposure report grounded in live NAQI ({station.current.aqi}), boundary layer dispersion ({station.meteorology.boundaryLayerHeightM} m), and 24-hour forecast shifts.
              </p>
              <button
                type="button"
                onClick={() => void generateAdvisory(false)}
                className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white rounded-lg transition-colors"
              >
                Generate AI Health Advisory
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Right: Interactive Conversational Atmospheric Assistant */}
      <div className="lg:col-span-5 bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between min-h-[480px]">
        <div>
          <div className="pb-4 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Ask Atmospheric Assistant
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Grounded in real-time CAMS/CPCB readings across all 7 monitored stations
            </p>
          </div>

          <div
            ref={chatScrollRef}
            className="h-[310px] overflow-y-auto py-4 space-y-3 pr-1"
          >
            {messages.length === 0 ? (
              <div className="space-y-3">
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Ask about hourly commute risk, boundary layer trapping, cross-city comparisons, or specific health precautions for {station.station.name}.
                </p>
                <div className="space-y-1.5 pt-1">
                  {quickPrompts.map((qp, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => void sendMessage(qp)}
                      className="w-full text-left px-3 py-2 text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors"
                    >
                      {qp}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg, idx) => (
                <div
                  key={idx}
                  className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[90%] rounded-lg px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                      msg.role === 'user'
                        ? 'bg-sky-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {msg.content}
                  </div>
                </div>
              ))
            )}

            {chatLoading && (
              <div className="text-xs font-mono text-slate-400 dark:text-slate-500">
                Evaluating live telemetry...
              </div>
            )}

            {chatError && (
              <div className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 rounded-lg px-3 py-2">
                {chatError}
              </div>
            )}
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage();
          }}
          className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Ask about ${station.station.name} air quality...`}
            className="flex-1 min-w-0 px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
          <button
            type="submit"
            disabled={chatLoading || !input.trim()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Ask</span>
          </button>
        </form>
      </div>
    </div>
  );
};
