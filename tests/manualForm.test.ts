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
});
