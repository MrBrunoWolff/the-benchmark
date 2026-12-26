// Sanitize the downloadable copy only. Studio needs real paths for local inspection.
export function exportJson(report) {
  return JSON.stringify(report, null, 2)
    .replace(/(file:\/\/|(?<![\w/]))\/(?:home|Users)\/[^/"\\\r\n]+(?=\/|["\\\r\n]|$)/g, (_, scheme) => scheme ? 'file:///~' : '~')
    .replace(/[a-z]:[\\/]+Users[\\/]+[^/"\\\r\n]+/gi, '~');
}
