import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import { createApiHandler } from './server/api';
import { createKillerService } from './server/service';

const root = fileURLToPath(new URL('.', import.meta.url));

function devApiPlugin(): Plugin {
  return {
    name: 'ruleta-dev-api',
    apply: 'serve',
    async configureServer(server) {
      const service = createKillerService({
        stateFile: path.resolve(root, '.dev-state/state.json'),
        seedPath: path.resolve(root, 'data/killers.json'),
      });
      await service.init();
      const handler = createApiHandler(service);

      server.middlewares.use((req, res, next) => {
        if (req.url?.startsWith('/api/')) {
          void handler(req, res).catch(() => {
            if (!res.headersSent) {
              res.statusCode = 500;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(JSON.stringify({ error: 'Error interno' }));
            } else if (!res.writableEnded) {
              res.end();
            }
          });
          return;
        }
        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), devApiPlugin()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
  test: {
    include: ['test/**/*.test.{ts,tsx}'],
    environment: 'node',
  },
});
