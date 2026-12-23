export const el = (id: string) => document.getElementById(id)!
export const button = (id: string) => el(id) as HTMLButtonElement
export const input = (id: string) => el(id) as HTMLInputElement
export const dialog = (id: string) => el(id) as HTMLDialogElement
export const label = (id: string, text: string) => { el(id).textContent = text }
export const click = (id: string, action: () => void) => { button(id).onclick = action }
export const announce = (text: string) => label('announcement', text)
export const pressed = (id: string, state: boolean) => button(id).setAttribute('aria-pressed', String(state))
export const count = (n: number, noun: string) => n + ' ' + noun + (n === 1 ? '' : 's')
export const size = (n: number) => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MiB' : Math.ceil(n / 1024) + ' KiB'

export function make<K extends keyof HTMLElementTagNameMap>(tag: K, css = '', text = '') {
  const node = document.createElement(tag)
  if (css) node.className = css
  if (text) node.textContent = text
  return node
}

export function symbol(name: string) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('class', 'ico')
  svg.setAttribute('aria-hidden', 'true')
  const use = document.createElementNS(svg.namespaceURI, 'use')
  use.setAttribute('href', '#i-' + name)
  svg.append(use)
  return svg
}

let timer: number
export function toast(message: string) {
  clearTimeout(timer)
  label('toast', message)
  el('toast').hidden = false
  timer = window.setTimeout(() => { el('toast').hidden = true }, 6500)
}
