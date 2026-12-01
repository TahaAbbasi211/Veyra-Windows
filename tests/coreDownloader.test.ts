import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  WINTUN_0_14_1_AMD64_SHA256,
  assertSha256,
  extractExpectedSha256,
  sha256Buffer,
} from '../src/main/core/coreDownloader';

describe('coreDownloader checksum verification', () => {
  it('extracts SHA-256 from GitHub asset digest and .dgst text', () => {
    const sampleHex = 'A'.repeat(64);
    expect(extractExpectedSha256({ digest: `sha256:${sampleHex}` })).toBe('a'.repeat(64));
    expect(extractExpectedSha256({ digest: 'sha256:' + '0123456789abcdef'.repeat(4) })).toBe(
      '0123456789abcdef'.repeat(4),
    );

    const dgst = [
      'MD5=00000000000000000000000000000000',
      `SHA2-256=${'F'.repeat(64)}`,
      'SHA1=1111111111111111111111111111111111111111',
    ].join('\n');
    expect(extractExpectedSha256({}, dgst)).toBe('f'.repeat(64));
    expect(extractExpectedSha256({ digest: null }, null)).toBeNull();
    expect(extractExpectedSha256({ digest: 'sha512:abc' }, 'no hash here')).toBeNull();
  });

  it('validates matching buffers and throws clear errors on mismatch', () => {
    const buf = Buffer.from('veyra-test-payload');
    const hash = crypto.createHash('sha256').update(buf).digest('hex');
    expect(sha256Buffer(buf)).toBe(hash);
    expect(() => assertSha256(buf, hash.toUpperCase(), 'Xray-windows-64.zip')).not.toThrow();
    expect(() => assertSha256(buf, '0'.repeat(64), 'Xray-windows-64.zip')).toThrow(
      /Xray-windows-64\.zip/,
    );
  });

  it('matches bundled resources/bin/wintun.dll against pinned Wintun 0.14.1 SHA-256 when present', () => {
    const wintunPath = path.resolve(__dirname, '../resources/bin/wintun.dll');
    if (!fs.existsSync(wintunPath)) return;
    const data = fs.readFileSync(wintunPath);
    expect(() => assertSha256(data, WINTUN_0_14_1_AMD64_SHA256, 'wintun.dll')).not.toThrow();
  });
});
