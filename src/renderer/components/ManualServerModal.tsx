import React, { useState } from 'react';
import { ClipboardPaste } from 'lucide-react';
import { Modal, NeuSwitch } from './Neumorphic';
import { useI18n } from '../i18n';
import {
  defaultManualFormState,
  manualFormFromServer,
  manualFormToLink,
  validateManualForm,
  type ManualFormState,
} from '@shared/manualForm';
import type { ProxyProtocol, Server } from '@shared/types';

const PROTOCOLS: ProxyProtocol[] = [
  'VLESS',
  'VMESS',
  'TROJAN',
  'SHADOWSOCKS',
  'HYSTERIA2',
  'TUIC',
  'SOCKS',
  'HTTP',
  'WIREGUARD',
];

export function ManualServerModal({
  editingServer,
  onClose,
  onSaved,
}: {
  editingServer?: Server | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const [form, setForm] = useState<ManualFormState>(() => {
    if (editingServer) {
      return manualFormFromServer(editingServer.rawLink, editingServer.name) ?? defaultManualFormState('VLESS');
    }
    return defaultManualFormState('VLESS');
  });
  const [error, setError] = useState<string | null>(null);

  const set = <K extends keyof ManualFormState>(key: K, val: ManualFormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: val }));
    setError(null);
  };

  const handleClipboardFill = async () => {
    const text = await window.veyra.clipboardRead();
    if (!text) return;
    const parsed = manualFormFromServer(text.trim(), '');
    if (parsed) {
      setForm(parsed);
      setError(null);
    } else {
      setError('Clipboard does not contain a supported proxy share link.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs = validateManualForm(form);
    if (errs.size > 0) {
      setError(`Missing or invalid fields: ${Array.from(errs).join(', ')}`);
      return;
    }
    const link = manualFormToLink(form);
    if (!link) {
      setError('Invalid server configuration.');
      return;
    }
    await window.veyra.saveManualServer(link, editingServer?.id ?? null);
    onSaved();
    onClose();
  };

  return (
    <Modal title={editingServer ? t('mfTitleEdit') : t('mfTitleAdd')} onClose={onClose} maxWidth={600}>
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {!editingServer && (
          <button
            type="button"
            className="neu-soft-btn"
            style={{ alignSelf: 'flex-start' }}
            onClick={() => void handleClipboardFill()}
          >
            <ClipboardPaste size={15} />
            {t('mfFillClipboard')}
          </button>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <Field label={t('mfProtocol')}>
            <select
              className="neu-select"
              style={{ width: '100%' }}
              value={form.protocol}
              onChange={(e) => {
                const proto = e.target.value as ProxyProtocol;
                setForm({
                  ...defaultManualFormState(proto),
                  name: form.name,
                  address: form.address,
                });
              }}
            >
              {PROTOCOLS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </Field>

          <Field label={t('mfName')}>
            <input
              className="neu-input"
              value={form.name}
              onChange={(e) => set('name', e.target.value)}
              placeholder="e.g. Germany Node"
            />
          </Field>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 10 }}>
          <Field label={t('mfAddress')}>
            <input
              className="neu-input"
              value={form.address}
              onChange={(e) => set('address', e.target.value)}
              placeholder="example.com"
            />
          </Field>
          <Field label={t('mfPort')}>
            <input
              className="neu-input"
              value={form.port}
              onChange={(e) => set('port', e.target.value.replace(/\D/g, '').slice(0, 5))}
              placeholder="443"
            />
          </Field>
        </div>

        {(form.protocol === 'VLESS' || form.protocol === 'VMESS' || form.protocol === 'TUIC') && (
          <Field label={t('mfUuid')}>
            <input
              className="neu-input"
              value={form.uuid}
              onChange={(e) => set('uuid', e.target.value)}
              placeholder="00000000-0000-0000-0000-000000000000"
            />
          </Field>
        )}

        {form.protocol === 'VLESS' && (
          <Field label={t('mfFlow')}>
            <input
              className="neu-input"
              value={form.flow}
              onChange={(e) => set('flow', e.target.value)}
              placeholder="xtls-rprx-vision"
            />
          </Field>
        )}

        {(form.protocol === 'TROJAN' || form.protocol === 'SHADOWSOCKS' || form.protocol === 'HYSTERIA2' || form.protocol === 'TUIC') && (
          <Field label={t('mfPassword')}>
            <input
              className="neu-input"
              type="password"
              value={form.password}
              onChange={(e) => set('password', e.target.value)}
            />
          </Field>
        )}

        {form.protocol === 'SHADOWSOCKS' && (
          <Field label={t('mfSsMethod')}>
            <select
              className="neu-select"
              style={{ width: '100%' }}
              value={form.ssMethod}
              onChange={(e) => set('ssMethod', e.target.value)}
            >
              {['aes-256-gcm', 'aes-128-gcm', 'chacha20-ietf-poly1305', '2022-blake3-aes-128-gcm', '2022-blake3-aes-256-gcm'].map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </Field>
        )}

        {(form.protocol === 'VLESS' || form.protocol === 'VMESS' || form.protocol === 'TROJAN') && (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <Field label={t('mfNetwork')}>
                <select
                  className="neu-select"
                  style={{ width: '100%' }}
                  value={form.network}
                  onChange={(e) => set('network', e.target.value)}
                >
                  {['tcp', 'ws', 'grpc', 'xhttp', 'httpupgrade', 'h2', 'kcp'].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t('mfSecurity')}>
                <select
                  className="neu-select"
                  style={{ width: '100%' }}
                  value={form.security}
                  onChange={(e) => set('security', e.target.value)}
                >
                  {form.protocol === 'VLESS' || form.protocol === 'TROJAN'
                    ? ['none', 'tls', 'reality'].map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))
                    : ['none', 'tls'].map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                </select>
              </Field>
            </div>

            {(form.network === 'ws' || form.network === 'xhttp' || form.network === 'httpupgrade' || form.network === 'h2') && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <Field label={t('mfPath')}>
                  <input className="neu-input" value={form.path} onChange={(e) => set('path', e.target.value)} placeholder="/" />
                </Field>
                <Field label={t('mfHostHeader')}>
                  <input className="neu-input" value={form.hostHeader} onChange={(e) => set('hostHeader', e.target.value)} />
                </Field>
              </div>
            )}

            {form.network === 'grpc' && (
              <Field label={t('mfServiceName')}>
                <input className="neu-input" value={form.serviceName} onChange={(e) => set('serviceName', e.target.value)} />
              </Field>
            )}

            {(form.security === 'tls' || form.security === 'reality') && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <Field label={t('mfSni')}>
                  <input className="neu-input" value={form.sni} onChange={(e) => set('sni', e.target.value)} />
                </Field>
                <Field label={t('mfFingerprint')}>
                  <input className="neu-input" value={form.fingerprint} onChange={(e) => set('fingerprint', e.target.value)} placeholder="chrome" />
                </Field>
              </div>
            )}

            {form.security === 'tls' && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <Field label={t('mfCertPinPcs')}>
                  <input className="neu-input" value={form.pcs} onChange={(e) => set('pcs', e.target.value)} placeholder="SHA-256 hex or base64" />
                </Field>
                <Field label={t('mfCertVerifyName')}>
                  <input className="neu-input" value={form.vcn} onChange={(e) => set('vcn', e.target.value)} placeholder="cert.example.com" />
                </Field>
              </div>
            )}

            {form.security === 'reality' && (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <Field label={t('mfPublicKey')}>
                    <input className="neu-input" value={form.publicKey} onChange={(e) => set('publicKey', e.target.value)} />
                  </Field>
                  <Field label={t('mfShortId')}>
                    <input className="neu-input" value={form.shortId} onChange={(e) => set('shortId', e.target.value)} />
                  </Field>
                </div>
                <Field label={t('mfRealityPqv')}>
                  <input className="neu-input" value={form.pqv} onChange={(e) => set('pqv', e.target.value)} placeholder="optional mldsa65Verify" />
                </Field>
              </>
            )}
          </>
        )}

        {(form.protocol === 'SOCKS' || form.protocol === 'HTTP') && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Field label={t('mfUsername')}>
              <input className="neu-input" value={form.username} onChange={(e) => set('username', e.target.value)} />
            </Field>
            <Field label={t('mfUserPassword')}>
              <input className="neu-input" type="password" value={form.userPassword} onChange={(e) => set('userPassword', e.target.value)} />
            </Field>
          </div>
        )}

        {form.protocol === 'HTTP' && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 0' }}>
            <span style={{ fontSize: 13 }}>{t('mfTls')}</span>
            <NeuSwitch checked={form.tls} onChange={(v) => set('tls', v)} />
          </div>
        )}

        {form.protocol === 'HYSTERIA2' && (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <Field label={t('mfSni')}>
                <input className="neu-input" value={form.sni} onChange={(e) => set('sni', e.target.value)} />
              </Field>
              <Field label={t('mfObfs')}>
                <input className="neu-input" value={form.obfs} onChange={(e) => set('obfs', e.target.value)} placeholder="salamander" />
              </Field>
            </div>
            {form.obfs && (
              <Field label={t('mfObfsPass')}>
                <input className="neu-input" value={form.obfsPassword} onChange={(e) => set('obfsPassword', e.target.value)} />
              </Field>
            )}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 0' }}>
              <span style={{ fontSize: 13 }}>{t('mfInsecure')}</span>
              <NeuSwitch checked={form.insecure} onChange={(v) => set('insecure', v)} />
            </div>
          </>
        )}

        {form.protocol === 'TUIC' && (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <Field label={t('mfSni')}>
                <input className="neu-input" value={form.sni} onChange={(e) => set('sni', e.target.value)} />
              </Field>
              <Field label={t('mfAlpn')}>
                <input className="neu-input" value={form.alpn} onChange={(e) => set('alpn', e.target.value)} placeholder="h3" />
              </Field>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <Field label={t('mfTuicCongestion')}>
                <select
                  className="neu-select"
                  style={{ width: '100%' }}
                  value={form.congestionControl}
                  onChange={(e) => set('congestionControl', e.target.value)}
                >
                  {['bbr', 'cubic', 'new_reno'].map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t('mfTuicUdpMode')}>
                <select
                  className="neu-select"
                  style={{ width: '100%' }}
                  value={form.udpRelayMode}
                  onChange={(e) => set('udpRelayMode', e.target.value)}
                >
                  {['native', 'quic'].map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 0' }}>
              <span style={{ fontSize: 13 }}>{t('mfTuicZeroRtt')}</span>
              <NeuSwitch checked={form.zeroRtt} onChange={(v) => set('zeroRtt', v)} />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 0' }}>
              <span style={{ fontSize: 13 }}>{t('mfInsecure')}</span>
              <NeuSwitch checked={form.insecure} onChange={(v) => set('insecure', v)} />
            </div>
          </>
        )}

        {form.protocol === 'WIREGUARD' && (
          <>
            <Field label={t('mfWgPriv')}>
              <input className="neu-input" value={form.privateKey} onChange={(e) => set('privateKey', e.target.value)} />
            </Field>
            <Field label={t('mfWgPeer')}>
              <input className="neu-input" value={form.peerPublicKey} onChange={(e) => set('peerPublicKey', e.target.value)} />
            </Field>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <Field label={t('mfWgAddr')}>
                <input className="neu-input" value={form.localAddress} onChange={(e) => set('localAddress', e.target.value)} placeholder="10.0.0.2/32" />
              </Field>
              <Field label={t('mfWgReserved')}>
                <input className="neu-input" value={form.reserved} onChange={(e) => set('reserved', e.target.value)} placeholder="0,0,0" />
              </Field>
            </div>
          </>
        )}

        {error && <div style={{ color: 'var(--danger)', fontSize: 12.5 }}>{error}</div>}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 6 }}>
          <button type="button" className="neu-soft-btn" onClick={onClose}>
            {t('actionCancel')}
          </button>
          <button type="submit" className="neu-primary-btn">
            {t('actionSave')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
      <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>{label}</span>
      {children}
    </label>
  );
}
