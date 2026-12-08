import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

const androidMainDir = path.resolve('android/app/src/main');
const androidResDir = path.join(androidMainDir, 'res');
const androidValuesDir = path.join(androidResDir, 'values');
const stylesPath = path.join(androidValuesDir, 'styles.xml');
const colorsPath = path.join(androidValuesDir, 'colors.xml');
const iconBgPath = path.join(androidValuesDir, 'ic_launcher_background.xml');
const manifestPath = path.join(androidMainDir, 'AndroidManifest.xml');
const logoSourcePath = path.resolve(
  'src/assets/images/raydtv_app_icon_1795710690618.jpg'
);

if (!fs.existsSync(androidValuesDir)) {
  console.error(
    'Cartella android/ non trovata. Esegui prima "npx cap add android" e "npx cap sync android".'
  );
  process.exit(1);
}

// 1. Colori tema scuro RayDTV (#0A0C10 + blu broadcast #2563EB)
const colorsXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="colorPrimary">#0A0C10</color>
    <color name="colorPrimaryDark">#0A0C10</color>
    <color name="colorAccent">#2563EB</color>
    <color name="statusBarBg">#0A0C10</color>
    <color name="navBarBg">#0A0C10</color>
</resources>
`;

// 2. Stile Android scuro con icone chiare nella status bar e sfondo #0A0C10 dietro le barre di sistema
const stylesXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>

    <style name="AppTheme" parent="Theme.AppCompat.NoActionBar">
        <item name="colorPrimary">@color/colorPrimary</item>
        <item name="colorPrimaryDark">@color/colorPrimaryDark</item>
        <item name="colorAccent">@color/colorAccent</item>
        <item name="android:windowBackground">@color/statusBarBg</item>
    </style>

    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:windowBackground">@color/statusBarBg</item>
        <item name="android:statusBarColor">@color/statusBarBg</item>
        <item name="android:windowLightStatusBar">false</item>
        <item name="android:navigationBarColor">@color/navBarBg</item>
        <item name="android:windowLightNavigationBar">false</item>
    </style>

    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="android:background">@drawable/splash</item>
        <item name="android:windowBackground">@color/statusBarBg</item>
        <item name="android:statusBarColor">@color/statusBarBg</item>
        <item name="android:windowLightStatusBar">false</item>
    </style>

</resources>
`;

// 3. Sfondo icona adattiva blu RayDTV in continuità con l'icona TV
const icLauncherBgXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#1D4ED8</color>
</resources>
`;

fs.writeFileSync(colorsPath, colorsXml, 'utf8');
fs.writeFileSync(stylesPath, stylesXml, 'utf8');
fs.writeFileSync(iconBgPath, icLauncherBgXml, 'utf8');

// 4. Abilita accelerazione hardware e traffico HTTP per i flussi regionali in AndroidManifest.xml
function patchAndroidManifest() {
  if (!fs.existsSync(manifestPath)) return;
  let manifest = fs.readFileSync(manifestPath, 'utf8');
  if (!manifest.includes('android:usesCleartextTraffic')) {
    manifest = manifest.replace(
      '<application',
      '<application\n        android:usesCleartextTraffic="true"\n        android:hardwareAccelerated="true"'
    );
  } else if (!manifest.includes('android:hardwareAccelerated')) {
    manifest = manifest.replace(
      '<application',
      '<application\n        android:hardwareAccelerated="true"'
    );
  }
  fs.writeFileSync(manifestPath, manifest, 'utf8');
}

// 4b. Configura MainActivity.java con bridge nativo per rotazione automatica in orizzontale
// durante il fullscreen (anche se la rotazione automatica di Android è disattivata)
function patchMainActivity() {
  const mainActivityPath = path.join(
    androidMainDir,
    'java',
    'it',
    'raydtv',
    'app',
    'MainActivity.java'
  );
  if (!fs.existsSync(path.dirname(mainActivityPath))) {
    fs.mkdirSync(path.dirname(mainActivityPath), { recursive: true });
  }

  const mainActivityJava = `package it.raydtv.app;

