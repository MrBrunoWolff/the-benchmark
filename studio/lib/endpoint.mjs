// Studio is deliberately local-only. No remote providers, bearer keys, or URL redirects.
export function localEndpoint(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('Enter a local HTTP endpoint'); }
  if (!['http:', 'https:'].includes(url.protocol) || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.username || url.password || url.search || url.hash || !['', '/', '/v1', '/v1/'].includes(url.pathname)) {
    throw new Error('Use localhost or a loopback IP, with an optional /v1 path');
  }
  url.pathname = '';
  return url.origin;
}
