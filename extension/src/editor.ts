// Reading and writing X's compose box: a <textarea> today, a contenteditable in older builds.

const EDITOR = 'textarea, [contenteditable="true"]';

export type Editor = HTMLTextAreaElement | HTMLElement;

export const editorOf = (node: EventTarget | Node | null | undefined): Editor | null =>
  node instanceof Element ? node.closest<HTMLElement>(EDITOR) : node instanceof Node ? editorOf(node.parentElement) : null;

/** Text before the caret (null when there's a selection) and the whole text. */
export function readEditor(editor: Editor): { before: string; full: string } | null {
  if (editor instanceof HTMLTextAreaElement) {
    if (editor.selectionStart !== editor.selectionEnd) return null;
    return { before: editor.value.slice(0, editor.selectionStart), full: editor.value };
  }
  const sel = getSelection();
  if (!sel?.rangeCount || !sel.isCollapsed || !editor.contains(sel.anchorNode)) return null;
  const r = document.createRange();
  r.selectNodeContents(editor);
  r.setEnd(sel.anchorNode!, sel.anchorOffset);
  return { before: r.toString(), full: editor.textContent ?? "" };
}

/** Map character offsets (Range.toString space) to a DOM range over text nodes. */
function rangeAt(editor: HTMLElement, start: number, end: number): Range | null {
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
  const r = document.createRange();
  let pos = 0;
  let startSet = false;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const len = n.textContent?.length ?? 0;
    if (!startSet && start <= pos + len) {
      r.setStart(n, start - pos);
      startSet = true;
    }
    if (startSet && end <= pos + len) {
      r.setEnd(n, end - pos);
      return r;
    }
    pos += len;
  }
  return null;
}

/**
 * Replace [start, end) with `text` the way typing would: execCommand("insertText") fires real
 * beforeinput/input events, so X's React state keeps the new value.
 */
export function replaceText(editor: Editor, start: number, end: number, text: string) {
  editor.focus();
  if (editor instanceof HTMLTextAreaElement) {
    editor.setSelectionRange(start, end);
    if (!document.execCommand("insertText", false, text)) {
      editor.setRangeText(text, start, end, "end");
      editor.dispatchEvent(new Event("input", { bubbles: true }));
    }
    return;
  }
  const r = rangeAt(editor, start, end);
  if (!r) return;
  const sel = getSelection()!;
  sel.removeAllRanges();
  sel.addRange(r);
  document.execCommand("insertText", false, text);
}

// X's composer chrome: the toolbar row (media/emoji/…) and the Post / Reply button.
const CHROME = '[data-testid="toolBar"], [data-testid="tweetButtonInline"], [data-testid="tweetButton"]';

/**
 * Where to float our panels so they never cover the composer's toolbar or Post button: `floor` is
 * the bottom of the composer's chrome, `top` its top edge (to flip above when there's no room below).
 */
export function anchors(editor: Editor) {
  const text = editor.getBoundingClientRect();
  // The nearest ancestor holding the chrome is this composer (inline, modal or reply); no depth cap.
  let composer: Element | null = editor.parentElement;
  while (composer && composer !== document.body && !composer.querySelector(CHROME)) composer = composer.parentElement;
  const found = composer && composer !== document.body ? composer : null;
  const chrome = found ? [...found.querySelectorAll(CHROME)].map((el) => el.getBoundingClientRect()) : [];
  // ponytail: no chrome found (X renamed test ids) → assume one toolbar row (~56px) under the text.
  const floor = chrome.length ? Math.max(text.bottom, ...chrome.map((r) => r.bottom)) : text.bottom + 56;
  const box = found?.getBoundingClientRect();
  const width = Math.max(320, Math.min(box?.width ?? text.width, 560));
  return { text, floor, top: Math.min(text.top, box?.top ?? text.top), left: box?.left ?? text.left, width };
}
