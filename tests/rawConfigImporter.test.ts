import { describe, it, expect } from 'vitest';
import { ProxyLinkParser } from '@shared/proxyLinkParser';
import { extractLinksFromRawConfig } from '@shared/rawConfigImporter';

describe('rawConfigImporter', () => {
  it('extracts Xray JSON outbounds (VLESS Reality, VMess WS, WireGuard)', () => {
    const xrayJson = JSON.stringify({
      remarks: 'Xray-JSON',
      outbounds: [
        {
          tag: 'de-vless',
          protocol: 'vless',
          settings: {
            vnext: [
              {
                address: 'de.example.net',
                port: 443,
                users: [{ id: '11111111-1111-4111-8111-111111111111', encryption: 'none', flow: 'xtls-rprx-vision' }],
              },
            ],
          },
          streamSettings: {
            network: 'tcp',
            security: 'reality',
            realitySettings: {
              serverName: 'dl.google.com',
              fingerprint: 'chrome',
              publicKey: 'pbkTestKey',
              shortId: 'aa11',
            },
          },
        },
        {
          tag: 'nl-vmess',
          protocol: 'vmess',
          settings: {
            vnext: [{ address: 'nl.example.net', port: 443, users: [{ id: '22222222-2222-4222-8222-222222222222', alterId: 0 }] }],
          },
          streamSettings: {
            network: 'ws',
            wsSettings: { path: '/ws', host: 'cdn.example.net' },
            security: 'tls',
            tlsSettings: { serverName: 'cdn.example.net' },
          },
        },
        {
          tag: 'wg-node',
          protocol: 'wireguard',
          settings: {
            secretKey: 'priv+key=',
            address: ['10.0.0.2/32'],
            peers: [{ publicKey: 'pub+key=', endpoint: '198.51.100.1:51820' }],
          },
        },
        { tag: 'direct', protocol: 'freedom', settings: {} },
      ],
    });

    const links = extractLinksFromRawConfig(xrayJson, 'xray.json');
    expect(links).toHaveLength(3);
    const parsed = links.map((l) => ProxyLinkParser.parse(l));
    expect(parsed.map((p) => p?.protocol)).toEqual(['VLESS', 'VMESS', 'WIREGUARD']);
    expect(parsed[0]?.publicKey).toBe('pbkTestKey');
    expect(parsed[2]?.credential).toBe('priv+key=');
  });

  it('extracts sing-box JSON outbounds (TUIC, Hysteria2, VLESS)', () => {
    const sbJson = JSON.stringify({
      outbounds: [
        {
          type: 'tuic',
          tag: 'FI-TUIC',
          server: 'fi.example.net',
          server_port: 443,
          uuid: '11111111-1111-4111-8111-111111111111',
          password: 'tuic-pw',
          congestion_control: 'bbr',
          udp_relay_mode: 'native',
          tls: { enabled: true, server_name: 'fi.example.net', alpn: ['h3'], insecure: true },
        },
        {
          type: 'hysteria2',
          tag: 'US-HY2',
          server: 'us.example.net',
          server_port: 8443,
          password: 'hy2pw',
          obfs: { type: 'salamander', password: 'obfspw' },
          tls: { enabled: true, server_name: 'us.example.net' },
        },
        { type: 'direct', tag: 'direct' },
      ],
    });

    const links = extractLinksFromRawConfig(sbJson);
    expect(links).toHaveLength(2);
    const parsed = links.map((l) => ProxyLinkParser.parse(l));
    expect(parsed[0]?.protocol).toBe('TUIC');
    expect(parsed[0]?.tuicPassword).toBe('tuic-pw');
    expect(parsed[0]?.unsupportedReason).toBeNull();
    expect(parsed[1]?.protocol).toBe('HYSTERIA2');
    expect(parsed[1]?.obfsPassword).toBe('obfspw');
  });

  it('extracts Clash / Mihomo YAML proxies in both flow and block syntax', () => {
    const clashYaml = `
port: 7890
proxies:
  - { name: "SS-Flow", type: ss, server: 1.2.3.4, port: 8388, cipher: aes-256-gcm, password: "secret" }
  - name: "DE-Reality"
    type: vless
    server: de.example.net
    port: 443
    uuid: 11111111-1111-4111-8111-111111111111
    network: tcp
    tls: true
    flow: xtls-rprx-vision
    servername: dl.google.com
    client-fingerprint: chrome
    reality-opts:
      public-key: pbkFromYaml
      short-id: a1b2
  - name: "SE-TUIC"
    type: tuic
    server: se.example.net
    port: 443
    uuid: 33333333-3333-4333-8333-333333333333
    password: pw
    alpn:
      - h3
`;

    const links = extractLinksFromRawConfig(clashYaml, 'clash.yaml');
    expect(links).toHaveLength(3);
    const parsed = links.map((l) => ProxyLinkParser.parse(l));
    expect(parsed.map((p) => p?.protocol)).toEqual(['SHADOWSOCKS', 'VLESS', 'TUIC']);
    expect(parsed[1]?.publicKey).toBe('pbkFromYaml');
    expect(parsed[1]?.shortId).toBe('a1b2');
    expect(parsed[2]?.alpn).toBe('h3');
  });
});
