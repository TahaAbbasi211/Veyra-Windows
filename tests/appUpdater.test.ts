import { describe, it, expect } from 'vitest';
import {
  compareSemver,
  parseSha256Sums,
  selectUpdateFromReleases,
} from '../src/main/core/appUpdater';

describe('appUpdater', () => {
  it('compares semver versions accurately including v-prefix and pre-releases', () => {
    expect(compareSemver('v0.2.0', '0.1.4')).toBe(1);
    expect(compareSemver('0.1.4', 'v0.2.0')).toBe(-1);
    expect(compareSemver('0.2.0', 'v0.2.0')).toBe(0);
    expect(compareSemver('0.2.0', '0.2.0-beta.1')).toBe(1);
  });

  it('parses SHA256SUMS.txt manifests cleanly', () => {
    const hashA = 'a'.repeat(64);
    const hashB = 'b'.repeat(64);
    const map = parseSha256Sums(
      `${hashA}  Veyra-0.2.0-win-x64-portable.exe\n${hashB} *Veyra-0.2.0-win-x64-setup.exe\n`,
    );
    expect(map.get('Veyra-0.2.0-win-x64-portable.exe')).toBe(hashA);
    expect(map.get('Veyra-0.2.0-win-x64-setup.exe')).toBe(hashB);
  });

  it('selects matching portable/setup installer from newest non-draft release', () => {
    const releases = [
      {
        tag_name: 'v0.3.0-draft',
        draft: true,
        prerelease: true,
        html_url: 'https://github.com/TahaAbbasi211/Veyra-Windows/releases/tag/v0.3.0-draft',
        assets: [],
      },
      {
        tag_name: 'v0.2.0',
        draft: false,
        prerelease: true,
        html_url: 'https://github.com/TahaAbbasi211/Veyra-Windows/releases/tag/v0.2.0',
        body: 'Release notes',
        assets: [
          { name: 'Veyra-0.2.0-win-x64-portable.exe', browser_download_url: 'https://example.invalid/portable.exe' },
          { name: 'Veyra-0.2.0-win-x64-setup.exe', browser_download_url: 'https://example.invalid/setup.exe' },
          { name: 'SHA256SUMS.txt', browser_download_url: 'https://example.invalid/SHA256SUMS.txt' },
        ],
      },
    ];

    const portableUpd = selectUpdateFromReleases(releases, '0.1.4', true);
    expect(portableUpd.hasUpdate).toBe(true);
    expect(portableUpd.latestVersion).toBe('0.2.0');
    expect(portableUpd.assetName).toBe('Veyra-0.2.0-win-x64-portable.exe');
    expect(portableUpd.sumsUrl).toBe('https://example.invalid/SHA256SUMS.txt');

    const setupCurrent = selectUpdateFromReleases(releases, '0.2.0', false);
    expect(setupCurrent.hasUpdate).toBe(false);
    expect(setupCurrent.assetName).toBe('Veyra-0.2.0-win-x64-setup.exe');
  });
});
