import { describe, it, expect } from 'vitest';
import { buildRestoreScript, buildSetProxyScript, type WindowsProxySnapshot } from '../src/main/windows/systemProxy';

const EXPECTED_REG_LINE = "$p = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'";

function snapshot(partial: Partial<WindowsProxySnapshot> = {}): WindowsProxySnapshot {
  return {
    proxyEnable: 1,
    proxyServer: '127.0.0.1:10809',
    proxyOverride: '<local>',
    autoConfigUrl: null,
    capturedAt: '2026-01-01T00:00:00Z',
    ...partial,
  };
}

describe('buildRestoreScript', () => {
  it('uses an uncorrupted HKCU registry path with backslashes', () => {
    const script = buildRestoreScript(snapshot());
    expect(script).toContain(EXPECTED_REG_LINE);
    expect(script).not.toContain('HKCU:SoftwareMicrosoft');
  });

  it('restores every captured field', () => {
    const script = buildRestoreScript(snapshot({ autoConfigUrl: 'http://127.0.0.1:1081/pac.js' }));
    expect(script).toContain('Set-ItemProperty -Path $p -Name ProxyEnable -Value 1 -Type DWord');
    expect(script).toContain("Set-ItemProperty -Path $p -Name ProxyServer -Value '127.0.0.1:10809' -Type String");
    expect(script).toContain("Set-ItemProperty -Path $p -Name ProxyOverride -Value '<local>' -Type String");
    expect(script).toContain("Set-ItemProperty -Path $p -Name AutoConfigURL -Value 'http://127.0.0.1:1081/pac.js' -Type String");
  });

  it('removes values that were absent in the snapshot', () => {
    const script = buildRestoreScript(
      snapshot({ proxyEnable: 0, proxyServer: null, proxyOverride: null, autoConfigUrl: null }),
    );
    expect(script).toContain('Remove-ItemProperty -Path $p -Name ProxyServer');
    expect(script).toContain('Remove-ItemProperty -Path $p -Name ProxyOverride');
    expect(script).toContain('Remove-ItemProperty -Path $p -Name AutoConfigURL');
    expect(script).toContain('-Value 0 -Type DWord');
  });

  it('escapes embedded single quotes', () => {
    const script = buildRestoreScript(
      snapshot({ proxyServer: "proxy'with quote", proxyOverride: "it's local", autoConfigUrl: "http://a'b" }),
    );
    expect(script).toContain("'proxy''with quote'");
    expect(script).toContain("'it''s local'");
    expect(script).toContain("'http://a''b'");
  });

  it('leaves ProxyOverride untouched for legacy snapshots that predate the field', () => {
    const legacy = snapshot();
    delete (legacy as Partial<WindowsProxySnapshot>).proxyOverride;
    const script = buildRestoreScript(legacy);
    expect(script).not.toContain('ProxyOverride');
    // The other fields are still restored.
    expect(script).toContain('ProxyServer');
    expect(script).toContain('AutoConfigURL');
  });
});

describe('buildSetProxyScript', () => {
  it('uses an uncorrupted HKCU registry path with backslashes', () => {
    const script = buildSetProxyScript(10809, '<local>');
    expect(script).toContain(EXPECTED_REG_LINE);
    expect(script).not.toContain('HKCU:SoftwareMicrosoft');
  });

  it('writes the user bypass list into ProxyOverride', () => {
    const script = buildSetProxyScript(10809, '<local>;*.example.net');
    expect(script).toContain("Set-ItemProperty -Path $p -Name ProxyServer -Value '127.0.0.1:10809' -Type String");
    expect(script).toContain("Set-ItemProperty -Path $p -Name ProxyOverride -Value '<local>;*.example.net' -Type String");
    expect(script).toContain('ProxyEnable -Value 1');
  });

  it('escapes quotes and drops an empty bypass instead of writing one', () => {
    expect(buildSetProxyScript(10809, "a'b")).toContain("'a''b'");
    const empty = buildSetProxyScript(10809, '   ');
    expect(empty).toContain('Remove-ItemProperty -Path $p -Name ProxyOverride');
  });
});
