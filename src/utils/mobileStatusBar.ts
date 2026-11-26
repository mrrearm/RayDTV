import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';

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
