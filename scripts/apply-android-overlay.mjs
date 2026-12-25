import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const srcKotlinDir = path.join(rootDir, 'desktop', 'android-overlay', 'kotlin', 'io', 'github', 'thedreamty', 'snipe');
const srcResDir = path.join(rootDir, 'desktop', 'android-overlay', 'res');
const genAppDir = path.join(rootDir, 'desktop', 'src-tauri', 'gen', 'android', 'app');
const dstKotlinDir = path.join(genAppDir, 'src', 'main', 'java', 'io', 'github', 'thedreamty', 'snipe');
const dstResDir = path.join(genAppDir, 'src', 'main', 'res');
const manifestPath = path.join(genAppDir, 'src', 'main', 'AndroidManifest.xml');
const gradlePath = path.join(genAppDir, 'build.gradle.kts');

if (!fs.existsSync(genAppDir)) {
  console.error('Android project not initialized yet. Run `tauri android init --ci` first.');
  process.exit(1);
}

function copyDirRecursive(src, dst) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const dstPath = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, dstPath);
    } else {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

// 1. Copy Kotlin overlay service, boot receiver, bridge, and MainActivity
fs.mkdirSync(dstKotlinDir, { recursive: true });
for (const file of fs.readdirSync(srcKotlinDir)) {
  if (file.endsWith('.kt')) {
    fs.copyFileSync(path.join(srcKotlinDir, file), path.join(dstKotlinDir, file));
    console.log(`Copied ${file}`);
  }
}

// 2. Copy Android launcher icons & status bar icon resources
if (fs.existsSync(srcResDir)) {
  copyDirRecursive(srcResDir, dstResDir);
  console.log('Copied SNIPE Android icon resources');
}

// 3. Patch AndroidManifest.xml idempotently
let manifest = fs.readFileSync(manifestPath, 'utf8');

if (!manifest.includes('android:usesCleartextTraffic')) {
  manifest = manifest.replace('<application ', '<application android:usesCleartextTraffic="true" ');
}

if (!manifest.includes('android:roundIcon=')) {
  manifest = manifest.replace(
    'android:icon="@mipmap/ic_launcher"',
    'android:icon="@mipmap/ic_launcher"\n        android:roundIcon="@mipmap/ic_launcher_round"'
  );
}

const perms = [
  'android.permission.SYSTEM_ALERT_WINDOW',
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_SPECIAL_USE',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.RECEIVE_BOOT_COMPLETED',
  'android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
  'android.permission.REQUEST_INSTALL_PACKAGES',
];
for (const perm of perms) {
  if (!manifest.includes(perm)) {
    manifest = manifest.replace(
      '<application',
      `    <uses-permission android:name="${perm}" />\n\n    <application`
    );
  }
}

if (!manifest.includes('SnipeOverlayService')) {
  const serviceXml = `
        <service
            android:name=".SnipeOverlayService"
            android:exported="false"
            android:stopWithTask="false"
            android:foregroundServiceType="specialUse">
            <property
                android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE"
                android:value="Display incoming meme overlays from friends" />
        </service>
    </application>`;
  manifest = manifest.replace('</application>', serviceXml);
} else if (!manifest.includes('android:stopWithTask="false"')) {
  manifest = manifest.replace(
    'android:name=".SnipeOverlayService"',
    'android:name=".SnipeOverlayService"\n            android:stopWithTask="false"'
  );
}

if (!manifest.includes('SnipeBootReceiver')) {
  const receiverXml = `
        <receiver
            android:name=".SnipeBootReceiver"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.BOOT_COMPLETED" />
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
            </intent-filter>
        </receiver>
    </application>`;
  manifest = manifest.replace('</application>', receiverXml);
}

fs.writeFileSync(manifestPath, manifest, 'utf8');
console.log('Patched AndroidManifest.xml');

// 4. Patch app/build.gradle.kts idempotently
let gradle = fs.readFileSync(gradlePath, 'utf8');

if (!gradle.includes('com.squareup.okhttp3:okhttp')) {
  gradle = gradle.replace(
    /dependencies\s*\{/,
    'dependencies {\n    implementation("com.squareup.okhttp3:okhttp:4.12.0")'
  );
}

// Ensure release APK allows HTTP LAN/numeric-IP servers and is signed with debug keystore when no custom keystore is configured
gradle = gradle.replace(
  'manifestPlaceholders["usesCleartextTraffic"] = "false"',
  'manifestPlaceholders["usesCleartextTraffic"] = "true"'
);
if (!gradle.includes('signingConfig = signingConfigs.getByName("debug")')) {
  gradle = gradle.replace(
    /getByName\("release"\)\s*\{/,
    'getByName("release") {\n            signingConfig = signingConfigs.getByName("debug")'
  );
}

fs.writeFileSync(gradlePath, gradle, 'utf8');
console.log('Patched build.gradle.kts');

// 5. Patch buildSrc BuildTask.kt so Gradle runs `@tauri-apps/cli@2` via npx even without package.json in desktop/src-tauri
const buildTaskPath = path.join(
  rootDir,
  'desktop',
  'src-tauri',
  'gen',
  'android',
  'buildSrc',
  'src',
  'main',
  'java',
  'io',
  'github',
  'thedreamty',
  'snipe',
  'kotlin',
  'BuildTask.kt'
);
if (fs.existsSync(buildTaskPath)) {
  let bt = fs.readFileSync(buildTaskPath, 'utf8');
  bt = bt.replace('val executable = """npm""";', 'val executable = """npx""";');
  bt = bt.replace(
    'val args = listOf("run", "--", "tauri", "android", "android-studio-script");',
    'val args = listOf("--yes", "@tauri-apps/cli@2", "android", "android-studio-script");'
  );
  fs.writeFileSync(buildTaskPath, bt, 'utf8');
  console.log('Patched BuildTask.kt');
}
