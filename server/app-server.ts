import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createApiHandler } from './api';
import { createKillerService, type KillerService } from './service';
import { createStaticHandler } from './static';

export interface AppServerOptions {
  distDir: string;
  seedPath: string;
  stateFile: string;
  fetchImpl?: typeof fetch;
  remoteUrl?: string;
  ttlMs?: number;
  upstreamTimeoutMs?: number;
  spinDurationMs?: number;
  now?: () => Date;
  random?: () => number;
  createId?: () => string;
  appVersion?: string;
  installUpdate?: () => void;
}

export interface AppServer {
  server: Server;
  service: KillerService;
  close(): Promise<void>;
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

export async function createAppServer(options: AppServerOptions): Promise<AppServer> {
  const service = createKillerService(options);
  await service.init();

  const apiHandler = createApiHandler(service, { installUpdate: options.installUpdate });
  const staticHandler = createStaticHandler(options.distDir);

  const handleRequest = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    let pathname: string;
    try {
      pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    } catch {
      sendJson(res, 400, { error: 'Petición inválida' });
      return;
    }

    try {
      if (pathname.startsWith('/api/')) {
        await apiHandler(req, res);
      } else {
        await staticHandler(req, res);
      }
    } catch {
      if (res.headersSent) {
        res.destroy();
      } else {
        sendJson(res, 500, { error: 'Error interno' });
      }
    }
  };

  const server = createServer((req, res) => {
    void handleRequest(req, res);
  });

  return {
    server,
    service,
    close(): Promise<void> {
      return new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
    },
  };
}
