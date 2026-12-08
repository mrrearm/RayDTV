import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';

interface RayDTVAndroidBridge {
  enterFullscreenLandscape?: () => void;
  exitFullscreenOrientation?: () => void;
}

type WindowWithRayDTVAndroid = Window & {
  RayDTVAndroid?: RayDTVAndroidBridge;
};

type LockableScreenOrientation = ScreenOrientation & {
  lock?: (orientation: string) => Promise<void>;
  unlock?: () => void;
};

let landscapeLockActive = false;
let orientationLockTimer: number | null = null;

function getAndroidBridge(): RayDTVAndroidBridge | undefined {
  return typeof window !== 'undefined'
    ? (window as WindowWithRayDTVAndroid).RayDTVAndroid
    : undefined;
}

/**
 * Rileva se l'app è in esecuzione dentro l'APK Android nativo (Capacitor + MainActivity bridge).
 */
export function isNativeAndroidFullscreenBridgeAvailable(): boolean {
  return Boolean(getAndroidBridge()?.enterFullscreenLandscape) || Capacitor.isNativePlatform();
}

/**
 * Configura le barre di sistema native su Android/iOS quando l'app viene
 * eseguita come APK Capacitor, impedendo all'header di sovrapporsi
 * a orario, notifiche e percentuale batteria.
 */
export async function configureMobileStatusBar(): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    return;
  }

  try {
    await SystemBars.show();
    await SystemBars.setStyle({ style: SystemBarsStyle.Dark });
  } catch (err) {
    console.warn('SystemBars configuration skipped:', err);
  }

  try {
    await StatusBar.setOverlaysWebView({ overlay: false });
    await StatusBar.setBackgroundColor({ color: '#0A0C10' });
    await StatusBar.setStyle({ style: Style.Dark });
  } catch (err) {
    console.warn('StatusBar configuration skipped:', err);
  }
}

/**
 * Forza l'orientamento orizzontale (landscape) e nasconde le barre di sistema
 * quando il player entra in modalità schermo intero, anche con rotazione
 * automatica disattivata sullo smartphone.
 *
 * Idempotente: evita chiamate doppie che su Chrome Android bloccano il banner
 * di sistema "Scorri dall'alto per uscire dallo schermo intero".
 */
export async function enterFullscreenLandscapeMode(): Promise<void> {
  if (landscapeLockActive) {
    return;
  }
  landscapeLockActive = true;

  if (orientationLockTimer !== null) {
    window.clearTimeout(orientationLockTimer);
    orientationLockTimer = null;
  }

  const androidBridge = getAndroidBridge();

  // In APK Android usiamo esclusivamente il bridge nativo MainActivity (niente doppio lock WebView)
  if (androidBridge?.enterFullscreenLandscape) {
    try {
      androidBridge.enterFullscreenLandscape();
    } catch {
      // ignore native bridge error
    }
    return;
  }

  if (Capacitor.isNativePlatform()) {
    try {
      await SystemBars.hide();
    } catch {
      // ignore SystemBars error
    }
  }

  // Sui browser mobile (es. Chrome Android), ritardiamo leggermente orientation.lock
  // così il browser completa la transizione fullscreen e avvia correttamente il timer
  // di scomparsa automatica del banner "Scorri dall'alto per uscire".
  orientationLockTimer = window.setTimeout(() => {
    orientationLockTimer = null;
    if (!landscapeLockActive) return;
    try {
      const orientation = window.screen?.orientation as
        | LockableScreenOrientation
        | undefined;
      if (orientation?.lock && !orientation.type?.startsWith('landscape')) {
        void orientation.lock('landscape').catch(() => {
          // Desktop browsers or unsupported mobile browsers may reject orientation.lock
        });
      }
    } catch {
      // ignore orientation lock failure
    }
  }, 220);
}

/**
 * Ripristina l'orientamento standard e mostra nuovamente le barre di sistema
 * all'uscita dallo schermo intero.
 */
export async function exitFullscreenLandscapeMode(): Promise<void> {
  if (orientationLockTimer !== null) {
    window.clearTimeout(orientationLockTimer);
    orientationLockTimer = null;
  }

  const wasActive = landscapeLockActive;
  landscapeLockActive = false;

  const androidBridge = getAndroidBridge();

  if (androidBridge?.exitFullscreenOrientation) {
    if (wasActive) {
      try {
        androidBridge.exitFullscreenOrientation();
      } catch {
        // ignore native bridge error
      }
    }
    return;
  }

  if (Capacitor.isNativePlatform()) {
    try {
      await SystemBars.show();
      await SystemBars.setStyle({ style: SystemBarsStyle.Dark });
    } catch {
      // ignore SystemBars error
    }
  }

  if (!wasActive) {
    return;
  }

  try {
    const orientation = window.screen?.orientation as
      | LockableScreenOrientation
      | undefined;
    if (orientation?.unlock) {
      orientation.unlock();
    }
  } catch {
    // ignore unlock failure
  }
}
