import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Check } from 'lucide-react';
import { Modal } from './Neumorphic';
import { useI18n } from '../i18n';
import type { Server } from '@shared/types';

export function QrModal({
  server,
  onClose,
}: {
  server: Server;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [dataUrl, setDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    void QRCode.toDataURL(server.rawLink, {
      width: 260,
      margin: 2,
      color: { dark: '#0F1A30', light: '#FFFFFF' },
    }).then(setDataUrl);
  }, [server.rawLink]);

  return (
    <Modal title={t('serversQrTitle')} onClose={onClose} maxWidth={380}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
        <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', textAlign: 'center' }}>
          {server.name}
        </div>
        <div
          className="neu-inset"
          style={{ padding: 14, borderRadius: 20, background: '#FFFFFF' }}
        >
          {dataUrl ? (
            <img src={dataUrl} alt={server.name} style={{ width: 220, height: 220, display: 'block' }} />
          ) : null}
        </div>
        <button
          type="button"
          className="neu-primary-btn"
          style={{ width: '100%' }}
          onClick={async () => {
            await window.veyra.clipboardWrite(server.rawLink);
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
          }}
        >
          {copied ? <Check size={16} /> : <Copy size={16} />}
          {copied ? t('copiedToClipboard') : t('serversCopyLink')}
        </button>
      </div>
    </Modal>
  );
}
