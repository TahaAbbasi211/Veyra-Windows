const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow, ipcMain } = require('electron');

const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'docs/screenshots');
fs.mkdirSync(outDir, { recursive: true });

const tmpUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'veyra-smoke-'));
app.setPath('userData', tmpUserData);

const sampleServers = [
  {
    id: 'se-01',
    name: 'SWEDEN-Demo | 4.88TB',
    countryCode: 'SE',
    city: 'se.example.net',
    protocol: 'VLESS',
    latencyMs: 68,
    realDelayMs: 92,
    isHealthy: true,
    rawLink: 'vless://11111111-1111-4111-8111-111111111111@se.example.net:443?type=tcp&security=reality&pbk=Fza9rNaB_7v4dQxO-1JzLQGvSbdO4ZL7uHfJPw8F-0o#SWEDEN-Demo',
    host: 'se.example.net',
    port: 443,
    unsupportedReason: null,
    origin: 'SUBSCRIPTION',
    subscriptionId: 'sub-1',
  },
  {
    id: 'de-01',
    name: 'Germany-Frankfurt | Reality',
    countryCode: 'DE',
    city: 'de.example.net',
    protocol: 'VLESS',
    latencyMs: 54,
    realDelayMs: 78,
    isHealthy: true,
    rawLink: 'vless://11111111-1111-4111-8111-111111111111@de.example.net:443?type=tcp&security=reality&pbk=Fza9rNaB_7v4dQxO-1JzLQGvSbdO4ZL7uHfJPw8F-0o#Germany-Frankfurt',
    host: 'de.example.net',
    port: 443,
    unsupportedReason: null,
    origin: 'SUBSCRIPTION',
    subscriptionId: 'sub-1',
  },
  {
    id: 'nl-01',
    name: 'Netherlands-Manual | Hysteria2',
    countryCode: 'NL',
    city: 'nl.example.net',
    protocol: 'HYSTERIA2',
    latencyMs: 112,
    realDelayMs: null,
    isHealthy: true,
    rawLink: 'hy2://pass@nl.example.net:443?sni=nl.example.net#Netherlands-Manual',
    host: 'nl.example.net',
    port: 443,
    unsupportedReason: null,
    origin: 'MANUAL',
    subscriptionId: null,
  },
];

const snapshot = {
  preferences: {
    theme: 'LIGHT',
    language: 'ENGLISH',
    persianDigits: false,
    autoConnect: false,
    bypassLan: true,
    ipv6Enabled: false,
    dnsMode: 'CLOUDFLARE',
    customDns: '1.1.1.1',
    proxyScope: 'BYPASS_SELECTED',
    selectedAppIds: ['steam.exe'],
    systemProxyMode: 'set',
    systemProxyBypass: 'localhost;127.*;192.168.*;<local>',
    tun: {
      enabled: true,
      engine: 'sing-box',
      stack: 'mixed',
      mtu: 1500,
      interfaceName: 'VeyraTun',
      autoRoute: true,
      strictRoute: true,
      dnsHijack: true,
    },
    routingPreset: 'bypass_ir',
    blockAds: true,
    routingRules: [
      {
        id: 'r1',
        enabled: true,
        matchType: 'domain_suffix',
        pattern: 'openai.com',
        outbound: 'proxy',
        remark: 'AI Tools',
      },
    ],
    fragment: { enabled: true, packets: 'tlshello', length: '10-20', interval: '10-20' },
    mux: { enabled: false, concurrency: 8 },
    sniffingEnabled: true,
    allowInsecureGlobal: false,
    defaultFingerprint: 'chrome',
    delayTestUrl: 'https://www.gstatic.com/generate_204',
    inbounds: { socksPort: 10808, httpPort: 10809, pacPort: 10810, apiPort: 10811, clashApiPort: 19090, allowLan: false },
    startWithWindows: false,
    startMinimized: false,
    closeToTray: true,
    hotkeyToggleConnect: 'CommandOrControl+Alt+V',
    hotkeyToggleTun: 'CommandOrControl+Alt+T',
  },
  servers: sampleServers,
  subscriptions: [
    {
      id: 'sub-1',
      title: 'Community Plan',
      url: 'https://example.com/sub',
      updatedAtMillis: Date.now(),
      info: {
        title: 'Community Plan',
        uploadBytes: 3 * 1024 ** 3,
        downloadBytes: 8.2 * 1024 ** 3,
        totalBytes: 4.9 * 1024 ** 4,
        expiresAtMillis: null,
        updateIntervalHours: 12,
      },
    },
  ],
  selectedServerId: 'se-01',
  isAutoSelect: true,
  connection: {
    phase: 'DISCONNECTED',
    server: sampleServers[0],
    connectedAtMillis: null,
    downloadBytesPerSecond: 0,
    uploadBytesPerSecond: 0,
    sessionBytes: 0,
    tunActive: false,
    systemProxyActive: false,
    activeCore: null,
    errorMessage: null,
    errorCategory: 'OTHER',
  },
  isAdmin: true,
  logs: [{ id: 1, timestampMillis: Date.now(), event: 'LATENCY_TESTED', detail: 'Real Delay (204)' }],
  coreLogs: [],
  coreVersions: {
    xray: 'v26.11.9',
    singBox: 'v1.14.6',
    wintun: '0.14.1',
    geoipPresent: true,
    geositePresent: true,
    binDir: path.join(rootDir, 'resources/bin'),
  },
};

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

