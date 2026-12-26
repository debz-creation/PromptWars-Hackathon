import type { Request, Response } from 'express';
import { getLiveAirQualitySnapshot } from './airQualityService.ts';
import type {
  AirQualitySnapshot,
  MonitoringAlert,
  TelemetryHeartbeatPayload,
  TelemetryStreamEventPayload,
  TelemetryStreamMeta,
} from '../src/types/airQuality.ts';

const STREAM_SYNC_INTERVAL_MS = 60_000;
const HEARTBEAT_INTERVAL_MS = 15_000;

function writeSseEvent(res: Response, event: string, payload: unknown): boolean {
  if (res.writableEnded || res.destroyed) return false;
  try {
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
    return true;
  } catch {
    return false;
  }
}

export class TelemetryStreamHub {
  private readonly clients: Set<Response> = new Set();
  private sequence = 0;
  private lastSnapshot: AirQualitySnapshot | null = null;
  private lastSyncedAtMs = 0;
  private nextSyncAtMs = Date.now() + STREAM_SYNC_INTERVAL_MS;
  private previousAlertKeys: Set<string> = new Set();
  private hasInitializedAlerts = false;
  private inFlightRefresh: Promise<AirQualitySnapshot> | null = null;
  private syncTimer: NodeJS.Timeout | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;

  start(): void {
    if (!this.syncTimer) {
      this.syncTimer = setInterval(() => {
        if (this.clients.size > 0) {
          void this.refreshAndBroadcast('schedule', true).catch((err) => {
            const message = err instanceof Error ? err.message : 'Scheduled telemetry sync failed.';
            this.broadcast('telemetry:error', {
              message,
              serverTime: new Date().toISOString(),
            });
          });
        } else {
          this.nextSyncAtMs = Date.now() + STREAM_SYNC_INTERVAL_MS;
        }
      }, STREAM_SYNC_INTERVAL_MS);
    }

    if (!this.heartbeatTimer) {
      this.heartbeatTimer = setInterval(() => {
        if (this.clients.size === 0) return;
        const payload: TelemetryHeartbeatPayload = {
          meta: this.buildMeta('schedule'),
          serverTime: new Date().toISOString(),
        };
        this.broadcast('telemetry:heartbeat', payload);
      }, HEARTBEAT_INTERVAL_MS);
    }
  }

  stop(): void {
    if (this.syncTimer) {
      clearInterval(this.syncTimer);
      this.syncTimer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  getStats(): TelemetryStreamMeta {
    return this.buildMeta('init');
  }

  async subscribe(req: Request, res: Response): Promise<void> {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write('retry: 3000\n\n');

    this.clients.add(res);
    let closed = false;

    const cleanup = () => {
      if (closed) return;
      closed = true;
      this.clients.delete(res);
      this.broadcastHeartbeatQuiet();
    };

    req.on('close', cleanup);
    res.on('close', cleanup);
    res.on('error', cleanup);

    try {
      const snapshot = this.lastSnapshot ?? (await this.ensureInitialSnapshot());
      if (closed) return;

      const payload: TelemetryStreamEventPayload = {
        snapshot,
        meta: this.buildMeta('init'),
      };
      writeSseEvent(res, 'telemetry:init', payload);
      this.broadcastHeartbeatQuiet();
    } catch (error) {
      if (closed) return;
      const message = error instanceof Error ? error.message : 'Unable to initialize live telemetry stream.';
      writeSseEvent(res, 'telemetry:error', {
        message,
        serverTime: new Date().toISOString(),
      });
    }
  }

  async refreshAndBroadcast(
    triggeredBy: 'schedule' | 'manual',
    force = true
  ): Promise<{ snapshot: AirQualitySnapshot; meta: TelemetryStreamMeta; newAlerts: MonitoringAlert[] }> {
    if (this.inFlightRefresh) {
      const snapshot = await this.inFlightRefresh;
      return { snapshot, meta: this.buildMeta(triggeredBy), newAlerts: [] };
    }

    const run = async (): Promise<AirQualitySnapshot> => {
      const snapshot = await getLiveAirQualitySnapshot(force);
      this.recordSnapshot(snapshot);
      return snapshot;
    };

    this.inFlightRefresh = run();
    try {
      const snapshot = await this.inFlightRefresh;
      const newAlerts = this.diffNewAlerts(snapshot.anomalies);
      const meta = this.buildMeta(triggeredBy);

      const updatePayload: TelemetryStreamEventPayload = {
        snapshot,
        meta,
        ...(newAlerts.length > 0 ? { newAlerts } : {}),
      };
      this.broadcast('telemetry:update', updatePayload);

      if (newAlerts.length > 0) {
        this.broadcast('telemetry:alerts', {
          alerts: newAlerts,
          meta,
        });
      }

      return { snapshot, meta, newAlerts };
    } finally {
      this.inFlightRefresh = null;
    }
  }

  recordSnapshot(snapshot: AirQualitySnapshot): void {
    this.lastSnapshot = snapshot;
    this.sequence += 1;
    this.lastSyncedAtMs = Date.now();
    this.nextSyncAtMs = this.lastSyncedAtMs + STREAM_SYNC_INTERVAL_MS;
    if (!this.hasInitializedAlerts) {
      this.previousAlertKeys = new Set(snapshot.anomalies.map((a) => `${a.id}:${a.severity}`));
      this.hasInitializedAlerts = true;
    }
  }

  private async ensureInitialSnapshot(): Promise<AirQualitySnapshot> {
    if (this.inFlightRefresh) return this.inFlightRefresh;
    this.inFlightRefresh = getLiveAirQualitySnapshot(false).then((snapshot) => {
      this.recordSnapshot(snapshot);
      return snapshot;
    });
    try {
      return await this.inFlightRefresh;
    } finally {
      this.inFlightRefresh = null;
    }
  }

  private diffNewAlerts(alerts: MonitoringAlert[]): MonitoringAlert[] {
    const nextKeys = new Set(alerts.map((a) => `${a.id}:${a.severity}`));
    const fresh: MonitoringAlert[] = [];

    if (this.hasInitializedAlerts) {
      for (const alert of alerts) {
        const key = `${alert.id}:${alert.severity}`;
        if (!this.previousAlertKeys.has(key)) {
          fresh.push(alert);
        }
      }
    }

    this.previousAlertKeys = nextKeys;
    this.hasInitializedAlerts = true;
    return fresh;
  }

  private buildMeta(triggeredBy: 'init' | 'schedule' | 'manual'): TelemetryStreamMeta {
    const now = Date.now();
    const lastMs = this.lastSyncedAtMs || now;
    const nextMs = Math.max(now, this.nextSyncAtMs || lastMs + STREAM_SYNC_INTERVAL_MS);
    return {
      sequence: this.sequence,
      intervalMs: STREAM_SYNC_INTERVAL_MS,
      lastSyncedAt: new Date(lastMs).toISOString(),
      nextSyncAt: new Date(nextMs).toISOString(),
      connectedClients: this.clients.size,
      triggeredBy,
    };
  }

  private broadcast(event: string, payload: unknown): void {
    for (const client of this.clients) {
      if (!writeSseEvent(client, event, payload)) {
        this.clients.delete(client);
      }
    }
  }

  private broadcastHeartbeatQuiet(): void {
    if (this.clients.size === 0) return;
    const payload: TelemetryHeartbeatPayload = {
      meta: this.buildMeta('schedule'),
      serverTime: new Date().toISOString(),
    };
    this.broadcast('telemetry:heartbeat', payload);
  }
}

export const telemetryStreamHub = new TelemetryStreamHub();
