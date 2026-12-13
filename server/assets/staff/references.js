// Compact only an exact active-temple prefix followed by a series and sequence.
// A plain registry code, free-form path or another temple's number stays intact.
const record = /(?<![\p{L}\p{N}_./-])([A-Z0-9][A-Z0-9_-]*)\/([A-Z][A-Z0-9_-]*\/\d+(?:\/[A-Za-z0-9_-]+)*)(?![\p{L}\p{N}_-])/gu;
const short = /^[A-Z][A-Z0-9_-]*\/\d+(?:\/[A-Za-z0-9_-]+)*$/;

export function compact(text, code) {
  if (!code || !text.includes(code + '/')) return text;
  return text.replace(record, (full, prefix, local) => prefix === code ? local : full);
}

export function expand(value, code) {
  return code && short.test(value) ? code + '/' + value : value;
}

export function mixed(text, code) {
  return [...text.matchAll(record)].some(([,prefix]) => prefix !== code && /^(?:TR-|[A-Z]{2,3}-TM\d+)/.test(prefix));
}

const exclude = 'script,style,noscript,title,textarea,svg,pre,[contenteditable],[data-full-reference],[data-print-ticket],.ticket-content,.qr-token,[data-keep-references],.palette';

function render(node, code) {
  const text = node.data;
  if (!text.includes(code + '/')) return;
  const parent = node.parentElement;
  if (!parent || parent.closest(exclude) || mixed(text, code)) return;
  if (parent.tagName === 'OPTION') {
    // Changing option text would also change its value when value is implicit.
    if (!parent.hasAttribute('label')) {
      const label = compact(text, code);
      if (label !== text) parent.label = label;
    }
    return;
  }
  const fragment = document.createDocumentFragment();
  let start = 0;
  for (const match of text.matchAll(record)) {
    const [full, prefix, local] = match;
    if (prefix !== code) continue;
    const ref = document.createElement('span');
    ref.dataset.fullReference = full;
    ref.title = full;
    const leading = document.createElement('span');
    leading.className = 'record-prefix';
    leading.textContent = prefix + '/';
    ref.append(leading,local);
    fragment.append(text.slice(start,match.index),ref);
    start = match.index + full.length;
  }
  if (start) {
    fragment.append(text.slice(start));
    node.replaceWith(fragment);
  }
}

export function installReferences() {
  const code = document.querySelector('meta[name="temple-registry-code"]')?.content;
  if (!code || document.body.dataset.workspace !== 'temple') return;
  const root = document.body;
  const scan = target => {
    if (!root.contains(target)) return;
    const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
    const pending = [];
    if (target.nodeType === Node.TEXT_NODE) pending.push(target);
    while (walker.nextNode()) if (walker.currentNode.data.includes(code + '/')) pending.push(walker.currentNode);
    const groups = new Map();
    for (const node of pending) {
      const group = node.parentElement?.closest('table,select,ul,ol,dl');
      // There may be no whitespace between adjacent cells in textContent.
      if (group && !groups.has(group)) {
        const cells = group.querySelectorAll('td,th,option,li,dt,dd');
        groups.set(group, [...cells].some(cell => mixed(cell.textContent,code)));
      }
      if (!groups.get(group)) render(node,code);
    }
  };
  document.title = compact(document.title, code);
  scan(root);
  // The same shell serves full-page requests, fetched drawers, notices and live work lists.
  new MutationObserver(changes => {
    const pending = new Set();
    for (const change of changes) {
      if (change.type === 'characterData') pending.add(change.target);
      else for (const node of change.addedNodes) {
        if (node.nodeType === Node.TEXT_NODE || node.nodeType === Node.ELEMENT_NODE) pending.add(node);
      }
    }
    for (const node of pending) {
      if (node.parentElement?.closest('[data-full-reference]') || node.hasAttribute?.('data-full-reference')) continue;
      scan(node);
    }
  }).observe(root, { childList: true, characterData: true, subtree: true });

  // Copying a single displayed reference supplies its unambiguous, full number.
  document.addEventListener('copy', event => {
    if (event.defaultPrevented || event.target.closest?.('input,textarea,[contenteditable]')) return;
    const selection = document.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed || !event.clipboardData) return;
    const ref = selection.anchorNode?.parentElement?.closest('[data-full-reference]');
    if (!ref || !ref.contains(selection.focusNode)) return;
    const full = ref.dataset.fullReference;
    if (selection.toString().trim() !== compact(full,code)) return;
    event.clipboardData.setData('text/plain', full);
    event.preventDefault();
  });
}
