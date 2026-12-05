'use strict';
const os = require('node:os');

// Adapters phones can't reach (or shouldn't be offered first): VMs, containers, VPNs.
const VIRTUAL = /vEthernet|WSL|Hyper-V|VirtualBox|VBox|VMware|vmnet|Docker|docker|br-|veth|virbr|Tailscale|ZeroTier|utun|Loopback/i;
const REAL = /Wi-?Fi|Wireless|WLAN|Ethernet|^en\d|^eth\d|^wl/i;

function isLocalHost(hostname) {
  const h = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  return h === 'localhost' || h === '::1' || h === '0.0.0.0' || h === '::' || /^127\./.test(h) || h.endsWith('.localhost');
}

/** LAN URLs, best first: real Wi-Fi/Ethernet, other adapters, virtual adapters, then 169.254.x link-local. */
function lanUrls(port, interfaces = os.networkInterfaces()) {
  const found = [];
  let order = 0;
  for (const [name, addrs] of Object.entries(interfaces)) {
    for (const a of addrs || []) {
      if (a.family !== 'IPv4' && a.family !== 4) continue;
      if (a.internal || /^127\./.test(a.address)) continue;
      let score = REAL.test(name) ? 0 : 1;
      if (VIRTUAL.test(name)) score = 2;
      if (/^169\.254\./.test(a.address)) score = 3;
      found.push({ url: `http://${a.address}:${port}/`, score, order: order++ });
    }
  }
  return found.sort((a, b) => a.score - b.score || a.order - b.order).map((f) => f.url);
}

function withSlash(url) {
  return url.endsWith('/') ? url : `${url}/`;
}

/**
 * The address phones should open (the QR code on /tv), in this order:
 *   1. PUBLIC_URL (a tunnel or hosted deploy)          source "public_url"
 *   2. the address this request came in on, unless it is localhost/127.x/::1   source "request"
 *   3. the best LAN IPv4 address                       source "lan"
 *   4. nothing better: localhost                       source "localhost"
 * `candidates` lists every usable URL in that order.
 */
function joinInfo({ publicUrl = '', hostHeader = '', proto = 'http', port, interfaces } = {}) {
  const ranked = [];
  if (publicUrl) ranked.push(['public_url', withSlash(publicUrl.trim())]);
  if (hostHeader) {
    let hostname = '';
    try {
      hostname = new URL(`http://${hostHeader}`).hostname;
    } catch { /* malformed Host header */ }
    if (hostname && !isLocalHost(hostname)) ranked.push(['request', `${proto === 'https' ? 'https' : 'http'}://${hostHeader}/`]);
  }
  for (const url of lanUrls(port, interfaces)) ranked.push(['lan', url]);
  if (!ranked.length) ranked.push(['localhost', `http://localhost:${port}/`]);
  const candidates = [...new Set(ranked.map(([, url]) => url))];
  return { joinUrl: ranked[0][1], candidates, source: ranked[0][0] };
}

module.exports = { joinInfo, lanUrls, isLocalHost };
