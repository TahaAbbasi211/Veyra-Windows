import { ProxyLinkParser } from './proxyLinkParser';
import type { ProxyProtocol } from './types';

export type ManualField =
  | 'ADDRESS'
  | 'PORT'
  | 'UUID'
  | 'PASSWORD'
  | 'REALITY_PUBLIC_KEY'
  | 'WG_PRIVATE_KEY'
  | 'WG_PEER_PUBLIC_KEY'
  | 'WG_LOCAL_ADDRESS';

export interface ManualFormState {
  protocol: ProxyProtocol;
  name: string;
  address: string;
  port: string;
  uuid: string;
  password: string;
  flow: string;
  alterId: string;
  vmessSecurity: string;
  network: string;
  path: string;
  hostHeader: string;
  serviceName: string;
  security: string;
  sni: string;
  alpn: string;
  fingerprint: string;
  publicKey: string;
  shortId: string;
  spiderX: string;
  ssMethod: string;
  username: string;
  userPassword: string;
  tls: boolean;
  insecure: boolean;
  obfs: string;
  obfsPassword: string;
  privateKey: string;
  peerPublicKey: string;
  presharedKey: string;
  localAddress: string;
  mtu: string;
  reserved: string;
}

export const UUID_REGEX = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export function defaultManualFormState(protocol: ProxyProtocol = 'VLESS'): ManualFormState {
  return {
    protocol,
    name: '',
    address: '',
    port: protocol === 'SOCKS' ? '1080' : protocol === 'HTTP' ? '8080' : protocol === 'WIREGUARD' ? '51820' : '443',
    uuid: '',
    password: '',
    flow: '',
    alterId: '0',
    vmessSecurity: 'auto',
    network: 'tcp',
    path: '',
    hostHeader: '',
    serviceName: '',
    security: protocol === 'TROJAN' ? 'tls' : 'none',
    sni: '',
    alpn: '',
    fingerprint: '',
    publicKey: '',
    shortId: '',
    spiderX: '',
    ssMethod: 'aes-256-gcm',
    username: '',
    userPassword: '',
    tls: false,
    insecure: false,
    obfs: '',
    obfsPassword: '',
    privateKey: '',
    peerPublicKey: '',
    presharedKey: '',
    localAddress: '',
    mtu: '1420',
    reserved: '',
  };
}

export function getPortNumber(state: ManualFormState): number | null {
  const n = Number(state.port.trim());
  return Number.isInteger(n) && n >= 1 && n <= 65535 ? n : null;
}

function wgKeyOk(value: string): boolean {
  const decoded = ProxyLinkParser.decodeBase64ToBytes(value.trim());
  return decoded !== null && decoded.length === 32;
}

export function validateManualForm(state: ManualFormState): Set<ManualField> {
  const errors = new Set<ManualField>();
  if (!state.address.trim()) errors.add('ADDRESS');
  if (getPortNumber(state) === null) errors.add('PORT');

  switch (state.protocol) {
    case 'VLESS':
      if (!UUID_REGEX.test(state.uuid.trim())) errors.add('UUID');
      if (state.security.toLowerCase() === 'reality' && !state.publicKey.trim()) {
        errors.add('REALITY_PUBLIC_KEY');
      }
      break;
    case 'VMESS':
      if (!UUID_REGEX.test(state.uuid.trim())) errors.add('UUID');
      break;
    case 'TROJAN':
    case 'HYSTERIA2':
    case 'SHADOWSOCKS':
      if (!state.password.trim()) errors.add('PASSWORD');
      break;
    case 'WIREGUARD':
      if (!wgKeyOk(state.privateKey)) errors.add('WG_PRIVATE_KEY');
      if (!wgKeyOk(state.peerPublicKey)) errors.add('WG_PEER_PUBLIC_KEY');
      if (!state.localAddress.trim()) errors.add('WG_LOCAL_ADDRESS');
      break;
    default:
      break;
  }
  return errors;
}

