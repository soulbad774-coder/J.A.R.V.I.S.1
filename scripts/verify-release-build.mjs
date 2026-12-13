#!/usr/bin/env node
/**
 * J.A.R.V.I.S. Automated Build Verification & Android Asset Packager
 *
 * Modes:
 *   --sync   Copies production dist/ assets into app/src/main/assets/ while
 *            excluding transient workspace attachments (assets/aistudio/**),
 *            writes app/src/main/assets/asset-manifest.json, and verifies everything.
 *   (default) Verifies dist/, app/src/main/assets/, AndroidManifest.xml permissions,
 *             native Kotlin bridge/permission sources, and Android resource files.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const DIST_DIR = path.join(ROOT, 'dist');
const ANDROID_ASSETS_DIR = path.join(ROOT, 'app', 'src', 'main', 'assets');
const MANIFEST_PATH = path.join(ROOT, 'app', 'src', 'main', 'AndroidManifest.xml');

const EXCLUDED_ASSET_SEGMENTS = new Set(['aistudio']);

const REQUIRED_MANIFEST_PERMISSIONS = [
  'android.permission.INTERNET',
  'android.permission.ACCESS_NETWORK_STATE',
  'android.permission.CAMERA',
  'android.permission.RECORD_AUDIO',
  'android.permission.ACCESS_FINE_LOCATION',
  'android.permission.ACCESS_COARSE_LOCATION',
  'android.permission.READ_CONTACTS',
  'android.permission.READ_MEDIA_IMAGES',
  'android.permission.POST_NOTIFICATIONS',
];

const REQUIRED_KOTLIN_SOURCES = [
  'app/src/main/java/com/jarvis/os/MainActivity.kt',
  'app/src/main/java/com/jarvis/os/bridge/JarvisWebBridge.kt',
  'app/src/main/java/com/jarvis/os/network/AndroidGeminiClient.kt',
  'app/src/main/java/com/jarvis/os/permissions/StartupPermissionManager.kt',
  'app/src/main/java/com/jarvis/os/service/JarvisWakeWordService.kt',
];

const REQUIRED_ANDROID_RESOURCES = [
  'app/src/main/res/drawable/ic_jarvis_launcher.xml',
  'app/src/main/res/values/strings.xml',
  'app/src/main/res/values/themes.xml',
  'app/src/main/res/xml/network_security_config.xml',
];

function fail(message) {
  console.error(`[verify-release-build] ERROR: ${message}`);
  process.exit(1);
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function walkFiles(dir, baseDir = dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(baseDir, full).split(path.sep).join('/');
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, baseDir));
    } else if (entry.isFile()) {
      results.push({ full, rel });
    }
  }
  return results.sort((a, b) => a.rel.localeCompare(b.rel));
}

function isExcludedRelPath(relPath) {
  const parts = relPath.split('/');
  return parts.some((segment) => EXCLUDED_ASSET_SEGMENTS.has(segment));
}

function syncDistToAndroidAssets() {
  if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    fail('dist/index.html not found. Run `npm run build` before syncing Android assets.');
  }

  fs.rmSync(ANDROID_ASSETS_DIR, { recursive: true, force: true });
  fs.mkdirSync(ANDROID_ASSETS_DIR, { recursive: true });

  const distFiles = walkFiles(DIST_DIR);
  const packaged = [];

  for (const file of distFiles) {
    if (isExcludedRelPath(file.rel)) {
      console.log(`[verify-release-build] Skipping non-release attachment: ${file.rel}`);
      continue;
    }
    const target = path.join(ANDROID_ASSETS_DIR, file.rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(file.full, target);
    const stat = fs.statSync(target);
    packaged.push({
      path: file.rel,
      bytes: stat.size,
      sha256: sha256File(target),
    });
  }

  const assetManifest = {
    schemaVersion: 1,
    generatedAtUtc: new Date().toISOString(),
    fileCount: packaged.length,
    totalBytes: packaged.reduce((sum, item) => sum + item.bytes, 0),
    files: packaged,
  };

  fs.writeFileSync(
    path.join(ANDROID_ASSETS_DIR, 'asset-manifest.json'),
    `${JSON.stringify(assetManifest, null, 2)}\n`,
    'utf8'
  );

  console.log(
    `[verify-release-build] Synced ${packaged.length} production asset(s) (${assetManifest.totalBytes} bytes) to app/src/main/assets/`
  );
}

function verifyKotlinSyntax(relPath) {
  const fullPath = path.join(ROOT, relPath);
  if (!fs.existsSync(fullPath)) {
    fail(`Missing required Kotlin source: ${relPath}`);
  }
  const src = fs.readFileSync(fullPath, 'utf8');
  let brace = 0;
  let paren = 0;
  let inStr = false;
  let inTripleStr = false;
  let inLineCmt = false;
  let inBlkCmt = false;

  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    const n = src[i + 1];
    const n2 = src[i + 2];

    if (inLineCmt) {
      if (c === '\n') inLineCmt = false;
      continue;
    }
    if (inBlkCmt) {
      if (c === '*' && n === '/') {
        inBlkCmt = false;
        i++;
      }
      continue;
    }
    if (inTripleStr) {
      if (c === '"' && n === '"' && n2 === '"') {
        inTripleStr = false;
        i += 2;
      }
      continue;
    }
    if (inStr) {
      if (c === '\\') {
        i++;
        continue;
      }
      if (c === '"') inStr = false;
      continue;
    }
    if (c === '/' && n === '/') {
      inLineCmt = true;
      i++;
      continue;
    }
    if (c === '/' && n === '*') {
      inBlkCmt = true;
      i++;
      continue;
    }
    if (c === '"' && n === '"' && n2 === '"') {
      inTripleStr = true;
      i += 2;
      continue;
    }
    if (c === '"') {
      inStr = true;
      continue;
    }
    if (c === '{') brace++;
    else if (c === '}') brace--;
    if (c === '(') paren++;
    else if (c === ')') paren--;

    if (brace < 0 || paren < 0) {
      fail(`Unbalanced delimiter in ${relPath} at char offset ${i}`);
    }
  }

  if (brace !== 0 || paren !== 0) {
    fail(`Unbalanced delimiters in ${relPath} (brace=${brace}, paren=${paren})`);
  }
}

function verifyPackagedAssetsAndSources() {
  const indexHtmlPath = path.join(ANDROID_ASSETS_DIR, 'index.html');
  if (!fs.existsSync(indexHtmlPath)) {
    fail('app/src/main/assets/index.html is missing. Run `npm run sync:android`.');
  }

  const assetFiles = walkFiles(ANDROID_ASSETS_DIR);
  const jsFiles = assetFiles.filter((f) => f.rel.endsWith('.js'));
  const cssFiles = assetFiles.filter((f) => f.rel.endsWith('.css'));

  if (jsFiles.length < 1) {
    fail('No bundled JavaScript files found under app/src/main/assets/.');
  }
  if (cssFiles.length < 1) {
    fail('No bundled CSS files found under app/src/main/assets/.');
  }

  // Ensure no transient chat/debug attachments leaked into packaged assets
  const leaked = assetFiles.filter((f) => isExcludedRelPath(f.rel));
  if (leaked.length > 0) {
    fail(`Transient non-release files found in app/src/main/assets/: ${leaked.map((f) => f.rel).join(', ')}`);
  }

  // Verify every local script/stylesheet reference in index.html exists in app/src/main/assets/
  const indexHtml = fs.readFileSync(indexHtmlPath, 'utf8');
  const refRegex = /(?:src|href)="(\/[^"]+|\.\/[^"]+)"/g;
  let match;
  let checkedRefs = 0;
  while ((match = refRegex.exec(indexHtml)) !== null) {
    const rawRef = match[1];
    if (rawRef.startsWith('//')) continue;
    const normalized = rawRef.replace(/^\/+/, '').replace(/^\.\//, '');
    const resolvedPath = path.join(ANDROID_ASSETS_DIR, normalized);
    if (!fs.existsSync(resolvedPath)) {
      fail(`app/src/main/assets/index.html references missing asset: ${rawRef}`);
    }
    checkedRefs++;
  }
  if (checkedRefs < 2) {
    fail(`Expected at least 2 local bundle references (JS + CSS) in index.html, found ${checkedRefs}.`);
  }

  // Verify asset-manifest.json exists and matches files on disk
  const assetManifestPath = path.join(ANDROID_ASSETS_DIR, 'asset-manifest.json');
  if (!fs.existsSync(assetManifestPath)) {
    fail('app/src/main/assets/asset-manifest.json is missing.');
  }
  const manifestData = JSON.parse(fs.readFileSync(assetManifestPath, 'utf8'));
  if (!Array.isArray(manifestData.files) || manifestData.files.length < 3) {
    fail('app/src/main/assets/asset-manifest.json has fewer than 3 packaged entries.');
  }
  for (const entry of manifestData.files) {
    const filePath = path.join(ANDROID_ASSETS_DIR, entry.path);
    if (!fs.existsSync(filePath)) {
      fail(`asset-manifest.json entry missing on disk: ${entry.path}`);
    }
    const actualHash = sha256File(filePath);
    if (actualHash !== entry.sha256) {
      fail(`SHA-256 mismatch for packaged asset ${entry.path}`);
    }
  }

  // Verify AndroidManifest.xml permissions
  if (!fs.existsSync(MANIFEST_PATH)) {
    fail('app/src/main/AndroidManifest.xml not found.');
  }
  const manifestXml = fs.readFileSync(MANIFEST_PATH, 'utf8');
  for (const perm of REQUIRED_MANIFEST_PERMISSIONS) {
    if (!manifestXml.includes(perm)) {
      fail(`AndroidManifest.xml is missing required permission: ${perm}`);
    }
  }

  // Verify Kotlin sources & Android resources
  for (const ktFile of REQUIRED_KOTLIN_SOURCES) {
    verifyKotlinSyntax(ktFile);
  }
  for (const resFile of REQUIRED_ANDROID_RESOURCES) {
    if (!fs.existsSync(path.join(ROOT, resFile))) {
      fail(`Missing required Android resource: ${resFile}`);
    }
  }

  // Ensure zero direct generativelanguage.googleapis.com calls exist in web src/
  const srcFiles = walkFiles(path.join(ROOT, 'src'));
  for (const f of srcFiles) {
    if (!/\.(ts|tsx|js|jsx)$/.test(f.rel)) continue;
    const text = fs.readFileSync(f.full, 'utf8');
    if (text.includes('generativelanguage.googleapis.com')) {
      fail(`Forbidden direct Gemini endpoint found in browser source src/${f.rel}`);
    }
  }

  console.log(
    `[verify-release-build] PASS: ${manifestData.files.length} packaged web assets (${jsFiles.length} JS, ${cssFiles.length} CSS, ${checkedRefs} HTML refs), ${REQUIRED_MANIFEST_PERMISSIONS.length} permissions, ${REQUIRED_KOTLIN_SOURCES.length} Kotlin modules, and ${REQUIRED_ANDROID_RESOURCES.length} Android resources verified.`
  );
}

const args = new Set(process.argv.slice(2));
if (args.has('--sync')) {
  syncDistToAndroidAssets();
}
verifyPackagedAssetsAndSources();
