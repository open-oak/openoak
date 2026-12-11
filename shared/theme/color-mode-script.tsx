// Set the resolved mode before the first paint. The app owns the storage key.
export function ColorModeScript({ storageKey, nonce }: { storageKey: string; nonce?: string }) {
  const key = JSON.stringify(storageKey).replaceAll("<", "\\u003c");
  const script = `(function(){
    var mode;
    try { mode = localStorage.getItem(${key}); } catch {}
    var dark = mode === 'dark' || (mode !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.add(dark ? 'dark' : 'light');
  })();`;

  return <script nonce={nonce} dangerouslySetInnerHTML={{ __html: script }} />;
}
