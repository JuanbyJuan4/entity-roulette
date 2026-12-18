import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { listenWithFallback } from '../server/port';

const servers: http.Server[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => closeServer(server)));
});

function track(server: http.Server): http.Server {
  servers.push(server);
  return server;
}

function listen(server: http.Server, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error): void => reject(error);
    server.once('error', onError);
    server.listen(port, '127.0.0.1', () => {
      server.removeListener('error', onError);
      resolve();
    });
  });
}

function closeServer(server: http.Server): Promise<void> {
  if (!server.listening) return Promise.resolve();
  return new Promise((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
}

async function busyPortWithFreeSuccessor(): Promise<number> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const blocker = track(http.createServer());
    await listen(blocker, 0);
    const port = (blocker.address() as AddressInfo).port;
    if (port >= 65535) {
      await closeServer(blocker);
      continue;
    }
    const probe = http.createServer();
    try {
      await listen(probe, port + 1);
      await closeServer(probe);
      return port;
    } catch {
      await closeServer(probe);
      await closeServer(blocker);
    }
  }
  throw new Error('No se encontró un puerto ocupado con sucesor libre');
}

describe('listenWithFallback', () => {
  it('salta al siguiente puerto cuando el inicial está ocupado', async () => {
    const busyPort = await busyPortWithFreeSuccessor();

    const server = track(http.createServer());
    const port = await listenWithFallback(server, {
      host: '127.0.0.1',
      startPort: busyPort,
      endPort: busyPort + 10,
    });

    expect(Number.isInteger(port)).toBe(true);
    expect(port).toBeGreaterThan(busyPort);
    expect(port).toBeLessThanOrEqual(busyPort + 10);
    expect(port).toBe((server.address() as AddressInfo).port);
  });

  it('rechaza cuando el rango está agotado', async () => {
    const blocker = track(http.createServer());
    await listen(blocker, 0);
    const busyPort = (blocker.address() as AddressInfo).port;

    const server = track(http.createServer());
    await expect(
      listenWithFallback(server, { host: '127.0.0.1', startPort: busyPort, endPort: busyPort }),
    ).rejects.toThrow('No hay puertos disponibles');
  });
});
