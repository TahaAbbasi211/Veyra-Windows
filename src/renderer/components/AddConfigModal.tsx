import React, { useState } from 'react';
import { ClipboardPaste, FileUp, Link2, Sliders } from 'lucide-react';
import { Modal } from './Neumorphic';
import { useI18n } from '../i18n';

export function AddConfigModal({
  initialSubUrl = '',
  onClose,
  onOpenManual,
  onNotify,
}: {
  initialSubUrl?: string;
  onClose: () => void;
  onOpenManual: () => void;
  onNotify: (msg: string) => void;
}) {
  const { t } = useI18n();
  const [subUrl, setSubUrl] = useState(initialSubUrl);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleImportSub = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subUrl.trim()) return;
    setImporting(true);
    setError(null);
    const res = await window.veyra.importSubscription(subUrl.trim());
    setImporting(false);
    if (res.ok) {
      onNotify(`Imported ${res.count} servers.`);
      onClose();
    } else {
      setError(res.error ?? 'Failed to import subscription.');
    }
  };

  const handlePaste = async () => {
    const clip = await window.veyra.clipboardRead();
    if (!clip || !clip.trim()) {
      setError('Clipboard is empty.');
      return;
    }
    setImporting(true);
    setError(null);
    const summary = await window.veyra.addFromText(clip);
    setImporting(false);
    if (summary.added > 0 || summary.duplicates > 0) {
      onNotify(`Added ${summary.added}, duplicates ${summary.duplicates}, invalid ${summary.invalid}`);
      onClose();
    } else {
      setError(summary.message ?? 'No supported link or subscription URL found.');
    }
  };

  const handleFile = async () => {
    const picked = await window.veyra.pickConfigFile();
    if (!picked) return;
    setImporting(true);
    const summary = await window.veyra.addFromText(picked.content, picked.fileName);
    setImporting(false);
    if (summary.added > 0 || summary.duplicates > 0) {
      onNotify(`Added ${summary.added}, duplicates ${summary.duplicates}`);
      onClose();
    } else {
      setError(summary.message ?? 'No valid configurations found in file.');
    }
  };

  return (
    <Modal title={t('serversAddTitle')} onClose={onClose} maxWidth={500}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <form onSubmit={handleImportSub} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Link2 size={17} color="var(--accent-idle)" />
            <span style={{ fontSize: 14, fontWeight: 700 }}>{t('serversSubTitle')}</span>
          </div>
          <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>{t('serversSubSubtitle')}</span>
          <input
            className="neu-input"
            value={subUrl}
            onChange={(e) => setSubUrl(e.target.value)}
            placeholder="https://example.com/sub"
            disabled={importing}
          />
          <button
            type="submit"
            className="neu-primary-btn"
            disabled={!subUrl.trim() || importing}
          >
            {importing ? t('serversTestingWait') : t('serversSubImport')}
          </button>
          <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t('serversSubNote')}</span>
        </form>

        <div style={{ height: 1, background: 'var(--card-border)' }} />

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <button
            type="button"
            className="neu-soft-btn"
            onClick={() => void handlePaste()}
            disabled={importing}
          >
            <ClipboardPaste size={15} />
            {t('serversAddPaste')}
          </button>
          <button
            type="button"
            className="neu-soft-btn"
            onClick={() => void handleFile()}
            disabled={importing}
          >
            <FileUp size={15} />
            {t('serversAddFile')}
          </button>
        </div>

        <button
          type="button"
          className="neu-soft-btn"
          onClick={() => {
            onClose();
            onOpenManual();
          }}
        >
          <Sliders size={15} />
          {t('serversAddManual')}
        </button>

        {error && <div style={{ fontSize: 12.5, color: 'var(--danger)' }}>{error}</div>}
      </div>
    </Modal>
  );
}
