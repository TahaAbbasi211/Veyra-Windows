# Veyra for Windows

Veyra for Windows is the Windows desktop edition of **Veyra VPN**, faithfully preserving the light/dark neumorphic design, 3D spinning dotted globe, and English / Persian (`فارسی`) experience while adding full Windows desktop networking capabilities inspired by `v2rayN` — including **Wintun TUN Mode**, **System Proxy & PAC**, **Routing Presets & Custom Rules**, **Windows Process Split Tunneling**, **Real Delay (`generate_204`) Testing**, **TLS Fragment & Mux**, **QR Share**, and **System Tray** integration.

## Build Status

> **Unsigned builds.** Local Windows builds are not code-signed and are not published from this repository. Windows SmartScreen may warn on first launch. Compare each artifact against `SHA256SUMS.txt` before running it.

## Features

- **Veyra Light & Dark Neumorphic UI** with 60 FPS interactive 3D dotted globe, Inter & Vazirmatn fonts, RTL Persian + Persian digits support.
- **Full Windows TUN Mode (Wintun)**:
  - Powered by `sing-box` + `wintun.dll` fronting `xray-core` (or optional Xray Native TUN).
  - Auto Route, Strict Route, Stack (`mixed` / `system` / `gvisor`), custom MTU, IPv6 toggle, DNS Hijack, anti-loop protection, and 1-click **Restart as Administrator (UAC)**.
- **System Proxy & PAC**:
  - Automatic Windows WinINet registry + live refresh (`Set`, `PAC`, `Clear`, `Unchanged`) with crash recovery cleanup.
  - Built-in local PAC HTTP server (`pac.js`) and 1-click copy terminal proxy env commands (`PowerShell` / `CMD`).
- **Protocols & Transports**:
  - `VLESS` (Reality, Vision, XHTTP/SplitHTTP, WS, gRPC, HTTPUpgrade, H2, TCP/mKCP), `VMess`, `Trojan`, `Shadowsocks`, `Hysteria2` (with Salamander obfs), `SOCKS5`, `HTTP`, and `WireGuard` (`.conf` & `wireguard://`).
- **v2rayN-Grade Routing & Anti-Censorship**:
  - Presets: `Global`, `Bypass LAN`, `Bypass LAN & Iran`, `Bypass LAN & China`, `Custom`.
  - Ad-Block (`geosite:category-ads-all`), Custom Rules (`domain`, `ip`, `geosite`, `geoip`, `process`), and **Windows Per-App Process Split Tunneling**.
  - TLS Fragment (`packets`, `length`, `interval`) and Mux concurrency.
- **Diagnostics & Core Manager**:
  - Fast TCPing & Real Delay (`generate_204` through Xray), Sort by Ping, Deduplicate, Prune Timeout, QR Code share, Redacted Core Console, and built-in Core/Geo updater.

## Screenshots

Sample data only.

| Home (light) | Home (dark) | Home (Persian, RTL) |
| --- | --- | --- |
| ![Home light](docs/screenshots/01-home-light.png) | ![Home dark](docs/screenshots/02-home-dark.png) | ![Home Persian](docs/screenshots/03-home-fa-rtl.png) |

| Home (light) | Home (dark) | Home (Persian, RTL) | Servers | Routing | Settings | Services | Logs |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ![Home light](docs/screenshots/01-home-light.png) | ![Home dark](docs/screenshots/02-home-dark.png) | ![Home Persian](docs/screenshots/03-home-fa-rtl.png) | ![Servers](docs/screenshots/04-servers.png) | ![Routing](docs/screenshots/05-routing.png) | ![Settings](docs/screenshots/06-settings.png) | ![Services](docs/screenshots/07-services.png) | ![Logs](docs/screenshots/08-logs.png) |

## Development

```powershell
cmd /c "npm run fetch-cores"
cmd /c "npm run generate-icons"
cmd /c "npm run typecheck"
cmd /c "npm test"
cmd /c "npm run build"
cmd /c "npm start"
```

## Packaging

```powershell
cmd /c "npm run dist"
```

`dist` writes the NSIS installer and portable executable to `release/`. Builds are unsigned; checksums are recorded in `SHA256SUMS.txt`.
