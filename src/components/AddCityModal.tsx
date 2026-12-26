import React, { useEffect, useRef, useState } from 'react';
import { MapPin, Plus, Search, X } from 'lucide-react';
import type { GeocodedLocation } from '../types/airQuality.ts';

interface AddCityModalProps {
  open: boolean;
  existingIds: Set<string>;
  onClose: () => void;
  onAddLocation: (loc: GeocodedLocation) => Promise<void>;
}

const SUGGESTED_INDIAN_CITIES = ['Pune', 'Ahmedabad', 'Jaipur', 'Lucknow', 'Bhubaneswar', 'Kochi', 'Guwahati', 'Chandigarh'];

export const AddCityModal: React.FC<AddCityModalProps> = ({
  open,
  existingIds,
  onClose,
  onAddLocation,
}) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GeocodedLocation[]>([]);
  const [loading, setLoading] = useState(false);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setError(null);
      setTimeout(() => inputRef.current?.focus(), 40);
    } else {
      setQuery('');
      setResults([]);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(trimmed)}`);
        const data = (await res.json()) as { results?: GeocodedLocation[]; error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Location lookup failed.');
        }
        if (!cancelled) {
          setResults(data.results ?? []);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to search locations right now.');
          setResults([]);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, open]);

  if (!open) return null;

  const handleAdd = async (loc: GeocodedLocation) => {
    setAddingId(loc.id);
    setError(null);
    try {
      await onAddLocation(loc);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load telemetry for this location.');
    } finally {
      setAddingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/45 backdrop-blur-xs pt-16 sm:pt-24 px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Add custom city or neighborhood monitoring station"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Add City or Neighborhood Station
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Search any city, suburb, or district to stream live NAQI, 7d history &amp; 48h forecasts
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close city search"
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search city or neighborhood (e.g., Pune, Gurugram, Salt Lake)..."
              className="w-full pl-9 pr-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          {query.trim().length < 2 && (
            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Quick Search Suggestions
              </div>
              <div className="flex flex-wrap gap-1.5">
                {SUGGESTED_INDIAN_CITIES.map((city) => (
                  <button
                    key={city}
                    type="button"
                    onClick={() => setQuery(city)}
                    className="px-2.5 py-1 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    {city}
                  </button>
                ))}
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 text-xs text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 rounded-lg">
              {error}
            </div>
          )}

          <div className="max-h-[280px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {loading ? (
              <div className="py-8 text-center text-xs font-mono text-slate-400">
                Searching coordinates...
              </div>
            ) : query.trim().length >= 2 && results.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No matching locations found for &ldquo;{query}&rdquo;.
              </div>
            ) : (
              results.map((loc) => {
                const alreadyAdded = existingIds.has(loc.id);
                const isAdding = addingId === loc.id;
                return (
                  <div
                    key={loc.id}
                    className="py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        <MapPin className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                        <span className="truncate">{loc.name}</span>
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        {loc.region}{loc.country && !loc.region.includes(loc.country) ? `, ${loc.country}` : ''}
                        <span className="font-mono ml-2">
                          {loc.latitude.toFixed(2)}°N, {loc.longitude.toFixed(2)}°E · {loc.elevationM} m
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={alreadyAdded || addingId !== null}
                      onClick={() => void handleAdd(loc)}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                        alreadyAdded
                          ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-default'
                          : 'bg-sky-600 hover:bg-sky-700 text-white disabled:opacity-50'
                      }`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{alreadyAdded ? 'Added' : isAdding ? 'Loading...' : 'Add'}</span>
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
