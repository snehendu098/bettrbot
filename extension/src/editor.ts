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

/** Where to float our panels: suggestions under the text, the preview under the composer toolbar. */
export function anchors(editor: Editor) {
  const text = editor.getBoundingClientRect();
  // Walk up to the composer that holds X's toolbar (media/emoji/Post) so the preview never covers it.
  let composer: Element | null = editor;
  let toolbar: Element | null = null;
  for (let i = 0; composer && i < 14 && !toolbar; i++) {
    composer = composer.parentElement;
    toolbar = composer?.querySelector('[data-testid="toolBar"]') ?? null;
  }
  const below = toolbar?.getBoundingClientRect() ?? text;
  const width = Math.max(320, Math.min(composer?.getBoundingClientRect().width ?? text.width, 560));
  return { text, toolbar: below, width };
}