export function manualFormToLink(state: ManualFormState): string | null {
  if (validateManualForm(state).size > 0) return null;
  const host = state.address.trim();
  const p = getPortNumber(state);
  if (p === null) return null;
  const enc = (v: string) => encodeURIComponent(v.trim());
  const label = enc(state.name.trim() || `${host}:${p}`);

  switch (state.protocol) {
    case 'VLESS': {
      const q: string[] = [`type=${enc(state.network)}`];
      if (state.network.toLowerCase() === 'ws' && state.path.trim()) q.push(`path=${enc(state.path)}`);
      if (state.network.toLowerCase() === 'ws' && state.hostHeader.trim()) q.push(`host=${enc(state.hostHeader)}`);
      if (state.network.toLowerCase() === 'grpc' && state.serviceName.trim()) {
        q.push(`serviceName=${enc(state.serviceName)}`);
      }
      if (state.flow.trim()) q.push(`flow=${enc(state.flow)}`);
      const sec = state.security.toLowerCase();
      if (sec === 'tls') {
        q.push('security=tls');
        if (state.sni.trim()) q.push(`sni=${enc(state.sni)}`);
        if (state.alpn.trim()) q.push(`alpn=${enc(state.alpn)}`);
        if (state.fingerprint.trim()) q.push(`fp=${enc(state.fingerprint)}`);
      } else if (sec === 'reality') {
        q.push('security=reality');
        if (state.sni.trim()) q.push(`sni=${enc(state.sni)}`);
        q.push(`pbk=${enc(state.publicKey)}`);
        q.push(`sid=${enc(state.shortId)}`);
        if (state.spiderX.trim()) q.push(`spx=${enc(state.spiderX)}`);
        if (state.fingerprint.trim()) q.push(`fp=${enc(state.fingerprint)}`);
      } else {
        q.push('security=none');
      }
      return `vless://${state.uuid.trim()}@${host}:${p}?${q.join('&')}#${label}`;
    }
    case 'VMESS': {
      const payload: Record<string, string> = {
        v: '2',
        ps: state.name.trim() || `${host}:${p}`,
        add: host,
        port: String(p),
        id: state.uuid.trim(),
        aid: String(parseInt(state.alterId.trim(), 10) || 0),
        scy: state.vmessSecurity || 'auto',
        net: state.network || 'tcp',
        type: 'none',
        tls: state.security.toLowerCase() === 'tls' ? 'tls' : '',
      };
      if (state.hostHeader.trim()) payload.host = state.hostHeader.trim();
      if (state.path.trim()) payload.path = state.path.trim();
      if (state.sni.trim()) payload.sni = state.sni.trim();
      if (state.alpn.trim()) payload.alpn = state.alpn.trim();
      if (state.fingerprint.trim()) payload.fp = state.fingerprint.trim();
      return 'vmess://' + ProxyLinkParser.encodeBase64(JSON.stringify(payload));
    }
    case 'TROJAN': {
      const q: string[] = [`type=${enc(state.network)}`];
      if (state.security.toLowerCase() === 'none') {
        q.push('security=none');
      } else {
        q.push('security=tls');
        if (state.sni.trim()) q.push(`sni=${enc(state.sni)}`);
        if (state.alpn.trim()) q.push(`alpn=${enc(state.alpn)}`);
        if (state.fingerprint.trim()) q.push(`fp=${enc(state.fingerprint)}`);
      }
      if (state.network.toLowerCase() === 'ws' && state.path.trim()) q.push(`path=${enc(state.path)}`);
      if (state.network.toLowerCase() === 'grpc' && state.serviceName.trim()) {
        q.push(`serviceName=${enc(state.serviceName)}`);
      }
      return `trojan://${encodeURIComponent(state.password)}@${host}:${p}?${q.join('&')}#${label}`;
    }
    case 'SHADOWSOCKS': {
      const userInfo = ProxyLinkParser.encodeBase64(`${state.ssMethod}:${state.password}`);
      return `ss://${userInfo}@${host}:${p}#${label}`;
    }
    case 'SOCKS': {
      const auth = state.username.trim() ? `${enc(state.username)}:${enc(state.userPassword)}@` : '';
      return `socks://${auth}${host}:${p}#${label}`;
    }
    case 'HTTP': {
      const auth = state.username.trim() ? `${enc(state.username)}:${enc(state.userPassword)}@` : '';
      const q = state.tls ? '?tls=1' : '';
      return `http://${auth}${host}:${p}${q}#${label}`;
    }
    case 'HYSTERIA2': {
      const q: string[] = [];
      if (state.sni.trim()) q.push(`sni=${enc(state.sni)}`);
      if (state.insecure) q.push('insecure=1');
      if (state.obfs.trim()) {
        q.push(`obfs=${enc(state.obfs)}`);
        q.push(`obfs-password=${enc(state.obfsPassword)}`);
      }
      const qs = q.length > 0 ? `?${q.join('&')}` : '';
      return `hysteria2://${encodeURIComponent(state.password)}@${host}:${p}${qs}#${label}`;
    }
    case 'WIREGUARD': {
      const q: string[] = [
        `privateKey=${enc(state.privateKey)}`,
        `publicKey=${enc(state.peerPublicKey)}`,
        `address=${enc(state.localAddress)}`,
      ];
      if (state.presharedKey.trim()) q.push(`preSharedKey=${enc(state.presharedKey)}`);
      if (state.reserved.trim()) q.push(`reserved=${enc(state.reserved)}`);
      return `wireguard://${host}:${p}?${q.join('&')}#${label}`;
    }
    default:
      return null;
  }
}

