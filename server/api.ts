import type { IncomingMessage, ServerResponse } from 'node:http';
import { NoKillersError, type KillerService } from './service';
import {
  isValidDesign,
  isValidRevealSeconds,
  isValidSpinSeconds,
  isValidVolume,
} from '../shared/settings';
import type { StoredSettings } from '../shared/types';

const MAX_BODY_BYTES = 10_240;
const HEARTBEAT_MS = 15_000;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);
const DEFAULT_HTTP_PORT = 80;

interface ParsedHost {
  hostname: string;
  port: number;
}

function parsePort(portText: string): number | null {
  if (!/^\d+$/.test(portText)) return null;
  const port = Number(portText);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return port;
}

function parseHostHeader(authority: string): ParsedHost | null {
  const value = authority.trim();
  if (value === '') return null;

  if (value.startsWith('[')) {
    const closing = value.indexOf(']');
    if (closing === -1) return null;
    const hostname = value.slice(1, closing).toLowerCase();
    const rest = value.slice(closing + 1);
    if (rest === '') return { hostname, port: DEFAULT_HTTP_PORT };
    if (!rest.startsWith(':')) return null;
    const port = parsePort(rest.slice(1));
    if (port === null) return null;
    return { hostname, port };
  }

  const firstColon = value.indexOf(':');
  if (firstColon === -1) {
    return { hostname: value.toLowerCase(), port: DEFAULT_HTTP_PORT };
  }
  if (value.indexOf(':', firstColon + 1) !== -1) {
    // IPv6 sin corchetes (p. ej. ::1); solo es válido sin puerto.
    return { hostname: value.toLowerCase(), port: DEFAULT_HTTP_PORT };
  }
  const hostname = value.slice(0, firstColon).toLowerCase();
  const port = parsePort(value.slice(firstColon + 1));
  if (port === null) return null;
  return { hostname, port };
}

function isAllowedHost(hostHeader: string, localPort: number): boolean {
  const parsed = parseHostHeader(hostHeader);
  return (
    parsed !== null &&
    LOOPBACK_HOSTS.has(parsed.hostname) &&
    parsed.port === localPort
  );
}

function isAllowedOrigin(origin: string, localPort: number): boolean {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:') return false;

  let hostname = url.hostname.toLowerCase();
  if (hostname.startsWith('[') && hostname.endsWith(']')) {
    hostname = hostname.slice(1, -1);
  }
  if (!LOOPBACK_HOSTS.has(hostname)) return false;

  const port = url.port === '' ? DEFAULT_HTTP_PORT : Number(url.port);
  return Number.isInteger(port) && port === localPort;
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  if (res.headersSent) {
    res.end();
    return;
  }
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

type BodyResult = { ok: true; value: unknown } | { ok: false; status: 400 | 413 };

function readJsonBody(req: IncomingMessage): Promise<BodyResult> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let tooLarge = false;
    let settled = false;

    const finish = (result: BodyResult): void => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    req.on('data', (chunk: Buffer) => {
      size += chunk.byteLength;
      if (size > MAX_BODY_BYTES) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (tooLarge) {
        finish({ ok: false, status: 413 });
        return;
      }
      try {
        const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        finish({ ok: true, value: parsed });
      } catch {
        finish({ ok: false, status: 400 });
      }
    });

    req.on('error', () => finish({ ok: false, status: 400 }));
    req.on('aborted', () => finish({ ok: false, status: 400 }));
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseSettingsPatch(value: unknown): Partial<StoredSettings> | null {
  if (!isRecord(value)) return null;
  const patch: Partial<StoredSettings> = {};
  if ('revealSeconds' in value) {
    if (!isValidRevealSeconds(value.revealSeconds)) return null;
    patch.revealSeconds = value.revealSeconds;
  }
  if ('spinSeconds' in value) {
    if (!isValidSpinSeconds(value.spinSeconds)) return null;
    patch.spinSeconds = value.spinSeconds;
  }
  if ('volume' in value) {
    if (!isValidVolume(value.volume)) return null;
    patch.volume = value.volume;
  }
  if ('design' in value) {
    if (!isValidDesign(value.design)) return null;
    patch.design = value.design;
  }
  return Object.keys(patch).length > 0 ? patch : null;
}

function handleEvents(
  service: KillerService,
  req: IncomingMessage,
  res: ServerResponse,
): void {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store',
    'Connection': 'keep-alive',
  });
  res.write(`event: state\ndata: ${JSON.stringify(service.getSnapshot())}\n\n`);

  const unsubscribe = service.subscribe((event) => {
    if (res.writableEnded || res.destroyed) return;
    if (event.type === 'state') {
      res.write(`event: state\ndata: ${JSON.stringify(event.snapshot)}\n\n`);
    } else {
      res.write(`event: spin\ndata: ${JSON.stringify(event.spin)}\n\n`);
    }
  });

  const heartbeat = setInterval(() => {
    if (res.writableEnded || res.destroyed) return;
    res.write(': ping\n\n');
  }, HEARTBEAT_MS);
  heartbeat.unref();

  let cleanedUp = false;
  const cleanup = (): void => {
    if (cleanedUp) return;
    cleanedUp = true;
    clearInterval(heartbeat);
    unsubscribe();
  };
  req.on('close', cleanup);
  res.on('close', cleanup);
}

