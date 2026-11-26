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
 */
export async function enterFullscreenLandscapeMode(): Promise<void> {
  const androidBridge =
    typeof window !== 'undefined'
      ? (window as WindowWithRayDTVAndroid).RayDTVAndroid
      : undefined;

  if (androidBridge?.enterFullscreenLandscape) {
    try {
      androidBridge.enterFullscreenLandscape();
    } catch {
      // ignore native bridge error
    }
  } else if (Capacitor.isNativePlatform()) {
    try {
      await SystemBars.hide();
    } catch {
      // ignore SystemBars error
    }
  }

  try {
    const orientation = window.screen?.orientation as
      | LockableScreenOrientation
      | undefined;
    if (orientation?.lock) {
      await orientation.lock('landscape');
    }
  } catch {
    // Desktop browsers or unsupported mobile browsers may reject orientation.lock
  }
}

/**
 * Ripristina l'orientamento standard e mostra nuovamente le barre di sistema
 * all'uscita dallo schermo intero.
 */
export async function exitFullscreenLandscapeMode(): Promise<void> {
  const androidBridge =
    typeof window !== 'undefined'
      ? (window as WindowWithRayDTVAndroid).RayDTVAndroid
      : undefined;

  if (androidBridge?.exitFullscreenOrientation) {
    try {
      androidBridge.exitFullscreenOrientation();
    } catch {
      // ignore native bridge error
    }
  } else if (Capacitor.isNativePlatform()) {
    try {
      await SystemBars.show();
      await SystemBars.setStyle({ style: SystemBarsStyle.Dark });
    } catch {
      // ignore SystemBars error
    }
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