export function manualFormFromServer(rawLink: string, displayName: string): ManualFormState | null {
  const parsed = ProxyLinkParser.parse(rawLink);
  if (!parsed) return null;
  const commonName = displayName.trim() || parsed.name;
  const base = defaultManualFormState(parsed.protocol);
  base.name = commonName;
  base.address = parsed.host;
  base.port = String(parsed.port);

  switch (parsed.protocol) {
    case 'VLESS':
      return {
        ...base,
        uuid: parsed.credential,
        flow: parsed.flow ?? '',
        network: parsed.transport,
        path: parsed.path ?? '',
        hostHeader: parsed.hostHeader ?? '',
        serviceName: parsed.serviceName ?? '',
        security: parsed.security,
        sni: parsed.sni ?? '',
        alpn: parsed.alpn ?? '',
        fingerprint: parsed.fingerprint ?? '',
        publicKey: parsed.publicKey ?? '',
        shortId: parsed.shortId ?? '',
        spiderX: parsed.spiderX ?? '',
      };
    case 'VMESS':
      return {
        ...base,
        uuid: parsed.credential,
        alterId: String(parsed.alterId),
        vmessSecurity: parsed.vmessSecurity ?? 'auto',
        network: parsed.transport,
        path: parsed.path ?? '',
        hostHeader: parsed.hostHeader ?? '',
        serviceName: parsed.serviceName ?? '',
        security: parsed.security,
        sni: parsed.sni ?? '',
        alpn: parsed.alpn ?? '',
        fingerprint: parsed.fingerprint ?? '',
      };
    case 'TROJAN':
      return {
        ...base,
        password: parsed.credential,
        network: parsed.transport,
        path: parsed.path ?? '',
        serviceName: parsed.serviceName ?? '',
        security: parsed.security,
        sni: parsed.sni ?? '',
        alpn: parsed.alpn ?? '',
        fingerprint: parsed.fingerprint ?? '',
      };
    case 'SHADOWSOCKS':
      return {
        ...base,
        password: parsed.credential,
        ssMethod: parsed.method ?? 'aes-256-gcm',
      };
    case 'SOCKS': {
      const idx = parsed.credential.indexOf(':');
      return {
        ...base,
        username: idx >= 0 ? parsed.credential.slice(0, idx) : parsed.credential,
        userPassword: idx >= 0 ? parsed.credential.slice(idx + 1) : '',
      };
    }
    case 'HTTP': {
      const idx = parsed.credential.indexOf(':');
      return {
        ...base,
        username: idx >= 0 ? parsed.credential.slice(0, idx) : parsed.credential,
        userPassword: idx >= 0 ? parsed.credential.slice(idx + 1) : '',
        tls: parsed.security.toLowerCase() === 'tls',
      };
    }
    case 'HYSTERIA2':
      return {
        ...base,
        password: parsed.credential,
        sni: parsed.sni ?? '',
        insecure: parsed.allowInsecure,
        obfs: parsed.obfs ?? '',
        obfsPassword: parsed.obfsPassword ?? '',
      };
    case 'WIREGUARD':
      return {
        ...base,
        privateKey: parsed.credential,
        peerPublicKey: parsed.publicKey ?? '',
        presharedKey: parsed.obfs ?? '',
        localAddress: parsed.path ?? '',
        reserved: parsed.extra ?? '',
      };
    default:
      return null;
  }
}
