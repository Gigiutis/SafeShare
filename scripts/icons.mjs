const icons = {
  folder: '<path d="M3 7V5a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v1M3 18V7m0 12 2-8a2 2 0 0 1 2-1h14a1 1 0 0 1 1 1l-2 8a2 2 0 0 1-2 1H5a2 2 0 0 1-2-1Z"/>',
  help: '<circle cx="12" cy="12" r="9.4"/><path d="M9.3 9a2.8 2.8 0 1 1 4.1 2.5c-.9.5-1.4 1-1.4 2.1m0 3.1v.1"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2.4"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>',
  shield: '<path d="M12 2 4 5.5V11q0 7 8 11 8-4 8-11V5.5Z"/><path d="m8.6 11.5 2.4 2.4 4.5-4.7"/>',
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  left: '<path d="m15 6-6 6 6 6"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  back: '<path d="M20 12H4m6-6-6 6 6 6"/>',
  down: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v3q0 2 2 2h12q2 0 2-2v-3"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  check: '<path d="m4 13 5 5L20 6"/>',
  minus: '<path d="M5 12h14"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  undo: '<path d="m8 4-5 5 5 5M3 9h11a6 6 0 1 1 0 12h-3"/>',
  redo: '<path d="m16 4 5 5-5 5m5-5H10a6 6 0 1 0 0 12h3"/>',
  fit: '<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/><rect x="8" y="9" width="8" height="6" rx="1"/>',
  hand: '<path d="M7 13V6a1.6 1.6 0 0 1 3.2 0V3.8a1.6 1.6 0 0 1 3.2 0v2a1.6 1.6 0 0 1 3.2 0v2.1a1.6 1.6 0 0 1 3.2 0V14c0 5-3 8-7 8-3 0-5-1-7-4l-3-5q-.5-3 2-2Zm3.2-7v5m3.2-5v5m3.2-3v4"/>',
  text: '<path d="M5 8V4h14v4M12 4v16m-4 0h8"/>',
  box: '<rect x="4" y="6" width="16" height="12" rx="1" stroke-dasharray="3 3"/><rect x="7.5" y="10" width="9" height="4" stroke="none" fill="currentColor"/>',
  sliders: '<path d="M3 7h3m4 0h11M3 17h11m4 0h3"/><circle cx="8" cy="7" r="2"/><circle cx="16" cy="17" r="2"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.8"/><path d="m16 16 5 5"/>',
  scan: '<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5M2 12h20"/>',
  eye: '<path d="M2 12q10-16 20 0-10 16-20 0Z"/><circle cx="12" cy="12" r="3"/>',
  info: '<circle cx="12" cy="12" r="9.4"/><path d="M12 11v5m0-9v.2"/>',
  photo: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="15" cy="9" r="1.6"/><path d="m3 16 5-5 8.5 9m-3-3 3-3 4 4"/>',
  doc: '<path d="M6 2h8l5 5v13q0 2-2 2H6q-2 0-2-2V4q0-2 2-2Zm7 0v6h6M8 12h7m-7 4h5"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7"/>',
}
export const symbols = Object.entries(icons).map(([name,paths]) =>
  '<symbol id="i-' + name + '" viewBox="0 0 24 24">' + paths + '</symbol>').join('')
export function icon(name) {
  if (!icons[name]) throw new Error('Unknown icon ' + name)
  return '<svg class="ico" aria-hidden="true"><use href="#i-' + name + '"/></svg>'
}
