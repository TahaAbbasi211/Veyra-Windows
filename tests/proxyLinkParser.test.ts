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

  it('preserves literal + in Base64 WireGuard keys, SS-2022 passwords, and Reality pbk', () => {
    const wgConf = `
[Interface]
PrivateKey = cGFzc3dvcmQrMTIzNDU2Nzg5MDEyMzQ1Njc4OTAxMjM=
Address = 10.0.0.2/32

[Peer]
PublicKey = dGVzdFB1YmxpY0tleSs5ODc2NTQzMjEwOTg3NjU0MzI=
PresharedKey = cHNrK3dpdGgrcGx1cythbmQvc2xhc2grPT0=
Endpoint = 203.0.113.10:51820
`;
    const wg = ProxyLinkParser.parseWireguardConf(wgConf, 'WG+Key');
    expect(wg?.credential).toBe('cGFzc3dvcmQrMTIzNDU2Nzg5MDEyMzQ1Njc4OTAxMjM=');
    expect(wg?.publicKey).toBe('dGVzdFB1YmxpY0tleSs5ODc2NTQzMjEwOTg3NjU0MzI=');
    expect(wg?.obfs).toBe('cHNrK3dpdGgrcGx1cythbmQvc2xhc2grPT0=');

    const wgUnencoded = ProxyLinkParser.parse(
      'wireguard://203.0.113.10:51820?privateKey=abc+def=&publicKey=ghi+jkl=&preSharedKey=mno+pqr=#WG+Direct',
    );
    expect(wgUnencoded?.credential).toBe('abc+def=');
    expect(wgUnencoded?.publicKey).toBe('ghi+jkl=');
    expect(wgUnencoded?.obfs).toBe('mno+pqr=');

    const ss2022 = ProxyLinkParser.parse(
      'ss://' +
        ProxyLinkParser.encodeBase64('2022-blake3-aes-128-gcm:c2VjcmV0K2tleSsxMjM0NQ==') +
        '@198.51.100.2:8388/#SS2022+Slash',
    );
    expect(ss2022?.protocol).toBe('SHADOWSOCKS');
    expect(ss2022?.method).toBe('2022-blake3-aes-128-gcm');
    expect(ss2022?.credential).toBe('c2VjcmV0K2tleSsxMjM0NQ==');

    const vlessPlus = ProxyLinkParser.parse(
      'vless://11111111-1111-4111-8111-111111111111@de.example.net:443?security=reality&pbk=abc+def-ghi_&pqv=pqv+key==&pcs=aaaa&vcn=cert.example.net#DE',
    );
    expect(vlessPlus?.publicKey).toBe('abc+def-ghi_');
    expect(vlessPlus?.pqv).toBe('pqv+key==');
    expect(vlessPlus?.pcs).toBe('aaaa');
    expect(vlessPlus?.vcn).toBe('cert.example.net');
  });

  it('supports allowInsecure=true, insecure=true, URI-style VMess, Trojan Reality, and obfs_password', () => {
    const vlessTrue = ProxyLinkParser.parse(
      'vless://11111111-1111-4111-8111-111111111111@v.example.net:443?security=tls&allowInsecure=true#V-True',
    );
    expect(vlessTrue?.allowInsecure).toBe(true);

    const trojanReality = ProxyLinkParser.parse(
      'trojan://pw+123@tr.example.net:443?type=xhttp&mode=stream-one&security=reality&pbk=pubKey123&sid=01ab&spx=/x&pqv=mlDsaKey&pcs=bbbb&vcn=tr-cert.example.net&authority=auth.example.net&insecure=TRUE#TR-Reality',
    );
    expect(trojanReality?.credential).toBe('pw+123');
    expect(trojanReality?.transport).toBe('xhttp');
    expect(trojanReality?.security).toBe('reality');
    expect(trojanReality?.publicKey).toBe('pubKey123');
    expect(trojanReality?.shortId).toBe('01ab');
    expect(trojanReality?.spiderX).toBe('/x');
    expect(trojanReality?.pqv).toBe('mlDsaKey');
    expect(trojanReality?.pcs).toBe('bbbb');
    expect(trojanReality?.vcn).toBe('tr-cert.example.net');
    expect(trojanReality?.authority).toBe('auth.example.net');
    expect(trojanReality?.allowInsecure).toBe(true);

    const hy2Underscore = ProxyLinkParser.parse(
      'hy2://pw@hy.example.net:443?obfs=salamander&obfs_password=secret+obfs&insecure=true#HY2',
    );
    expect(hy2Underscore?.obfsPassword).toBe('secret+obfs');
    expect(hy2Underscore?.allowInsecure).toBe(true);

    const vmessUri = ProxyLinkParser.parse(
      'vmess://22222222-2222-4222-8222-222222222222@vm.example.net:443?type=ws&security=tls&sni=cdn.example.net&path=/ws&allowInsecure=true#VM-URI',
    );
    expect(vmessUri?.protocol).toBe('VMESS');
    expect(vmessUri?.transport).toBe('ws');
    expect(vmessUri?.security).toBe('tls');
    expect(vmessUri?.sni).toBe('cdn.example.net');
    expect(vmessUri?.allowInsecure).toBe(true);
  });

  it('includes wireguard, socks5, socks, and tuic in SubscriptionDecoder and parses TUIC natively', () => {
    const raw = [
      'wireguard://198.51.100.1:51820?privateKey=a=&publicKey=b=#WG',
      'socks5://user:pass@127.0.0.1:1080#S5',
      'socks://127.0.0.1:1081#S4',
      'tuic://uuid:pass@t.example.net:443#TUIC',
    ].join('\n');
    const links = SubscriptionDecoder.links(ProxyLinkParser.encodeBase64(raw));
    expect(links).toHaveLength(4);

    const parsed = ProxyLinkParser.parse(
      'tuic://11111111-1111-4111-8111-111111111111:pw+123@tuic.example.net:443?congestion_control=cubic&udp_relay_mode=quic&sni=sni.example.net&alpn=h3&allow_insecure=1&zero_rtt_handshake=1#TUIC-Node',
    );
    expect(parsed).not.toBeNull();
    expect(parsed?.protocol).toBe('TUIC');
    expect(parsed?.credential).toBe('11111111-1111-4111-8111-111111111111');
    expect(parsed?.tuicPassword).toBe('pw+123');
    expect(parsed?.congestionControl).toBe('cubic');
    expect(parsed?.udpRelayMode).toBe('quic');
    expect(parsed?.sni).toBe('sni.example.net');
    expect(parsed?.alpn).toBe('h3');
    expect(parsed?.allowInsecure).toBe(true);
    expect(parsed?.zeroRtt).toBe(true);
    expect(parsed?.unsupportedReason).toBeNull();
    const srv = ProxyLinkParser.toServer(parsed!);
    expect(srv.unsupportedReason).toBeNull();
    expect(srv.isHealthy).toBe(true);
  });
});
