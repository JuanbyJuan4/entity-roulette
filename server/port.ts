import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export function listenWithFallback(
  server: Server,
  options: { host: string; startPort: number; endPort: number },
): Promise<number> {
  return new Promise((resolve, reject) => {
    let nextPort = options.startPort;

    const tryPort = (): void => {
      if (nextPort > options.endPort) {
        reject(new Error('No hay puertos disponibles'));
        return;
      }

      const port = nextPort;
      nextPort += 1;

      const onError = (error: NodeJS.ErrnoException): void => {
        server.removeListener('listening', onListening);
        if (error.code === 'EADDRINUSE' || error.code === 'EACCES') {
          tryPort();
          return;
        }
        reject(error);
      };

      const onListening = (): void => {
        server.removeListener('error', onError);
        resolve((server.address() as AddressInfo).port);
      };

      server.once('error', onError);
      server.once('listening', onListening);
      try {
        server.listen(port, options.host);
      } catch (error) {
        server.removeListener('error', onError);
        server.removeListener('listening', onListening);
        reject(error);
      }
    };

    tryPort();
  });
}