import android.content.pm.ActivityInfo;
import android.os.Build;
import android.os.Bundle;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private volatile boolean isFullscreenActive = false;
    private OnBackPressedCallback fullscreenBackCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebView webView = this.bridge.getWebView();
            webView.getSettings().setMediaPlaybackRequiresUserGesture(false);
            webView.addJavascriptInterface(new RayDTVFullscreenBridge(), "RayDTVAndroid");
        }

        fullscreenBackCallback = new OnBackPressedCallback(false) {
            @Override
            public void handleOnBackPressed() {
                exitFullscreenInternal(true);
            }
        };
        getOnBackPressedDispatcher().addCallback(this, fullscreenBackCallback);
    }

    private void exitFullscreenInternal(boolean notifyWeb) {
        runOnUiThread(() -> {
            if (!isFullscreenActive) {
                return;
            }
            isFullscreenActive = false;
            if (fullscreenBackCallback != null) {
                fullscreenBackCallback.setEnabled(false);
            }
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
            Window window = getWindow();
            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                WindowManager.LayoutParams lp = window.getAttributes();
                lp.layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT;
                window.setAttributes(lp);
            }
            WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(
                window,
                window.getDecorView()
            );
            if (controller != null) {
                controller.show(WindowInsetsCompat.Type.systemBars());
                controller.setAppearanceLightStatusBars(false);
                controller.setAppearanceLightNavigationBars(false);
            }
            ViewCompat.requestApplyInsets(window.getDecorView());

            if (notifyWeb && this.bridge != null && this.bridge.getWebView() != null) {
                this.bridge
                    .getWebView()
                    .evaluateJavascript(
                        "window.dispatchEvent(new Event('raydtv-exit-fullscreen'));",
                        null
                    );
            }
        });
    }

    private class RayDTVFullscreenBridge {

        @JavascriptInterface
        public void enterFullscreenLandscape() {
            runOnUiThread(() -> {
                if (isFullscreenActive) {
                    return;
                }
                isFullscreenActive = true;
                if (fullscreenBackCallback != null) {
                    fullscreenBackCallback.setEnabled(true);
                }
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                Window window = getWindow();
                window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    WindowManager.LayoutParams lp = window.getAttributes();
                    lp.layoutInDisplayCutoutMode =
                        WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
                    window.setAttributes(lp);
                }
                WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(
                    window,
                    window.getDecorView()
                );
                if (controller != null) {
                    controller.setSystemBarsBehavior(
                        WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                    );
                    controller.hide(WindowInsetsCompat.Type.systemBars());
                }
            });
        }

        @JavascriptInterface
        public void exitFullscreenOrientation() {
            exitFullscreenInternal(false);
        }
    }
}
`;

  fs.writeFileSync(mainActivityPath, mainActivityJava, 'utf8');
  console.log('MainActivity.java aggiornato con rotazione automatica landscape in fullscreen.');
}

// 5. Generazione icone TV RayDTV (legacy + adaptive) e splash screen scuro
function applyAndroidIcons() {
  if (!fs.existsSync(logoSourcePath)) {
    console.warn('Icona RayDTV non trovata, salto generazione icone.');
    return;
  }

  const densities = [
    { folder: 'mipmap-mdpi', legacy: 48, foreground: 108 },
    { folder: 'mipmap-hdpi', legacy: 72, foreground: 162 },
    { folder: 'mipmap-xhdpi', legacy: 96, foreground: 216 },
    { folder: 'mipmap-xxhdpi', legacy: 144, foreground: 324 },
    { folder: 'mipmap-xxxhdpi', legacy: 192, foreground: 432 },
  ];

  // Rimuove eventuali .webp preesistenti per evitare conflitti di risorse duplicate in Gradle/AAPT2
  for (const d of densities) {
    const dir = path.join(androidResDir, d.folder);
    fs.mkdirSync(dir, { recursive: true });
    for (const file of fs.readdirSync(dir)) {
      if (file.startsWith('ic_launcher') && file.endsWith('.webp')) {
        fs.unlinkSync(path.join(dir, file));
      }
    }
  }

  const pyScript = `
import os, sys
from PIL import Image, ImageDraw

src_path = sys.argv[1]
res_dir = sys.argv[2]
raw = Image.open(src_path).convert("RGBA")

# Ritaglia il margine chiaro esterno per ottenere un'icona TV blu pieno bordo-bordo
w_raw, h_raw = raw.size
pad = int(min(w_raw, h_raw) * 0.14)
cropped = raw.crop((pad, pad, w_raw - pad, h_raw - pad))

densities = [
    ("mipmap-mdpi", 48, 108),
    ("mipmap-hdpi", 72, 162),
    ("mipmap-xhdpi", 96, 216),
    ("mipmap-xxhdpi", 144, 324),
    ("mipmap-xxxhdpi", 192, 432),
]

