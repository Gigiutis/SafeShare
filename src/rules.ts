import { clip, limits } from './model.ts'
import type { Mask, Sheet, Word } from './model.ts'

export type Rule = {
  label: string
  match: RegExp
  accept?: (value: string) => boolean
}

function possibleCard(value: string) {
  const digits = value.replace(/\D/g, '')
  if (/^(\d)\1+$/.test(digits)) return false
  let sum = 0
  for (const [i, n] of [...digits].reverse().entries()) {
    const d = Number(n) * (i % 2 ? 2 : 1)
    sum += d > 9 ? d - 9 : d
  }
  return sum % 10 === 0
}

// Rules are hints, never a safe-to-share verdict. See CONTRIBUTING.md.
export const rules: Rule[] = [
  { label: 'Email address', match: /[\w.+%-]{1,100}@[\w.-]{1,120}\.[a-z]{2,24}\b/gi },
  { label: 'Payment card', match: /\b(?:\d[ -]?){12,18}\d\b/g, accept: possibleCard },
  { label: 'US Social Security number', match: /\b\d{3}-\d{2}-\d{4}\b/g },
  { label: 'IP address', match: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g,
    accept: value => value.split('.').every(n => +n <= 255) },
  { label: 'Phone number', match: /(?:\+?\d{1,3}[-. ]?)?(?:\(\d{2,4}\)|\d{2,4})[-. ]?\d{2,4}[-. ]?\d{3,4}\b/g,
    accept: value => value.replace(/\D/g, '').length >= 9 },
]

export type Finding = Mask & { value: string }

export function wordBox(words: Word[], width: number, height: number) {
  const left = Math.min(...words.map(w => w.box.x))
  const top = Math.min(...words.map(w => w.box.y))
  const right = Math.max(...words.map(w => w.box.x + w.box.w))
  const bottom = Math.max(...words.map(w => w.box.y + w.box.h))
  const pad = Math.max(3, Math.ceil((bottom - top) * .14))
  return clip({ x: left, y: top, w: right - left, h: bottom - top }, width, height, pad)
}

export function inspectText(sheet: Sheet, page: number, query = '') {
  const findings: Finding[] = []
  const seen = new Set<string>()
  const custom = query.trim().slice(0, 120)
  const active: Rule[] = custom ? [{
    label: 'Search result', match: new RegExp(custom.replace(/[.*+?^{}()|[\]\\]/g, '\\$&'), 'gi'),
  }] : rules
  const { width, height } = sheet.canvas
  for (const line of sheet.lines) {
    let text = ''
    const spans = []
    for (const word of line) {
      const str = word.text.trim()
      if (!str) continue
      if (text) text += ' '
      const start = text.length
      text += str
      spans.push({ word, start, end: text.length })
      if (text.length > 4000) break
    }
    const taken: number[][] = []
    for (const rule of active) {
      for (const match of text.matchAll(rule.match)) {
        const value = match[0], start = match.index, end = start + value.length
        if (!value || (rule.accept && !rule.accept(value))) continue
        if (taken.some(([a,b]) => start < b && end > a)) continue
        taken.push([start, end])
        const words = spans.filter(s => s.start < end && s.end > start).map(s => s.word)
        if (!words.length) continue
        const box = wordBox(words, width, height)
        if (!box) continue
        const id = 'text-' + [page, box.x, box.y, box.w, box.h].join('-')
        if (seen.has(id)) continue
        seen.add(id)
        findings.push({ id, label: rule.label, box, page, value })
        if (findings.length === limits.findings) return findings
      }
    }
  }
  return findings
}
