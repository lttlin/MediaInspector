import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const manifest = {
  version: 1,
  frameCount: 288,
  lastTimeUs: 11958333,
  frames: [
    { frame: 1, timeUs: 0 },
    { frame: 145, timeUs: 6000000 },
    { frame: 288, timeUs: 11958333 },
  ],
}

async function bookmark(page: Page, frame: number) {
  await page.keyboard.press('g')
  const input = page.locator('#jump-frame')
  await input.fill(String(frame))
  await input.press('Enter')
  await expect(page.locator('.counter')).toHaveText(new RegExp(`\\s${frame} / 288$`))
  await expect(page.locator('.mode.precise')).toBeVisible()
  await page.locator('.mark-toggle').click()
  await expect(page.locator(`#mark-list [data-frame="${frame}"] .mark-jump`)).toHaveAttribute(
    'aria-current',
    'true',
  )
}

async function download(page: Page, format: 'json' | 'png') {
  const pending = page.waitForEvent('download')
  await page.locator(format === 'json' ? '.marks-json' : '.marks-export').click()
  const file = await pending
  expect(file.suggestedFilename()).toBe('MediaInspector.bookmarks.' + format)
  return readFile(await file.path())
}

async function selectList(page: Page, buffer: Buffer) {
  const input = page.locator('#manifest-file')
  await input.setInputFiles({
    name: 'MediaInspector.bookmarks.json',
    mimeType: 'application/json',
    buffer,
  })
  // A later selection can have exactly the same filename and contents.
  await expect(input).toHaveValue('')
}

async function expectMiddleFrame(page: Page) {
  await expect(page.locator('#mark-list .mark-jump span')).toHaveText(['#145'])
  await expect(page.locator('#mark-list .mark-jump')).toHaveAttribute('aria-current', 'true')
  await expect(page.locator('video')).toHaveJSProperty('currentTime', 6)
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.mode.precise')).toBeVisible()
  await expect(page.locator('.marks-import')).toBeEnabled()
})

test('mouse-opened clear dialog restores focus to the surviving bookmark control', async ({ page }) => {
  await bookmark(page, 145)
  const clear = page.locator('.marks-clear')
  await clear.click()
  await page.keyboard.press('Escape')
  await expect(clear).toBeFocused()
  await clear.click()
  await page.locator('.marks-cancel').click()
  await expect(clear).toBeFocused()
  await expectMiddleFrame(page)
  await clear.click()
  await page.locator('.marks-confirm').click()
  await expect(clear).toHaveCount(0)
  await expect(page.locator('.mark-toggle')).toBeFocused()
})

test('bookmark JSON round-trip restores only missing frames and preserves the PNG pictures', async ({
  page,
}) => {
  for (const frame of [288, 1, 145]) await bookmark(page, frame)
  const labels = page.locator('#mark-list .mark-jump span')
  await expect(labels).toHaveText(['#1', '#145', '#288'])
  const before = await download(page, 'png')
  const json = await download(page, 'json')
  expect(JSON.parse(json.toString('utf8'))).toEqual(manifest)
  for (const frame of [1, 288]) {
    await page.locator(`#mark-list [data-frame="${frame}"] .mark-remove`).click()
  }
  await expectMiddleFrame(page)
  await page.locator('.marks-import').click()
  await selectList(page, json)
  const preview = page.locator('.manifest-preview')
  await expect(preview.locator('[data-existing="true"] b')).toHaveText(['#145'])
  await expect(preview.locator('[data-existing="false"] b')).toHaveText(['#1', '#288'])
  await expectMiddleFrame(page)
  await page.locator('.manifest-confirm').click()
  await expect(page.locator('.manifest-dialog')).toBeHidden({ timeout: 12000 })
  await expect(labels).toHaveText(['#1', '#145', '#288'])
  await expect(page.locator('#mark-list [aria-current="true"] span')).toHaveText('#145')
  await expect(page.locator('video')).toHaveJSProperty('currentTime', 6)
  expect((await download(page, 'json')).equals(json)).toBe(true)
  const after = await download(page, 'png')
  expect([after.readUInt32BE(16), after.readUInt32BE(20)]).toEqual([640, 424])

  // Compare decoded pixels, independent of PNG encoding. Exclude the caption
  // rows when checking for three distinct pictures, so blank tiles cannot pass.
  const result = await page.evaluate(
    async (images) => {
      const canvas = document.createElement('canvas')
      canvas.width = 640
      canvas.height = 424
      const ctx = canvas.getContext('2d')!
      const sheets = []
      for (const encoded of images) {
        const image = new Image()
        image.src = 'data:image/png;base64,' + encoded
        await image.decode()
        ctx.clearRect(0, 0, 640, 424)
        ctx.drawImage(image, 0, 0)
        sheets.push(ctx.getImageData(0, 0, 640, 424).data)
      }
      const [a, b] = sheets
      const tiles = [
        [0, 0],
        [320, 0],
        [0, 212],
      ].map(([x, y]) => ctx.getImageData(x, y, 320, 180).data)
      return {
        same: a.every((value, i) => value === b[i]),
        distinct: tiles.every((tile, i) =>
          tiles.slice(0, i).every((other) => tile.some((v, j) => v !== other[j])),
        ),
      }
    },
    [before.toString('base64'), after.toString('base64')],
  )
  expect(result).toEqual({ same: true, distinct: true })
})

test('same-name reselection invalidates stale previews and cancel preserves the current selection', async ({
  page,
}) => {
  await bookmark(page, 145)
  const original = await download(page, 'json')
  const valid = Buffer.from(JSON.stringify(manifest))
  const open = page.locator('.marks-import')
  const confirm = page.locator('.manifest-confirm')
  const rows = page.locator('.manifest-preview li b')
  const error = page.locator('.manifest-dialog [role="alert"]')
  await open.click()
  await selectList(page, valid)
  await expect(rows).toHaveText(['#1', '#145', '#288'])
  await expect(confirm).toBeEnabled()
  await selectList(page, Buffer.from('{'))
  await expect(error).toBeVisible()
  await expect(rows).toHaveCount(0)
  await expect(confirm).toBeDisabled()
  await expectMiddleFrame(page)
  await selectList(page, original)
  await expect(rows).toHaveText(['#145'])
  await expect(error).toBeHidden()
  await expect(confirm).toBeDisabled()
  const mismatch = { ...manifest, frames: [{ frame: 1, timeUs: 1 }] }
  await selectList(page, Buffer.from(JSON.stringify(mismatch)))
  await expect(error).toBeVisible()
  await expect(confirm).toBeDisabled()
  await expectMiddleFrame(page)
  await selectList(page, valid)
  await expect(rows).toHaveText(['#1', '#145', '#288'])
  await expect(confirm).toBeEnabled()
  await page.keyboard.press('Escape')
  await expect(open).toBeFocused()
  await expectMiddleFrame(page)
  expect((await download(page, 'json')).equals(original)).toBe(true)
})
