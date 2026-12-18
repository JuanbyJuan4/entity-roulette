import path from 'node:path';
import { app, BrowserWindow, dialog } from 'electron';
import { createAppServer, type AppServer } from '../server/app-server';
import { listenWithFallback } from '../server/port';
import { startAutoUpdates, type AutoUpdates } from './updater';

const APP_NAME = 'Entity Roulette';

// La app se llamaba «Ruleta DBD». Electron nombra la carpeta de datos (ajustes,
// lista de killers) según el nombre del producto, así que se fija la carpeta
// anterior para que quien actualice no pierda nada. Debe ir antes del bloqueo
// de instancia única, que también vive en esa carpeta.
app.setPath('userData', path.join(app.getPath('appData'), 'Ruleta DBD'));

let mainWindow: BrowserWindow | null = null;
let appServer: AppServer | null = null;
let updates: AutoUpdates | null = null;

function focusExistingWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.show();
  mainWindow.focus();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    focusExistingWindow();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });

  app.on('before-quit', () => {
    const server = appServer;
    appServer = null;
    if (server) {
      void server.close();
    }
  });

  void app
    .whenReady()
    .then(async () => {
      try {
        const devUrl = process.env.VITE_DEV_SERVER_URL;
        let url: string;

        if (devUrl) {
          url = devUrl;
        } else {
          const root = app.getAppPath();
          appServer = await createAppServer({
            distDir: path.join(root, 'dist'),
            seedPath: path.join(root, 'data', 'killers.json'),
            stateFile: path.join(app.getPath('userData'), 'state.json'),
            appVersion: app.getVersion(),
            installUpdate: () => updates?.install(),
          });

          try {
            const port = await listenWithFallback(appServer.server, {
              host: '127.0.0.1',
              startPort: Number(process.env.PORT) || 5173,
              endPort: 5183,
            });
            url = `http://127.0.0.1:${port}/`;
          } catch {
            dialog.showErrorBox(
              APP_NAME,
              'No se pudo iniciar el servidor local (puertos 5173–5183 ocupados).',
            );
            app.quit();
            return;
          }
        }

        mainWindow = new BrowserWindow({
          width: 1200,
          height: 820,
          autoHideMenuBar: true,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
          },
        });

        mainWindow.on('closed', () => {
          mainWindow = null;
        });

        await mainWindow.loadURL(url);

        // Solo la app instalada se actualiza; al desarrollar no hay Releases que mirar.
        if (app.isPackaged && appServer) {
          const server = appServer;
          updates = startAutoUpdates((version) => server.service.setUpdateReady(version));
        }
      } catch (error) {
        const detail = error instanceof Error && error.message ? `: ${error.message}` : '';
        dialog.showErrorBox(
          APP_NAME,
          `No se pudo iniciar la aplicación${detail}`,
        );
        app.quit();
      }
    })
    .catch((error: unknown) => {
      const detail = error instanceof Error && error.message ? `: ${error.message}` : '';
      dialog.showErrorBox(APP_NAME, `No se pudo iniciar la aplicación${detail}`);
      app.quit();
    });
}
