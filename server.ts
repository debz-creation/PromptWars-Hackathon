import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  fetchCustomStationTelemetry,
  getLiveAirQualitySnapshot,
  searchLocations,
  STATIONS,
} from './server/airQualityService.ts';
import { telemetryStreamHub } from './server/telemetryStream.ts';
import {
  chatWithAtmosphericAssistant,
  GeminiServiceError,
  generateHealthAdvisory,
  getCachedHealthAdvisory,
} from './server/geminiAssistant.ts';
import type {
  AssistantChatMessage,
  HealthProfileId,
  StationId,
  StationMeta,
  StationTelemetry,
} from './src/types/airQuality.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const VALID_STATIONS = new Set<StationId>(STATIONS.map((s) => s.id));
const VALID_PROFILES = new Set<HealthProfileId>([
  'general',
  'respiratory',
  'cardiac_elderly',
  'child_school',
  'outdoor_athlete',
]);

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  app.get('/api/air-quality', async (req, res) => {
    try {
      const force = req.query.force === 'true';
      if (force) {
        const { snapshot } = await telemetryStreamHub.refreshAndBroadcast('manual', true);
        res.json(snapshot);
        return;
      }
      const snapshot = await getLiveAirQualitySnapshot(false);
      telemetryStreamHub.recordSnapshot(snapshot);
      res.json(snapshot);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to fetch live air quality telemetry.';
      console.error('[api/air-quality]', message);
      res.status(502).json({ error: message });
    }
  });

  app.get('/api/telemetry/stream', (req, res) => {
    void telemetryStreamHub.subscribe(req, res);
  });

  app.post('/api/telemetry/refresh', async (_req, res) => {
    try {
      const result = await telemetryStreamHub.refreshAndBroadcast('manual', true);
      res.json(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to broadcast live telemetry refresh.';
      console.error('[api/telemetry/refresh]', message);
      res.status(502).json({ error: message });
    }
  });

  app.get('/api/geocode', async (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      if (q.trim().length < 2) {
        res.json({ results: [] });
        return;
      }
      const results = await searchLocations(q);
      res.json({ results });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Geocoding lookup failed.';
      console.error('[api/geocode]', message);
      res.status(502).json({ error: message });
    }
  });

  app.get('/api/air-quality/custom', async (req, res) => {
    try {
      const name = typeof req.query.name === 'string' ? req.query.name.trim() : '';
      const region = typeof req.query.region === 'string' ? req.query.region.trim() : '';
      const idParam = typeof req.query.id === 'string' ? req.query.id.trim() : '';
      const lat = Number(req.query.lat);
      const lon = Number(req.query.lon);
      const elevation = Number(req.query.elevation ?? 50);
      const force = req.query.force === 'true';

      if (!name || !Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
        res.status(400).json({ error: 'Valid name, latitude (-90..90), and longitude (-180..180) are required.' });
        return;
      }

      const snapshot = await getLiveAirQualitySnapshot(false);
      const control =
        snapshot.stations.find((s) => s.station.id === snapshot.controlStationId) ??
        snapshot.stations[snapshot.stations.length - 1];

      const stationId =
        idParam || `custom-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${lat.toFixed(2)}-${lon.toFixed(2)}`;

      const meta: StationMeta = {
        id: stationId,
        name: name.slice(0, 60),
        region: region.slice(0, 80) || 'Custom Location',
        zoneLabel: 'Custom Station Pin',
        role: 'urban',
        isControl: false,
        isCustom: true,
        latitude: Math.round(lat * 100) / 100,
        longitude: Math.round(lon * 100) / 100,
        elevationM: Number.isFinite(elevation) ? Math.round(elevation) : 50,
        monitoringContext:
          'User-added custom city/neighborhood station powered by live Open-Meteo CAMS/ERA5 feeds and local 48h ridge forecasting.',
      };

      const telemetry = await fetchCustomStationTelemetry(meta, control, force);
      res.json(telemetry);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to fetch custom location telemetry.';
      console.error('[api/air-quality/custom]', message);
      res.status(502).json({ error: message });
    }
  });

  app.get('/api/assistant/advisory', async (req, res) => {
    try {
      const stationId = req.query.stationId as StationId;
      const profileId = req.query.profileId as HealthProfileId;

      if (!stationId || (!VALID_STATIONS.has(stationId) && !stationId.startsWith('custom-'))) {
        res.status(400).json({ error: 'Invalid stationId requested.' });
        return;
      }
      if (!VALID_PROFILES.has(profileId)) {
        res.status(400).json({ error: 'Invalid profileId requested.' });
        return;
      }

      const snapshot = await getLiveAirQualitySnapshot(false);
      const target = snapshot.stations.find((s) => s.station.id === stationId);
      const cached = target ? getCachedHealthAdvisory(stationId, profileId, target.observedAt) : null;

      res.json({ cached: Boolean(cached), advisory: cached });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to inspect advisory cache.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/assistant/advisory', async (req, res) => {
    try {
      const stationId = req.body?.stationId as StationId;
      const profileId = req.body?.profileId as HealthProfileId;
      const forceRefresh = Boolean(req.body?.force);
      const customStation = req.body?.customStation as StationTelemetry | undefined;

      if (!stationId || (!VALID_STATIONS.has(stationId) && !customStation?.station?.id)) {
        res.status(400).json({ error: 'Invalid stationId requested.' });
        return;
      }
      if (!VALID_PROFILES.has(profileId)) {
        res.status(400).json({ error: 'Invalid profileId requested.' });
        return;
      }

      const snapshot = await getLiveAirQualitySnapshot(false);
      const advisory = await generateHealthAdvisory(
        snapshot,
        stationId,
        profileId,
        forceRefresh,
        VALID_STATIONS.has(stationId) ? undefined : customStation
      );
      res.json(advisory);
    } catch (error) {
      if (error instanceof GeminiServiceError) {
        if (error.statusCode >= 500 && error.statusCode !== 503) {
          console.error('[api/assistant/advisory]', error.message);
        }
        res.status(error.statusCode).json({
          error: error.message,
          isQuotaError: error.isQuotaError,
        });
        return;
      }
      const message = error instanceof Error ? error.message : 'Failed to generate AI health advisory.';
      console.error('[api/assistant/advisory]', message);
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/assistant/chat', async (req, res) => {
    try {
      const stationId = req.body?.stationId as StationId;
      const profileId = req.body?.profileId as HealthProfileId;
      const messages = req.body?.messages as AssistantChatMessage[];
      const customStation = req.body?.customStation as StationTelemetry | undefined;

      if (!stationId || (!VALID_STATIONS.has(stationId) && !customStation?.station?.id)) {
        res.status(400).json({ error: 'Invalid stationId requested.' });
        return;
      }
      if (!VALID_PROFILES.has(profileId)) {
        res.status(400).json({ error: 'Invalid profileId requested.' });
        return;
      }
      if (!Array.isArray(messages) || messages.length === 0) {
        res.status(400).json({ error: 'At least one chat message is required.' });
        return;
      }

      const snapshot = await getLiveAirQualitySnapshot(false);
      const reply = await chatWithAtmosphericAssistant(
        snapshot,
        stationId,
        profileId,
        messages,
        VALID_STATIONS.has(stationId) ? undefined : customStation
      );
      res.json({ reply, timestamp: new Date().toISOString() });
    } catch (error) {
      if (error instanceof GeminiServiceError) {
        if (error.statusCode >= 500 && error.statusCode !== 503) {
          console.error('[api/assistant/chat]', error.message);
        }
        res.status(error.statusCode).json({
          error: error.message,
          isQuotaError: error.isQuotaError,
        });
        return;
      }
      const message = error instanceof Error ? error.message : 'Failed to reach atmospheric AI assistant.';
      console.error('[api/assistant/chat]', message);
      res.status(500).json({ error: message });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  const port = Number(process.env.PORT || 3000);
  const server = app.listen(port, '0.0.0.0', () => {
    telemetryStreamHub.start();
    console.log(`Vaayurveda Air Quality Monitor listening on http://0.0.0.0:${port}`);
  });

  const shutdown = () => {
    telemetryStreamHub.stop();
    server.close(() => process.exit(0));
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

createServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
