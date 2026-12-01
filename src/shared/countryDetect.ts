export interface Country {
  code: string;
  name: string;
  lat: number;
  lon: number;
}

const COUNTRIES: Country[] = [
  { code: 'SE', name: 'Sweden', lat: 60.1, lon: 15.0 },
  { code: 'NL', name: 'Netherlands', lat: 52.2, lon: 5.3 },
  { code: 'DE', name: 'Germany', lat: 51.1, lon: 10.4 },
  { code: 'FI', name: 'Finland', lat: 62.0, lon: 26.0 },
  { code: 'FR', name: 'France', lat: 46.6, lon: 2.4 },
  { code: 'GB', name: 'United Kingdom', lat: 54.0, lon: -2.4 },
  { code: 'US', name: 'United States', lat: 39.8, lon: -98.6 },
  { code: 'CA', name: 'Canada', lat: 56.1, lon: -106.3 },
  { code: 'TR', name: 'Türkiye', lat: 39.0, lon: 35.2 },
  { code: 'AE', name: 'United Arab Emirates', lat: 24.0, lon: 54.0 },
  { code: 'JP', name: 'Japan', lat: 36.2, lon: 138.3 },
  { code: 'SG', name: 'Singapore', lat: 1.35, lon: 103.8 },
  { code: 'RU', name: 'Russia', lat: 56.0, lon: 38.0 },
  { code: 'CH', name: 'Switzerland', lat: 46.8, lon: 8.2 },
  { code: 'RO', name: 'Romania', lat: 45.9, lon: 25.0 },
  { code: 'PL', name: 'Poland', lat: 52.0, lon: 19.0 },
  { code: 'UA', name: 'Ukraine', lat: 49.0, lon: 32.0 },
  { code: 'AM', name: 'Armenia', lat: 40.1, lon: 45.0 },
  { code: 'GE', name: 'Georgia', lat: 42.2, lon: 43.5 },
  { code: 'AZ', name: 'Azerbaijan', lat: 40.3, lon: 47.5 },
  { code: 'IR', name: 'Iran', lat: 32.4, lon: 53.7 },
  { code: 'ES', name: 'Spain', lat: 40.2, lon: -3.7 },
  { code: 'IT', name: 'Italy', lat: 42.8, lon: 12.6 },
  { code: 'AT', name: 'Austria', lat: 47.6, lon: 14.1 },
  { code: 'BR', name: 'Brazil', lat: -10.8, lon: -52.9 },
  { code: 'IN', name: 'India', lat: 21.1, lon: 78.0 },
  { code: 'HK', name: 'Hong Kong', lat: 22.4, lon: 114.1 },
  { code: 'KR', name: 'South Korea', lat: 36.5, lon: 127.9 },
  { code: 'AU', name: 'Australia', lat: -25.3, lon: 133.8 },
  { code: 'MD', name: 'Moldova', lat: 47.2, lon: 28.5 },
  { code: 'RS', name: 'Serbia', lat: 44.1, lon: 20.9 },
  { code: 'BG', name: 'Bulgaria', lat: 42.7, lon: 25.5 },
  { code: 'HU', name: 'Hungary', lat: 47.2, lon: 19.4 },
  { code: 'CZ', name: 'Czechia', lat: 49.8, lon: 15.5 },
  { code: 'SK', name: 'Slovakia', lat: 48.7, lon: 19.7 },
  { code: 'LT', name: 'Lithuania', lat: 55.2, lon: 23.9 },
  { code: 'LV', name: 'Latvia', lat: 56.9, lon: 24.6 },
  { code: 'EE', name: 'Estonia', lat: 58.6, lon: 25.0 },
  { code: 'MX', name: 'Mexico', lat: 23.6, lon: -102.5 },
  { code: 'IQ', name: 'Iraq', lat: 33.2, lon: 43.7 },
];

