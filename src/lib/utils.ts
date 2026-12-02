/** Join truthy class names. */
export const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(' ');

/**
 * Copy text from a click handler. On Bilibili the Toy runs in an iframe without clipboard-write and the Toy SDK
 * has no clipboard call, so the async Clipboard API fails there. The older select-and-copy command still works
 * inside the click, so it goes first, before any await. `host`: where the hidden field goes; inside an open dialog
 * pass the dialog, or its focus trap pulls focus back and the selection is lost. false when neither worked.
 */
export async function copyText(text: string, host: HTMLElement = document.body): Promise<boolean> {
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
  host.append(area);
  area.select();
  area.setSelectionRange(0, text.length);
  let copied = false;
  try { copied = document.execCommand('copy'); } catch { /* try the Clipboard API */ } finally { area.remove(); }
  if (copied) return true;
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}
