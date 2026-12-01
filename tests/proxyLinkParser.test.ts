import { describe, it, expect } from 'vitest';
import { ProxyLinkParser, SubscriptionDecoder } from '@shared/proxyLinkParser';

describe('ProxyLinkParser', () => {
  it('parses VLESS Reality + Vision link', () => {
    const link =
      'vless://11111111-1111-4111-8111-111111111111@de.example.net:443?type=tcp&security=reality&pbk=testPublicKey123&sid=a1b2&sni=dl.google.com&fp=chrome&flow=xtls-rprx-vision#Germany-Frankfurt';
    const p = ProxyLinkParser.parse(link);
    expect(p).not.toBeNull();
    expect(p?.protocol).toBe('VLESS');
    expect(p?.host).toBe('de.example.net');
    expect(p?.port).toBe(443);
    expect(p?.security).toBe('reality');
    expect(p?.publicKey).toBe('testPublicKey123');
    expect(p?.flow).toBe('xtls-rprx-vision');
    const srv = ProxyLinkParser.toServer(p!);
    expect(srv.countryCode).toBe('DE');
    expect(srv.id).toHaveLength(24);
  });

  it('parses VMess base64 JSON link', () => {
    const json = JSON.stringify({
      v: '2',
      ps: 'Sweden-Node',
      add: 'se.example.net',
      port: '443',
      id: '22222222-2222-4222-8222-222222222222',
      aid: '0',
      net: 'ws',
      path: '/ws',
      host: 'cdn.example.net',
      tls: 'tls',
    });
    const link = 'vmess://' + ProxyLinkParser.encodeBase64(json);
    const p = ProxyLinkParser.parse(link);
    expect(p?.protocol).toBe('VMESS');
    expect(p?.transport).toBe('ws');
    expect(p?.security).toBe('tls');
    expect(ProxyLinkParser.toServer(p!).countryCode).toBe('SE');
  });

  it('parses Shadowsocks SIP002 and flags unsupported plugins', () => {
    const userInfo = ProxyLinkParser.encodeBase64('aes-256-gcm:secretpass');
    const clean = ProxyLinkParser.parse(`ss://${userInfo}@1.2.3.4:8388#Netherlands`);
    expect(clean?.protocol).toBe('SHADOWSOCKS');
    expect(clean?.unsupportedReason).toBeNull();

    const withPlugin = ProxyLinkParser.parse(
      `ss://${userInfo}@1.2.3.4:8388?plugin=v2ray-plugin#NL-Plugin`,
    );
    expect(withPlugin?.unsupportedReason).toContain('v2ray-plugin');
  });

  it('parses Hysteria2 with Salamander obfs and rejects pinSHA256', () => {
    const ok = ProxyLinkParser.parse(
      'hy2://mypw@fi.example.net:443?obfs=salamander&obfs-password=obfspw&sni=fi.example.net#Finland',
    );
    expect(ok?.protocol).toBe('HYSTERIA2');
    expect(ok?.obfs).toBe('salamander');
    expect(ProxyLinkParser.toServer(ok!).unsupportedReason).toBeNull();

    const pinned = ProxyLinkParser.parse('hy2://mypw@fi.example.net:443?pinSHA256=abc123#Pinned');
    expect(ProxyLinkParser.toServer(pinned!).unsupportedReason).toContain('pinSHA256');
  });

  it('parses WireGuard .conf into wireguard:// link', () => {
    const conf = `
[Interface]
PrivateKey = AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=
Address = 10.0.0.2/32
DNS = 1.1.1.1

[Peer]
PublicKey = BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=
Endpoint = 203.0.113.10:51820
`;
    const p = ProxyLinkParser.parseWireguardConf(conf, 'WG-Home');
    expect(p?.protocol).toBe('WIREGUARD');
    expect(p?.host).toBe('203.0.113.10');
    expect(p?.port).toBe(51820);
  });

  it('decodes base64 subscription bodies', () => {
    const raw =
      'vless://11111111-1111-4111-8111-111111111111@a.com:443#A\ntrojan://pw@b.com:443#B';
    const b64 = ProxyLinkParser.encodeBase64(raw);
    const links = SubscriptionDecoder.links(b64);
    expect(links).toHaveLength(2);
  });
});