app.whenReady().then(async () => {
  const rendererErrors = [];
  let win = null;

  const broadcast = () => {
    if (win && !win.isDestroyed()) {
      win.webContents.send('veyra:snapshot', snapshot);
    }
  };

  ipcMain.handle('veyra:getSnapshot', () => snapshot);
  ipcMain.handle('veyra:updatePreferences', (_e, patch) => {
    snapshot.preferences = {
      ...snapshot.preferences,
      ...patch,
      tun: patch.tun ? { ...snapshot.preferences.tun, ...patch.tun } : snapshot.preferences.tun,
    };
    broadcast();
  });
  ipcMain.handle('veyra:listWindowsApps', () => [
    { name: 'chrome.exe', displayName: 'Google Chrome', path: '', running: true },
    { name: 'Telegram.exe', displayName: 'Telegram Desktop', path: '', running: true },
    { name: 'steam.exe', displayName: 'Steam', path: '', running: false },
    { name: 'Code.exe', displayName: 'Visual Studio Code', path: '', running: true },
  ]);
  ipcMain.handle('veyra:connect', () => undefined);
  ipcMain.handle('veyra:disconnect', () => undefined);
  ipcMain.handle('veyra:selectServer', () => undefined);
  ipcMain.handle('veyra:windowMinimize', () => undefined);
  ipcMain.handle('veyra:windowMaximizeToggle', () => undefined);
  ipcMain.handle('veyra:windowClose', () => undefined);

  win = new BrowserWindow({
    width: 1180,
    height: 780,
    frame: false,
    show: true,
    backgroundColor: '#EAF0F8',
    webPreferences: {
      preload: path.join(rootDir, 'dist/preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  win.webContents.on('console-message', (_event, level, message) => {
    if (level >= 3) rendererErrors.push(message);
  });

  await win.loadFile(path.join(rootDir, 'dist/renderer/index.html'));
  await sleep(1600);

  const capture = async (fileName) => {
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(outDir, fileName), img.toPNG());
    console.log('Captured', fileName);
  };

  // 1. Home Light
  await capture('01-home-light.png');

  // 2. Home Dark + Connected look
  snapshot.preferences.theme = 'DARK';
  snapshot.connection = {
    ...snapshot.connection,
    phase: 'CONNECTED',
    connectedAtMillis: Date.now() - 125000,
    downloadBytesPerSecond: 4.8 * 1024 * 1024,
    uploadBytesPerSecond: 620 * 1024,
    sessionBytes: 184 * 1024 * 1024,
    tunActive: true,
    activeCore: 'sing-box+xray',
  };
  broadcast();
  await sleep(700);
  await capture('02-home-dark.png');

  // 3. Home Persian RTL Light
  snapshot.preferences.theme = 'LIGHT';
  snapshot.preferences.language = 'PERSIAN';
  snapshot.preferences.persianDigits = true;
  broadcast();
  await sleep(700);
  await capture('03-home-fa-rtl.png');

  // 4. Back to English Light for Servers / Routing / Settings
  snapshot.preferences.language = 'ENGLISH';
  snapshot.preferences.persianDigits = false;
  snapshot.connection.phase = 'DISCONNECTED';
  snapshot.connection.tunActive = false;
  broadcast();
  await sleep(350);

  const clickNav = async (label) => {
    await win.webContents.executeJavaScript(`
      Array.from(document.querySelectorAll('.sidebar-item')).find(el => el.textContent.includes(${JSON.stringify(label)}))?.click();
    `);
    await sleep(450);
  };

  await clickNav('Servers');
  await capture('04-servers.png');

  await clickNav('Routing');
  await capture('05-routing.png');

  await clickNav('Settings');
  await capture('06-settings.png');

  await clickNav('Services');
  await capture('07-services.png');

  await clickNav('Logs');
  await capture('08-logs.png');

  try {
    fs.rmSync(tmpUserData, { recursive: true, force: true });
  } catch {
    // Electron may still hold lock on DIPS until exit
  }

  if (rendererErrors.length > 0) {
    console.error('Renderer errors detected:', rendererErrors);
    app.exit(1);
    return;
  }
  console.log('Smoke test passed with 0 renderer errors.');
  app.exit(0);
});
