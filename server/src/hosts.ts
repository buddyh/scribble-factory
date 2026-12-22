/**
 * Host header allowlist.
 *
 * The app has no login and is meant for a home network. A web page on another
 * site can still point its own domain name at this machine's LAN address
 * (DNS rebinding) and then call the API from a family member's browser as if
 * it were same-origin. Checking the Host header stops that: the rebound
 * request still carries the attacker's domain name.
 *
 * Off unless ALLOWED_HOSTS is set, so existing installs keep working.
 */

/** Always allowed, so local tools and health checks keep working. */
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Puts one entry in the form Fastify reports a hostname: lowercase, no port,
 * no trailing dot, IPv6 in brackets. So `Kitchen.local.`, `kitchen.local:4321`
 * and `fd00::5` all match what a browser sends.
 */
function normalizeEntry(entry: string): string {
  let host = entry.trim().toLowerCase();
  if (host.startsWith('[')) {
    host = host.slice(0, host.indexOf(']') + 1);
  } else if (host.split(':').length > 2) {
    host = `[${host}]`; // bare IPv6
  } else {
    host = host.split(':', 1)[0] ?? '';
  }
  return host.replace(/\.$/, '');
}

export function parseAllowedHosts(raw: string | undefined): readonly string[] | undefined {
  const hosts = (raw ?? '').split(',').map(normalizeEntry).filter(Boolean);
  return hosts.length > 0 ? hosts : undefined;
}

/** `hostname` is the Host header without its port, as Fastify reports it. */
export function isHostAllowed(hostname: string, allowed: readonly string[] | undefined): boolean {
  if (!allowed) return true;
  const name = hostname.toLowerCase().replace(/\.$/, '');
  return LOOPBACK.has(name) || allowed.includes(name);
}
