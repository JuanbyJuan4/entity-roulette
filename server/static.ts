import { readFile, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wav': 'audio/wav',
};

function sendError(res: ServerResponse, status: number, message: string): void {
  if (res.headersSent) {
    res.end();
    return;
  }
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ error: message }));
}

function extractRawPath(rawUrl: string): string | null {
  if (rawUrl.startsWith('/')) {
    const end = rawUrl.search(/[?#]/);
    return end === -1 ? rawUrl : rawUrl.slice(0, end);
  }
  const match = /^[a-zA-Z][a-zA-Z\d+.-]*:\/\/[^/?#]*(\/[^?#]*)?/.exec(rawUrl);
  if (!match) return null;
  return match[1] ?? '/';
}

export function createStaticHandler(
  distDir: string,
): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  const root = path.resolve(distDir);

  return async (req, res): Promise<void> => {
    const method = req.method ?? 'GET';
    if (method !== 'GET' && method !== 'HEAD') {
      sendError(res, 405, 'Método no permitido');
      return;
    }

    const rawUrl = req.url ?? '/';
    let pathname: string;
    try {
      pathname = new URL(rawUrl, 'http://localhost').pathname;
    } catch {
      sendError(res, 400, 'Petición inválida');
      return;
    }

    const rawPath = extractRawPath(rawUrl);
    let rawDecodedPath: string | null = null;
    if (rawPath !== null) {
      try {
        rawDecodedPath = decodeURIComponent(rawPath);
      } catch {
        sendError(res, 400, 'Petición inválida');
        return;
      }
    }

    let decoded: string;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      sendError(res, 400, 'Petición inválida');
      return;
    }

    const pathsToCheck = rawDecodedPath === null ? [decoded] : [rawDecodedPath, decoded];
    if (
      pathsToCheck.some(
        (value) =>
          value.split(/[\\/]+/).some((segment) => segment === '..') || value.includes('\0'),
      )
    ) {
      sendError(res, 404, 'No encontrado');
      return;
    }

    const relativePath = decoded.replace(/^[\\/]+/, '');
    const candidate = relativePath === '' ? 'index.html' : relativePath;
    const filePath = path.resolve(root, candidate);
    if (filePath !== root && !filePath.startsWith(root + path.sep)) {
      sendError(res, 404, 'No encontrado');
      return;
    }

    try {
      const fileInfo = await stat(filePath);
      if (!fileInfo.isFile()) {
        sendError(res, 404, 'No encontrado');
        return;
      }

      const contentType =
        CONTENT_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream';

      if (method === 'HEAD') {
        res.writeHead(200, {
          'Content-Type': contentType,
          'Content-Length': fileInfo.size,
        });
        res.end();
        return;
      }

      const data = await readFile(filePath);
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': data.byteLength,
      });
      res.end(data);
    } catch {
      sendError(res, 404, 'No encontrado');
    }
  };
}
