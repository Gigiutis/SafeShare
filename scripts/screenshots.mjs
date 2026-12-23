import { chromium } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

// Capture only the two bundled synthetic examples.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
try {
  const page = await browser.newPage({ viewport: { width: 1350, height: 862 }, offline: true })
  const shot = async name => {
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: 'docs/' + name + '.png', animations: 'disabled' })
  }
  await page.goto(pathToFileURL(resolve('artifacts/SafeShare.html')).href)
  await shot('start')
  await page.locator('#sample-image').click()
  await page.getByText('avery@example.com').waitFor()
  const r = await page.locator('#surface').boundingBox()
  await page.mouse.move(r.x + r.width * .51, r.y + r.height * .658)
  await page.mouse.down()
  await page.mouse.move(r.x + r.width * .76, r.y + r.height * .735)
  await page.mouse.up()
  await page.getByRole('button', { name: 'Cover Phone number', exact: true }).click()
  await page.getByText('avery@example.com').hover()
  await shot('review')
  await page.locator('#close-file').click()
  await page.locator('#clear').click()
  await page.locator('#sample-pdf').click()
  await page.getByRole('button', { name: 'Cover Email address', exact: true }).click()
  await page.locator('#tab-meta').click()
  await page.mouse.move(10, 10)
  await shot('metadata')
  await page.locator('#preview').click()
  await page.waitForSelector('#approved:enabled')
  await page.mouse.move(10, 10)
  await shot('preview')
} finally {
  await browser.close()
}