for folder, legacy_size, fg_size in densities:
    out_dir = os.path.join(res_dir, folder)
    os.makedirs(out_dir, exist_ok=True)

    # Icona standard arrotondata
    legacy = cropped.resize((legacy_size, legacy_size), Image.Resampling.LANCZOS)
    mask = Image.new("L", (legacy_size, legacy_size), 0)
    draw = ImageDraw.Draw(mask)
    radius = max(8, int(legacy_size * 0.22))
    draw.rounded_rectangle((0, 0, legacy_size, legacy_size), radius=radius, fill=255)
    rounded_legacy = Image.new("RGBA", (legacy_size, legacy_size), (0, 0, 0, 0))
    rounded_legacy.paste(legacy, (0, 0), mask)
    rounded_legacy.save(os.path.join(out_dir, "ic_launcher.png"), "PNG")

    # Icona tonda
    round_mask = Image.new("L", (legacy_size, legacy_size), 0)
    ImageDraw.Draw(round_mask).ellipse((0, 0, legacy_size, legacy_size), fill=255)
    round_img = Image.new("RGBA", (legacy_size, legacy_size), (0, 0, 0, 0))
    round_img.paste(legacy, (0, 0), round_mask)
    round_img.save(os.path.join(out_dir, "ic_launcher_round.png"), "PNG")

    # Foreground icona adattiva (safe-zone centrale su sfondo blu #1D4ED8)
    fg_canvas = Image.new("RGBA", (fg_size, fg_size), (0, 0, 0, 0))
    inner_size = int(round(fg_size * 0.68))
    inner_img = cropped.resize((inner_size, inner_size), Image.Resampling.LANCZOS)
    inner_mask = Image.new("L", (inner_size, inner_size), 0)
    ImageDraw.Draw(inner_mask).rounded_rectangle(
        (0, 0, inner_size, inner_size), radius=int(inner_size * 0.2), fill=255
    )
    offset = (fg_size - inner_size) // 2
    fg_canvas.paste(inner_img, (offset, offset), inner_mask)
    fg_canvas.save(os.path.join(out_dir, "ic_launcher_foreground.png"), "PNG")

# Splash screen scuro (#0A0C10) con icona TV RayDTV centrata
for splash_folder, size in [
    ("drawable", (1080, 1920)),
    ("drawable-port-mdpi", (320, 480)),
    ("drawable-port-hdpi", (480, 800)),
    ("drawable-port-xhdpi", (720, 1280)),
    ("drawable-port-xxhdpi", (960, 1600)),
    ("drawable-port-xxxhdpi", (1280, 1920)),
    ("drawable-land-mdpi", (480, 320)),
    ("drawable-land-hdpi", (800, 480)),
    ("drawable-land-xhdpi", (1280, 720)),
    ("drawable-land-xxhdpi", (1600, 960)),
    ("drawable-land-xxxhdpi", (1920, 1280)),
]:
    s_dir = os.path.join(res_dir, splash_folder)
    if os.path.isdir(s_dir):
        w, h = size
        canvas = Image.new("RGBA", (w, h), (10, 12, 16, 255))
        logo_dim = int(min(w, h) * 0.34)
        resized = cropped.resize((logo_dim, logo_dim), Image.Resampling.LANCZOS)
        r_mask = Image.new("L", (logo_dim, logo_dim), 0)
        ImageDraw.Draw(r_mask).rounded_rectangle(
            (0, 0, logo_dim, logo_dim), radius=int(logo_dim * 0.22), fill=255
        )
        canvas.paste(resized, ((w - logo_dim) // 2, (h - logo_dim) // 2), r_mask)
        canvas.convert("RGB").save(os.path.join(s_dir, "splash.png"), "PNG")

print("Icone TV e splash screen RayDTV generati con successo.")
`;

  try {
    execFileSync('python3', ['-c', pyScript, logoSourcePath, androidResDir], {
      stdio: 'inherit',
    });
  } catch {
    console.warn('Pillow non disponibile: uso copia diretta dell’icona nelle cartelle mipmap.');
    for (const d of densities) {
      const dir = path.join(androidResDir, d.folder);
      fs.copyFileSync(logoSourcePath, path.join(dir, 'ic_launcher.png'));
      fs.copyFileSync(logoSourcePath, path.join(dir, 'ic_launcher_round.png'));
      fs.copyFileSync(logoSourcePath, path.join(dir, 'ic_launcher_foreground.png'));
    }
  }
}

patchAndroidManifest();
patchMainActivity();
applyAndroidIcons();
console.log('Configurazione Android RayDTV completata (icona TV, status bar, rotazione landscape e streaming abilitato).');
