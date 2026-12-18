import { createRequire } from 'node:module';
import type { AppUpdater } from 'electron-updater';

/** Cada cuánto vuelve a buscar actualizaciones mientras la app sigue abierta. */
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;

export interface AutoUpdates {
  /** Cierra la app e instala la versión ya descargada. */
  install(): void;
}

/**
 * Busca versiones nuevas en las Releases de GitHub (configuradas en
 * package.json → build.publish), las descarga en segundo plano y avisa con
 * `onReady` cuando una está lista. Si no puede comprobarlo (sin internet,
 * GitHub caído), lo vuelve a intentar en la próxima comprobación.
 */
export function startAutoUpdates(onReady: (version: string) => void): AutoUpdates {
  // electron-updater es CommonJS y el proceso principal se compila como ESM.
  const require = createRequire(import.meta.url);
  const { autoUpdater } = require('electron-updater') as { autoUpdater: AppUpdater };

  autoUpdater.autoDownload = true;
  // Si se cierra la app sin pulsar «Reiniciar», se instala igualmente al salir.
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('update-downloaded', (info) => {
    onReady(info.version);
  });
  autoUpdater.on('error', (error) => {
    console.warn('[actualizaciones]', error instanceof Error ? error.message : error);
  });

  const check = (): void => {
    autoUpdater.checkForUpdates().catch((error: unknown) => {
      console.warn('[actualizaciones]', error instanceof Error ? error.message : error);
    });
  };
  check();
  setInterval(check, CHECK_INTERVAL_MS).unref();

  return {
    install() {
      // Instalación silenciosa y volver a abrir la app al terminar.
      autoUpdater.quitAndInstall(true, true);
    },
  };
}
