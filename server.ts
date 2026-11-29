import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getLiveAirQualitySnapshot, STATIONS } from './server/airQualityService.ts';
import {
  chatWithAtmosphericAssistant,
  GeminiServiceError,
  generateHealthAdvisory,
  getCachedHealthAdvisory,
} from './server/geminiAssistant.ts';
import type { AssistantChatMessage, HealthProfileId, StationId } from './src/types/airQuality.ts';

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
      const snapshot = await getLiveAirQualitySnapshot(force);
      res.json(snapshot);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to fetch live air quality telemetry.';
      console.error('[api/air-quality]', message);
      res.status(502).json({ error: message });
    }
  });

  app.get('/api/assistant/advisory', async (req, res) => {
    try {
      const stationId = req.query.stationId as StationId;
      const profileId = req.query.profileId as HealthProfileId;

      if (!VALID_STATIONS.has(stationId)) {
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

      if (!VALID_STATIONS.has(stationId)) {
        res.status(400).json({ error: 'Invalid stationId requested.' });
        return;
      }
      if (!VALID_PROFILES.has(profileId)) {
        res.status(400).json({ error: 'Invalid profileId requested.' });
        return;
      }

      const snapshot = await getLiveAirQualitySnapshot(false);
      const advisory = await generateHealthAdvisory(snapshot, stationId, profileId, forceRefresh);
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

      if (!VALID_STATIONS.has(stationId)) {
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
      const reply = await chatWithAtmosphericAssistant(snapshot, stationId, profileId, messages);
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
  app.listen(port, '0.0.0.0', () => {
    console.log(`VayuScope Air Quality Monitor listening on http://0.0.0.0:${port}`);
  });
}

createServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
