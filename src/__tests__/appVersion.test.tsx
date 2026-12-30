import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  APP_DISPLAY_NAME,
  APP_VERSION_CODE,
  APP_VERSION_LABEL,
  APP_VERSION_NAME,
} from '../lib/appVersion';

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');

describe('Mandatory App Version Visibility & Build Parity', () => {
  it('matches package.json, android/app/build.gradle.kts, scripts/verify-apk.sh, and aboutTeam.ts 1:1', () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(PROJECT_ROOT, 'package.json'), 'utf8'),
    ) as { version: string };
    const gradle = fs.readFileSync(
      path.join(PROJECT_ROOT, 'android', 'app', 'build.gradle.kts'),
      'utf8',
    );
    const verifySh = fs.readFileSync(
      path.join(PROJECT_ROOT, 'scripts', 'verify-apk.sh'),
      'utf8',
    );
    const aboutTeam = fs.readFileSync(
      path.join(PROJECT_ROOT, 'src', 'data', 'aboutTeam.ts'),
      'utf8',
    );

    const gradleVersionName = gradle.match(/versionName\s*=\s*"([^"]+)"/)?.[1];
    const gradleVersionCode = Number(gradle.match(/versionCode\s*=\s*(\d+)/)?.[1]);
    const verifyVersionName = verifySh.match(/EXPECTED_VERSION_NAME="\$\{EXPECTED_VERSION_NAME:-([^}]+)\}"/)?.[1];
    const verifyVersionCode = Number(
      verifySh.match(/EXPECTED_VERSION_CODE="\$\{EXPECTED_VERSION_CODE:-(\d+)\}"/)?.[1],
    );

    expect(APP_DISPLAY_NAME).toBe('Code & Cafe');
    expect(APP_VERSION_NAME).toBe(pkg.version);
    expect(APP_VERSION_NAME).toBe(gradleVersionName);
    expect(APP_VERSION_CODE).toBe(gradleVersionCode);
    expect(APP_VERSION_NAME).toBe(verifyVersionName);
    expect(APP_VERSION_CODE).toBe(verifyVersionCode);
    expect(APP_VERSION_LABEL).toBe(`v${APP_VERSION_NAME} (build ${APP_VERSION_CODE})`);
    expect(aboutTeam).toContain(`v${APP_VERSION_NAME}`);
  });

  it('wires visible app version rows into ProfileScreen (guest & signed-in) and all 3 locales', () => {
    const profileSrc = fs.readFileSync(
      path.join(PROJECT_ROOT, 'src', 'screens', 'auth', 'ProfileScreen.tsx'),
      'utf8',
    );
    const labelMatches = profileSrc.match(/APP_VERSION_LABEL/g) ?? [];
    const titleMatches = profileSrc.match(/t\('pages\.profile\.appVersion'\)/g) ?? [];
    expect(labelMatches.length).toBeGreaterThanOrEqual(3); // 1 import + 2 rendered rows (guest & signed-in)
    expect(titleMatches.length).toBeGreaterThanOrEqual(2);

    for (const lang of ['vi', 'en', 'ja']) {
      const locale = JSON.parse(
        fs.readFileSync(path.join(PROJECT_ROOT, 'src', 'locales', `${lang}.json`), 'utf8'),
      ) as { pages?: { profile?: { appVersion?: string } } };
      expect(locale.pages?.profile?.appVersion?.trim().length).toBeGreaterThan(0);
    }
  });
});
