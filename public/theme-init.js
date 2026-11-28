// Pre-paint theme. Reads the cached preference (written by src/lib/theme.ts)
// and sets data-theme / .dark on <html> before the first frame, so there is no
// flash. Keep the storage key and the logic in sync with src/lib/theme.ts.
;(function () {
  var pref = 'system'
  try {
    var saved = localStorage.getItem('voicetalk.theme')
    if (saved === 'light' || saved === 'dark' || saved === 'system')
      pref = saved
  } catch {}
  var dark =
    pref === 'dark' ||
    (pref === 'system' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches)
  var root = document.documentElement
  root.dataset.theme = dark ? 'dark' : 'light'
  root.classList.toggle('dark', dark)
  // Custom accent (src/lib/accent.ts): same rule, painted before the first frame.
  try {
    var a = JSON.parse(
      localStorage.getItem('voicetalk.accent-resolved') || 'null',
    )
    var hex = /^#[0-9a-f]{6}$/i
    if (
      a &&
      hex.test(a.light) &&
      hex.test(a.dark) &&
      hex.test(a.onLight) &&
      hex.test(a.onDark)
    ) {
      var style = document.createElement('style')
      style.id = 'vt-accent'
      style.textContent =
        'html:root{--accent:' +
        a.light +
        ';--on-accent:' +
        a.onLight +
        '}' +
        'html:root.dark,html:root[data-theme="dark"]{--accent:' +
        a.dark +
        ';--on-accent:' +
        a.onDark +
        '}'
      document.head.appendChild(style)
    }
  } catch {}
})()