const ALIASES: [string, string][] = [
  ['SWEDEN', 'SE'], ['SUECIA', 'SE'],
  ['NETHERLANDS', 'NL'], ['HOLLAND', 'NL'], ['AMSTERDAM', 'NL'],
  ['GERMANY', 'DE'], ['DEUTSCH', 'DE'], ['FRANKFURT', 'DE'],
  ['FINLAND', 'FI'], ['HELSINKI', 'FI'],
  ['FRANCE', 'FR'], ['PARIS', 'FR'],
  ['UNITED KINGDOM', 'GB'], ['ENGLAND', 'GB'], ['BRITAIN', 'GB'], ['LONDON', 'GB'], ['UK', 'GB'],
  ['UNITED STATES', 'US'], ['AMERICA', 'US'], ['DALLAS', 'US'], ['ASHBURN', 'US'], ['USA', 'US'],
  ['CANADA', 'CA'], ['TORONTO', 'CA'], ['MONTREAL', 'CA'],
  ['TURKIYE', 'TR'], ['TURKEY', 'TR'], ['ISTANBUL', 'TR'],
  ['EMIRATES', 'AE'], ['DUBAI', 'AE'], ['UAE', 'AE'],
  ['JAPAN', 'JP'], ['TOKYO', 'JP'],
  ['SINGAPORE', 'SG'],
  ['RUSSIA', 'RU'], ['MOSCOW', 'RU'],
  ['SWITZERLAND', 'CH'], ['ZURICH', 'CH'],
  ['ROMANIA', 'RO'], ['BUCHAREST', 'RO'],
  ['POLAND', 'PL'], ['WARSAW', 'PL'],
  ['UKRAINE', 'UA'], ['KYIV', 'UA'],
  ['ARMENIA', 'AM'], ['YEREVAN', 'AM'],
  ['GEORGIA', 'GE'], ['TBILISI', 'GE'],
  ['AZERBAIJAN', 'AZ'],
  ['IRAN', 'IR'], ['TEHRAN', 'IR'],
  ['SPAIN', 'ES'], ['MADRID', 'ES'],
  ['ITALY', 'IT'], ['MILAN', 'IT'],
  ['AUSTRIA', 'AT'], ['VIENNA', 'AT'],
  ['BRAZIL', 'BR'],
  ['INDIA', 'IN'], ['MUMBAI', 'IN'],
  ['HONG KONG', 'HK'],
  ['KOREA', 'KR'], ['SEOUL', 'KR'],
  ['AUSTRALIA', 'AU'], ['SYDNEY', 'AU'],
  ['MOLDOVA', 'MD'],
  ['SERBIA', 'RS'],
  ['BULGARIA', 'BG'],
  ['HUNGARY', 'HU'], ['BUDAPEST', 'HU'],
  ['CZECH', 'CZ'], ['PRAGUE', 'CZ'],
  ['SLOVAKIA', 'SK'],
  ['LITHUANIA', 'LT'], ['VILNIUS', 'LT'],
  ['LATVIA', 'LV'], ['RIGA', 'LV'],
  ['ESTONIA', 'EE'], ['TALLINN', 'EE'],
  ['MEXICO', 'MX'],
  ['IRAQ', 'IQ'], ['BAGHDAD', 'IQ'],
];

export const CountryDetect = {
  allCountries(): Country[] {
    return COUNTRIES;
  },

  fromServerName(name: string): Country | null {
    const upper = name.toUpperCase();
    for (const [keyword, code] of ALIASES) {
      if (upper.includes(keyword)) {
        return COUNTRIES.find((c) => c.code === code) ?? null;
      }
    }
    return null;
  },

  byCode(code: string | null | undefined): Country | null {
    if (!code) return null;
    const upper = code.toUpperCase();
    return COUNTRIES.find((c) => c.code === upper) ?? null;
  },

  countryName(code: string): string {
    return CountryDetect.byCode(code)?.name ?? 'Other';
  },

  flagEmoji(code: string): string {
    if (!code || code.length !== 2 || code === 'ZZ' || !/^[A-Za-z]{2}$/.test(code)) return '';
    const upper = code.toUpperCase();
    const base = 0x1f1e6 - 65;
    return String.fromCodePoint(base + upper.charCodeAt(0), base + upper.charCodeAt(1));
  },
};
