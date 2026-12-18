// The stored theme, before the first paint. React cannot do this: by the time it mounts the page
// has already been drawn in the operating system's theme, and flipping a frame later looks like a
// bug on every single load. Kept to the one thing that has to happen early — the rest is in
// web/src/theme.ts. A file rather than an inline script, so the page's Content-Security-Policy can
// allow its own scripts only (server/src/securityHeaders.ts).
try {
  var saved = localStorage.getItem('qa-pipeline:theme')
  if (saved === 'light' || saved === 'dark') document.documentElement.dataset.theme = saved
} catch {
  // Storage blocked: the page follows the operating system, which is the old behaviour.
}