export interface ApiHandlerOptions {
  /** Cierra la app e instala la versión descargada. Sin él, la ruta responde 404. */
  installUpdate?: () => void;
}

export function createApiHandler(
  service: KillerService,
  options: ApiHandlerOptions = {},
): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  return async (req, res): Promise<void> => {
    const localPort = req.socket.localPort;
    if (typeof localPort !== 'number' || !Number.isInteger(localPort)) {
      sendJson(res, 403, { error: 'Origen no permitido' });
      return;
    }

    const hostHeader = req.headers.host;
    if (typeof hostHeader !== 'string' || !isAllowedHost(hostHeader, localPort)) {
      sendJson(res, 403, { error: 'Origen no permitido' });
      return;
    }

    if (req.method === 'POST' && req.headers.origin !== undefined) {
      const origin = req.headers.origin;
      if (typeof origin !== 'string' || !isAllowedOrigin(origin, localPort)) {
        sendJson(res, 403, { error: 'Origen no permitido' });
        return;
      }
    }

    let pathname: string;
    try {
      pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    } catch {
      sendJson(res, 400, { error: 'Petición inválida' });
      return;
    }

    const method = req.method ?? 'GET';
    const methodNotAllowed = (): void => {
      sendJson(res, 405, { error: 'Método no permitido' });
    };

    switch (pathname) {
      case '/api/state':
      case '/api/killers': {
        if (method !== 'GET') {
          methodNotAllowed();
          return;
        }
        sendJson(res, 200, service.getSnapshot());
        return;
      }
      case '/api/killers/custom':
      case '/api/killers/remove':
      case '/api/killers/restore': {
        if (method !== 'POST') {
          methodNotAllowed();
          return;
        }
        const body = await readJsonBody(req);
        if (!body.ok) {
          sendJson(res, body.status, { error: 'Cuerpo inválido' });
          return;
        }
        if (!isRecord(body.value) || typeof body.value.name !== 'string') {
          sendJson(res, 400, { error: 'Cuerpo inválido' });
          return;
        }
        const name = body.value.name;
        const snapshot =
          pathname === '/api/killers/custom'
            ? await service.addCustom(name)
            : pathname === '/api/killers/restore'
              ? await service.restore(name)
              : await service.remove(name);
        sendJson(res, 200, snapshot);
        return;
      }
      case '/api/killers/reset': {
        if (method !== 'POST') {
          methodNotAllowed();
          return;
        }
        req.resume();
        const snapshot = await service.reset();
        sendJson(res, 200, snapshot);
        return;
      }
      case '/api/settings': {
        if (method !== 'POST') {
          methodNotAllowed();
          return;
        }
        const body = await readJsonBody(req);
        if (!body.ok) {
          sendJson(res, body.status, { error: 'Cuerpo inválido' });
          return;
        }
        const patch = parseSettingsPatch(body.value);
        if (!patch) {
          sendJson(res, 400, { error: 'Ajustes inválidos' });
          return;
        }
        sendJson(res, 200, await service.updateSettings(patch));
        return;
      }
      case '/api/spin': {
        if (method !== 'POST') {
          methodNotAllowed();
          return;
        }
        req.resume();
        try {
          const spin = await service.spin();
          sendJson(res, 200, spin);
        } catch (error) {
          if (error instanceof NoKillersError) {
            sendJson(res, 409, { error: 'No hay killers en la ruleta' });
            return;
          }
          throw error;
        }
        return;
      }
      case '/api/update/install': {
        if (method !== 'POST') {
          methodNotAllowed();
          return;
        }
        req.resume();
        if (!options.installUpdate || !service.getSnapshot().updateReady) {
          sendJson(res, 404, { error: 'No hay ninguna actualización lista' });
          return;
        }
        sendJson(res, 202, { ok: true });
        // Se responde antes de cerrar para que la ventana reciba la respuesta.
        setTimeout(options.installUpdate, 300);
        return;
      }
      case '/api/events': {
        if (method !== 'GET') {
          methodNotAllowed();
          return;
        }
        handleEvents(service, req, res);
        return;
      }
      default:
        sendJson(res, 404, { error: 'No encontrado' });
    }
  };
}
