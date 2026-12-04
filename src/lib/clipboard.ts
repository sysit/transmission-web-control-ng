/**
 * Copy text to the clipboard. Must run inside a user gesture (click handler).
 *
 * navigator.clipboard only exists in secure contexts (HTTPS / localhost).
 * Transmission WebUIs are almost always plain HTTP on a LAN address, where it
 * is `undefined` — so fall back to the textarea + execCommand path the old
 * EasyUI UI used. Without the fallback every "copy" action failed on HTTP.
 */
export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    // insecure context (clipboard API missing) or permission denied → legacy path
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  // Off-screen but focusable and selectable — display:none cannot be copied.
  ta.style.position = 'fixed';
  ta.style.top = '0';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  try {
    ta.select();
    if (!document.execCommand('copy')) throw new Error('execCommand("copy") returned false');
  } finally {
    ta.remove();
  }
}
