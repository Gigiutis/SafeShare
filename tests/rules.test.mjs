import test from 'node:test'
import assert from 'node:assert/strict'
import { clip, History, limits } from '../src/model.ts'
import { inspectText, rules } from '../src/rules.ts'

function sheet(...tokens) {
  return { canvas: { width: 2000, height: 500 }, lines: [
    tokens.map((text, i) => ({ text, box: { x: i * 120, y: 50, w: 100, h: 20 } })),
  ] }
}

test('outward rounding, reverse drags and edge clipping', () => {
  assert.deepEqual(clip({ x: 9.2, y: 22.7, w: -8.4, h: -25 }, 12, 19), { x: 0, y: 0, w: 10, h: 19 })
  assert.equal(clip({ x: 100, y: 10, w: 10, h: 10 }, 12, 12), null)
  assert.equal(clip({ x: Number.NaN, y: 0, w: 2, h: 2 }, 12, 12), null)
})

test('word groups use the union of the full OCR boxes and padding', () => {
  const [hit] = inspectText(sheet('Call', '+1', '(202)', '555-0152', 'today'), 2)
  assert.equal(hit.label, 'Phone number')
  assert.equal(hit.page, 2)
  assert.deepEqual(hit.box, { x: 117, y: 47, w: 346, h: 26 })
})

test('standard examples for each rule', () => {
  for (const [text, category] of [
    ['test+tag@example.org','Email address'], ['4111 1111 1111 1111','Payment card'],
    ['192.0.2.1','IP address'], ['123-45-6789','US Social Security number'],
    ['+1 202 555 0100','Phone number'],
  ]) assert.equal(inspectText(sheet(text), 0)[0]?.label, category)
  assert.ok(rules.every(rule => rule.match.global))
})

test('invalid cards and IP addresses are not labeled as those types', () => {
  assert.ok(!inspectText(sheet('4111 1111 1111 1112'),0).some(f => f.label === 'Payment card'))
  assert.ok(!inspectText(sheet('256.0.0.2'),0).some(f => f.label === 'IP address'))
})

test('custom search is literal, case insensitive and covers complete runs', () => {
  const page = sheet('Avery', 'Brooks', 'Unit [4].')
  assert.equal(inspectText(page, 0, 'avery brooks')[0].value, 'Avery Brooks')
  assert.equal(inspectText(page, 0, '[4].')[0].box.w, 106)
  assert.equal(inspectText(page, 0, '.*').length, 0)
})

test('findings are bounded and geometry is unique across pages', () => {
  const page = sheet('demo@example.org')
  page.lines = Array.from({ length: 150 }, (_, i) => [{ text: 'demo@example.org', box: { x: i * 4, y: 4, w: 12, h: 4 } }])
  assert.equal(inspectText(page, 0).length, limits.findings)
  assert.notEqual(inspectText(page, 0)[0].id, inspectText(page, 1)[0].id)
})

test('undo works across pages and new edits discard redo history', () => {
  const edits = new History()
  const a = { id: 'a', page: 0 }, b = { id: 'b', page: 1 }
  edits.toggle(a); edits.toggle(b); edits.toggle(a)
  assert.deepEqual(edits.masks, [b])
  edits.move(false)
  assert.deepEqual(edits.masks, [a,b])
  edits.move(true)
  assert.deepEqual(edits.masks, [b])
  edits.move(false); edits.toggle(b); edits.move(true)
  assert.deepEqual(edits.masks, [a])
})
