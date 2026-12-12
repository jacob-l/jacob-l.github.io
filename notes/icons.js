// Shared 24 × 24 strokes for controls and status indicators.
const paths = {
  gear: '<circle cx="12" cy="12" r="3.3"/><path d="M10.4 2h3.2l.6 2.4 1.6.7 2.2-1.3 2.2 2.2-1.3 2.2.7 1.6 2.4.6v3.2l-2.4.6-.7 1.6 1.3 2.2-2.2 2.2-2.2-1.3-1.6.7-.6 2.4h-3.2l-.6-2.4-1.6-.7L6 20.2 3.8 18l1.3-2.2-.7-1.6-2.4-.6v-3.2l2.4-.6.7-1.6L3.8 6 6 3.8l2.2 1.3 1.6-.7Z"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  back: '<path d="m15 5-7 7 7 7"/>',
  search: '<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/>',
  paste: '<rect x="8" y="2" width="8" height="5" rx="2"/><path d="M8 4.5H6a2 2 0 0 0-2 2V20a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6.5a2 2 0 0 0-2-2h-2M8 12h8m-8 4h5"/>',
  append: '<path d="M4 4h16M4 9h11m-3 4v8m-4-4 4 4 4-4"/>',
  select: '<path d="M7 3H5a2 2 0 0 0-2 2v2m0 10v2a2 2 0 0 0 2 2h2m10 0h2a2 2 0 0 0 2-2v-2m0-10V5a2 2 0 0 0-2-2h-2M11 3h2M3 11v2m18-2v2m-10 8h2M8 10V8h8v2m-4-2v8m-2 0h4"/>',
  copy: '<rect x="8" y="8" width="13" height="14" rx="3"/><path d="M16 5a3 3 0 0 0-3-3H6a3 3 0 0 0-3 3v8a3 3 0 0 0 2 3"/>',
  clear: '<path d="M9 20 3 14a2 2 0 0 1 0-3l8-8a2 2 0 0 1 3 0l7 7a2 2 0 0 1 0 3l-7 7H9ZM7 7l10 10m-5 3h10"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 14q0 2 2 2h8q2 0 2-2l1-14M10 10v8m4-8v8"/>',
  pin: '<path d="m14 3 7 7-2.5 1-4 4-.5 5L4 10l5-.5 4-4L14 3ZM9 15l-6 6"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  share: '<path d="M12 15V2M7 7l5-5 5 5M7 10H4v12h16V10h-3"/>'
}

export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  svg.classList.add('icon')
  svg.innerHTML = paths[name]
  return svg
}

for (const el of document.querySelectorAll('[data-icon]')) {
  el.prepend(icon(el.dataset.icon))
  if (el.hasAttribute('aria-label')) el.title = el.getAttribute('aria-label')
}
