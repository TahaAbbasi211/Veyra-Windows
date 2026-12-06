import { describe, it, expect } from 'vitest';
import {
  defaultManualFormState,
  manualFormFromServer,
  manualFormToLink,
  validateManualForm,
} from '@shared/manualForm';

describe('ManualFormState', () => {
  it('validates required fields per protocol', () => {
    const vless = defaultManualFormState('VLESS');
    const errs = validateManualForm(vless);
    expect(errs.has('ADDRESS')).toBe(true);
    expect(errs.has('UUID')).toBe(true);
  });

  it('round-trips VLESS Reality form to link and back', () => {
    const form = {
      ...defaultManualFormState('VLESS'),
      name: 'Sweden-Test',
      address: 'se.example.net',
      port: '443',
      uuid: '11111111-1111-4111-8111-111111111111',
      security: 'reality',
      sni: 'dl.google.com',
      publicKey: 'pbkTest123',
      shortId: 'aa11',
      flow: 'xtls-rprx-vision',
    };
    const link = manualFormToLink(form);
    expect(link).toContain('vless://');
    const parsedBack = manualFormFromServer(link!, 'Sweden-Test');
    expect(parsedBack?.address).toBe('se.example.net');
    expect(parsedBack?.publicKey).toBe('pbkTest123');
    expect(parsedBack?.flow).toBe('xtls-rprx-vision');
  });

  it('round-trips TUIC and VLESS xhttp + pcs/vcn/pqv fields cleanly', () => {
    const tuic = {
      ...defaultManualFormState('TUIC'),
      name: 'TUIC-Node',
      address: 'tuic.example.net',
      port: '443',
      uuid: '11111111-1111-4111-8111-111111111111',
      password: 'secret-password',
      sni: 'tuic.example.net',
      alpn: 'h3',
      congestionControl: 'cubic',
      udpRelayMode: 'quic',
      zeroRtt: true,
      insecure: true,
    };
    expect(validateManualForm(tuic).size).toBe(0);
    const tuicLink = manualFormToLink(tuic);
    expect(tuicLink).toContain('tuic://');
    const tuicBack = manualFormFromServer(tuicLink!, 'TUIC-Node');
    expect(tuicBack?.congestionControl).toBe('cubic');
    expect(tuicBack?.udpRelayMode).toBe('quic');
    expect(tuicBack?.zeroRtt).toBe(true);
    expect(tuicBack?.insecure).toBe(true);

    const xhttpVless = {
      ...defaultManualFormState('VLESS'),
      name: 'XHTTP-TLS',
      address: 'edge.example.net',
      port: '443',
      uuid: '11111111-1111-4111-8111-111111111111',
      network: 'xhttp',
      path: '/xhttp',
      hostHeader: 'edge.example.net',
      security: 'tls',
      sni: 'edge.example.net',
      pcs: 'deadbeef',
      vcn: 'cert.example.net',
    };
    const link = manualFormToLink(xhttpVless)!;
    const back = manualFormFromServer(link, 'XHTTP-TLS');
    expect(back?.path).toBe('/xhttp');
    expect(back?.hostHeader).toBe('edge.example.net');
    expect(back?.pcs).toBe('deadbeef');
    expect(back?.vcn).toBe('cert.example.net');
  });
});
