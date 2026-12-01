const LINK_REGEX = /\b(vless|vmess|trojan|ss|hysteria2|hy2|wireguard|socks5|socks|tuic):\/\/[^\s"'<>]+/gi;
const UUID_REGEX = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const SUB_URL_REGEX = /https?:\/\/[^\s"'<>]*(sub|token|auth|key|password)[^\s"'<>]*/gi;
const SECRET_PARAM_REGEX = /((?:password|secretKey|privateKey|preSharedKey|pbk|sid|auth|pass)=)[^&\s"'<>]+/gi;

export const SecretRedactor = {
  redact(input: string): string {
    if (!input) return input;
    return input
      .replace(LINK_REGEX, (_, scheme) => `${scheme}://[REDACTED]`)
      .replace(UUID_REGEX, '[UUID-REDACTED]')
      .replace(SUB_URL_REGEX, 'https://[SUB-REDACTED]')
      .replace(SECRET_PARAM_REGEX, '$1[REDACTED]');
  },
};
