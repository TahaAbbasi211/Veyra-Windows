const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

export function localizeDigits(text: string, usePersian: boolean): string {
  if (!usePersian) return text;
  return text.replace(/[0-9]/g, (d) => PERSIAN_DIGITS[Number(d)]);
}

export function formatNumber(n: number, usePersian: boolean): string {
  return localizeDigits(String(n), usePersian);
}

export function formatDataSize(
  bytes: number,
  usePersian: boolean,
  units: { b: string; kb: string; mb: string; gb: string; tb: string } = {
    b: 'B',
    kb: 'KB',
    mb: 'MB',
    gb: 'GB',
    tb: 'TB',
  },
): string {
  const safe = Math.max(0, bytes);
  let value: number;
  let unit: string;
  if (safe < 1024) {
    return `${localizeDigits(String(Math.round(safe)), usePersian)} ${units.b}`;
  } else if (safe < 1024 ** 2) {
    value = safe / 1024;
    unit = units.kb;
  } else if (safe < 1024 ** 3) {
    value = safe / 1024 ** 2;
    unit = units.mb;
  } else if (safe < 1024 ** 4) {
    value = safe / 1024 ** 3;
    unit = units.gb;
  } else {
    value = safe / 1024 ** 4;
    unit = units.tb;
  }
  const formatted = value >= 100 ? value.toFixed(0) : value.toFixed(1).replace(/\.0$/, '');
  return `${localizeDigits(formatted, usePersian)} ${unit}`;
}

export function formatSpeed(
  bytesPerSec: number,
  usePersian: boolean,
  units: { b: string; kb: string; mb: string; gb: string; tb: string; perSec: string } = {
    b: 'B',
    kb: 'KB',
    mb: 'MB',
    gb: 'GB',
    tb: 'TB',
    perSec: '{0}/s',
  },
): string {
  const size = formatDataSize(bytesPerSec, usePersian, units);
  return units.perSec.replace('{0}', size);
}

export function formatDuration(totalSeconds: number, usePersian: boolean): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const seconds = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  const raw = hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
  return localizeDigits(raw, usePersian);
}

export function formatDate(epochMillis: number, lang: 'en' | 'fa', usePersian: boolean): string {
  const d = new Date(epochMillis);
  try {
    const str = d.toLocaleDateString(lang === 'fa' ? 'fa-IR' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
    return localizeDigits(str, usePersian);
  } catch {
    return localizeDigits(d.toISOString().slice(0, 10), usePersian);
  }
}

export function formatTimeShort(epochMillis: number, usePersian: boolean): string {
  const d = new Date(epochMillis);
  const pad = (n: number) => String(n).padStart(2, '0');
  return localizeDigits(`${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`, usePersian);
}
