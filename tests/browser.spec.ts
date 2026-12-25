import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { createCanvas } from '@napi-rs/canvas'
import { silentWave } from './fixtures.ts'
import { locales, type Lang } from '../src/i18n.ts'

const sample = 'public/samples/Ember-Lake.mp4'
const photo = 'public/samples/Ember-Lake.jpg'
const input = (page: Page) => page.locator('input[type=file]')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const jumpToggle = (page: Page) => page.getByRole('button', { name: /^Go to(?: G)?$/ })
const langSelect = (page: Page) => page.locator('.lang select')
const txt = (page: Page) => page.locator('body').innerText()
async function report(page: Page) {
  const pending = page.waitForEvent('download')
  await page.locator('.export').click()
  const file = await pending
  expect(file.suggestedFilename()).toMatch(/\.report\.json$/)
  const data = JSON.parse(await readFile(await file.path(), 'utf8'))
  if (data.redacted) expect(file.suggestedFilename()).toBe('MediaInspector.report.json')
  return data
}
async function start(page: Page) {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ember-Lake.mp4')
}
async function layout(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(
    await page.evaluate(() =>
      Array.from(
        document.querySelectorAll(
          '.tabs,.transport,.playerfoot,.jump,.jump form,.titlebar,header .wrap,.sheet-dialog,.sheet-fields,.sheet-preview ol,.sheet-actions',
        ),
      )
        .filter((e) => e.scrollWidth > e.clientWidth + 1)
        .map((e) => e.className),
    ),
  ).toEqual([])
}

for (const [preferences, fallback, expected] of [
  [['fr-CA', 'zh-Hant-MO', 'en-GB'], 'zh-CN', 'zh-Hant'],
  [['zh-SG'], 'en', 'zh-Hans'],
  [['ja-JP', 'en'], 'es', 'ja'],
  [['ko-KR'], 'en', 'ko'],
  [['pt-PT', 'es-419'], 'en', 'es'],
  [['de-DE', 'it'], 'fr', 'en'],
  [[], 'zh-TW', 'zh-Hant'],
] as [string[], string, Lang][]) {
  test('browser matching ' + preferences.join(',') + ' → ' + expected, async ({ page }) => {
    await page.addInitScript(
      ({ preferences, fallback }) => {
        Object.defineProperty(navigator, 'languages', { value: preferences })
        Object.defineProperty(navigator, 'language', { value: fallback })
      },
      { preferences, fallback },
    )
    await start(page)
    await expect(page.locator('html')).toHaveAttribute('lang', expected)
    await expect(langSelect(page)).toHaveValue('auto')
    await expect(button(page, locales[expected].open)).toBeVisible()
    expect(await page.evaluate(() => localStorage.length)).toBe(0)
  })
}

test('jump button name follows the visible shortcut across viewport and color scheme changes', async ({
  page,
}) => {
  await start(page)
  const toggle = page.locator('.jump-toggle')
  await expect(toggle).toHaveAttribute('aria-keyshortcuts', 'G Shift+G')
  await expect(toggle).toHaveAttribute('title', locales.en.jumpKeys)
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    for (const width of [1334, 640, 641, 375]) {
      await page.setViewportSize({ width, height: 844 })
      await expect(toggle.locator('kbd')).toBeVisible({ visible: width > 640 })
      await expect(toggle).toHaveAccessibleName(width > 640 ? 'Go to G' : 'Go to')
    }
  }
  await page.keyboard.press('g')
  await expect(page.getByRole('textbox', { name: 'Frame number' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(toggle).toBeFocused()
})

test('six languages preserve current frame, playback speed, selected tab and fit small screens', async ({
  page,
}) => {
  await start(page)
  await button(page, 'Next frame').click()
  await expect(page.locator('.mode.precise')).toBeVisible()
  await page.locator('.speed select').selectOption('0.5')
  await button(page, 'Metadata').click()
  await jumpToggle(page).click()
  await page.getByLabel('Frame number').fill('289')
  await page.getByLabel('Frame number').press('Enter')
  for (const [id, strings] of Object.entries(locales)) {
    await langSelect(page).selectOption(id)
    await expect(page.locator('html')).toHaveAttribute('lang', id)
    await expect(page.locator('.counter')).toContainText(strings.frame + ' 2')
    await expect(page.locator('.speed select')).toHaveValue('0.5')
    await expect(button(page, strings.metadata)).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.mode')).toHaveText(strings.precise)
    await expect(button(page, strings.sheet)).toBeEnabled()
    await expect(page.getByLabel(strings.jumpFrame, { exact: true })).toHaveValue('289')
    await expect(page.getByLabel(strings.jumpTime, { exact: true })).toBeVisible()
    await expect(page.getByRole('alert')).toHaveText(strings.jumpFrameRange.replace('{max}', '288'))
    await expect(button(page, strings.jumpToTime)).toBeVisible()
    await expect(button(page, strings.jumpToFrame)).toBeVisible()
    for (const width of [320, 375, 520, 930, 1400]) {
      await page.setViewportSize({ width, height: 800 })
      await expect(page.locator('.jump-toggle')).toHaveAccessibleName(
        width > 640 ? strings.jump + ' G' : strings.jump,
      )
      await layout(page)
    }
    await page.setViewportSize({ width: 320, height: 640 })
    await button(page, strings.help).click()
    await expect(page.getByRole('dialog')).toContainText(strings.privacyInfo)
    await expect(page.getByRole('dialog')).toContainText(strings.jumpKeys)
    await layout(page)
    await page.keyboard.press('Escape')
  }
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('lang', 'es')
  await expect(button(page, 'Abrir archivo')).toBeVisible()
  await langSelect(page).selectOption('auto')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  expect(await page.evaluate(() => localStorage.getItem('mediainspector.language'))).toBeNull()
})

test('timeline, playback, real frame export, metadata and JSON download', async ({ page }) => {
  await start(page)
  await expect(page.locator('.mode.precise')).toBeVisible()
  await expect(page.locator('aside')).toContainText('H.264 / AVC')
  await expect(page.locator('aside')).toContainText('1600 × 900')
  await button(page, 'Play').click()
  await expect(page.locator('.mode.approximate')).toBeVisible()
  await expect
    .poll(() => page.locator('video').evaluate((v) => (v as HTMLVideoElement).currentTime))
    .toBeGreaterThan(0.2)
  await button(page, 'Pause').click()
  await expect(page.locator('.mode.precise')).toBeVisible()
  const target = page.getByRole('slider', { name: 'Timeline' })
  const rect = (await target.boundingBox())!
  await page.mouse.click(rect.x + rect.width * 0.5, rect.y + rect.height * 0.5)
  await expect(page.locator('.mode.precise')).toBeVisible()
  await expect(page.locator('.clock')).toContainText(/00:0[56]/)
  await button(page, 'Next frame').click()
  await expect(page.locator('.mode.precise')).toBeVisible()
  const json = await report(page)
  expect(json.position.mode).toBe('precise')
  expect(json.position.frame).toBe(Math.round(json.position.seconds * 24) + 1)
  expect(json.position.frame).toBeGreaterThan(140)
  expect(json.groups[0].fields.find((f: { id: string }) => f.id === 'duration').value).toBe(12)
  await button(page, 'Metadata').click()
  await expect(page.locator('.metabody')).toContainText('MediaInspector contributors')
  await button(page, 'JSON').click()
  expect(JSON.parse(await page.locator('pre').innerText())).toEqual(json)
  const pending = page.waitForEvent('download')
  await button(page, 'Save frame').click()
  const file = await pending
  expect(file.suggestedFilename()).toMatch(/^MediaInspector-precise-\d+ms\.png$/)
  const png = await readFile(await file.path())
  expect(png.toString('ascii', 1, 4)).toBe('PNG')
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1600, 900])
})

test('contact sheet exports 12 distinct frames offline without moving the playhead', async ({
  page,
  context,
}) => {
  await start(page)
  await button(page, 'Next frame').click()
  await expect(page.locator('.mode.precise')).toBeVisible()
  const position = await page.locator('.clock').innerText()
  await context.setOffline(true)
  await button(page, 'Contact sheet').click()
  await expect(page.locator('#sheet-start')).toHaveValue('1')
  await expect(page.locator('#sheet-end')).toHaveValue('288')
  await expect(page.locator('.sheet-preview b')).toHaveText([
    '#1',
    '#27',
    '#53',
    '#79',
    '#105',
    '#131',
    '#158',
    '#184',
    '#210',
    '#236',
    '#262',
    '#288',
  ])
  const pending = page.waitForEvent('download', { timeout: 12000 })
  await button(page, 'Download PNG').click()
  const file = await pending
  expect(file.suggestedFilename()).toBe('MediaInspector.contact-sheet.png')
  const png = await readFile(await file.path())
  expect(png.toString('ascii', 1, 4)).toBe('PNG')
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1280, 636])
  expect(png.includes('Ember-Lake')).toBe(false)
  const tiles = await page.evaluate(async (encoded) => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + encoded
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 320
    canvas.height = 180
    const ctx = canvas.getContext('2d')!
    const unique = new Set<string>()
    for (let i = 0; i < 12; i++) {
      // Exclude the label so a blank sheet with different captions cannot pass.
      ctx.drawImage(image, (i % 4) * 320, Math.floor(i / 4) * 212, 320, 180, 0, 0, 320, 180)
      unique.add(canvas.toDataURL())
    }
    return unique.size
  }, png.toString('base64'))
  expect(tiles).toBe(12)
  await expect(page.locator('.clock')).toHaveText(position)
  await expect(page.locator('.mode.precise')).toBeVisible()
})

test('range preview validates both fields, isolates shortcuts and resets to the full video', async ({
  page,
}) => {
  await start(page)
  await expect(page.locator('.mode.precise')).toBeVisible()
  const downloads: string[] = []
  page.on('download', (file) => downloads.push(file.suggestedFilename()))
  const trigger = button(page, 'Contact sheet')
  await trigger.click()
  const first = page.getByLabel('Start frame')
  const last = page.getByLabel('End frame')
  const save = button(page, 'Download PNG')
  const error = page.locator('#sheet-error')
  await expect(first).toBeFocused()
  for (const field of [first, last]) {
    for (const invalid of ['', '0', '-1', '289', '2.5', '1e2', '42x']) {
      await field.fill(invalid)
      await expect(field).toHaveAttribute('aria-invalid', 'true')
      await expect(error).toHaveText(locales.en.jumpFrameRange.replace('{max}', '288'))
      await expect(save).toBeDisabled()
      await expect(page.locator('.sheet-preview')).toHaveCount(0)
      await field.press('Enter')
    }
    await button(page, 'Full video').click()
  }
  await first.fill('１４５')
  await first.press('ArrowRight')
  await first.press('g')
  await expect(page.locator('#jump')).toHaveCount(0)
  await expect(page.locator('.counter')).toHaveText('Frame 1 / 288')
  await first.fill('１４５')
  await last.fill('144')
  await expect(error).toHaveText(locales.en.sheetOrder)
  await expect(save).toBeDisabled()
  await last.fill('167')
  await expect(page.locator('.sheet-preview b')).toHaveText(
    Array.from({ length: 12 }, (_, i) => '#' + (145 + 2 * i)),
  )
  await button(page, 'Full video').click()
  await expect(first).toHaveValue('1')
  await expect(last).toHaveValue('288')
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  expect(downloads).toEqual([])
})

test('a single last frame exports offline without changing the playhead or private report', async ({
  page,
  context,
}) => {
  await start(page)
  await button(page, 'Next frame').click()
  await expect(page.locator('.mode.precise')).toBeVisible()
  await page.locator('.speed select').selectOption('0.5')
  await button(page, 'JSON').click()
  const before = await report(page)
  expect(before.position).toMatchObject({ frame: 2, mode: 'precise' })
  expect(before.redacted).toBe(true)
  expect(before.metadata).toEqual([])
  await context.setOffline(true)
  await button(page, 'Contact sheet').click()
  await page.locator('#sheet-start').fill('288')
  await expect(page.locator('.sheet-preview li')).toHaveText(['#288 00:11.958'])
  const pending = page.waitForEvent('download')
  await page.locator('#sheet-start').press('Enter')
  const file = await pending
  expect(file.suggestedFilename()).toBe('MediaInspector.contact-sheet.png')
  const png = await readFile(await file.path())
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([320, 212])
  expect(png.includes('Ember-Lake')).toBe(false)
  await expect(button(page, 'Contact sheet')).toBeFocused()
  await expect(page.locator('video')).toHaveJSProperty('paused', true)
  await expect(page.locator('.speed select')).toHaveValue('0.5')
  expect(JSON.parse(await page.locator('pre').innerText())).toEqual(before)
  expect(await report(page)).toEqual(before)
})

test('a range export leaves playback running and keeps the PNG anonymous even with tags enabled', async ({
  page,
}) => {
  await start(page)
  const video = page.locator('video')
  const privacy = page.getByRole('checkbox', { name: locales.en.omitTags })
  await privacy.uncheck()
  await page.locator('.speed select').selectOption('0.5')
  await button(page, 'Play').click()
  // Starting playback first seeks the video element to the verified canvas frame.
  await expect
    .poll(() => video.evaluate((el) => (el as HTMLVideoElement).currentTime))
    .toBeGreaterThan(0.1)
  await video.evaluate((node) => {
    node.addEventListener('seeking', () => node.setAttribute('data-seek', 'unexpected'))
  })
  await button(page, 'Contact sheet').click()
  await page.locator('#sheet-start').fill('145')
  await page.locator('#sheet-end').fill('167')
  const pending = page.waitForEvent('download')
  await button(page, 'Download PNG').click()
  const file = await pending
  expect(file.suggestedFilename()).toBe('MediaInspector.contact-sheet.png')
  const png = await readFile(await file.path())
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1280, 636])
  expect(png.includes('Ember')).toBe(false)
  await expect(video).not.toHaveAttribute('data-seek')
  await expect(video).toHaveJSProperty('paused', false)
  await expect(video).toHaveJSProperty('playbackRate', 0.5)
  await expect(privacy).not.toBeChecked()
})

test('sheet controls and validation follow all six languages on narrow screens', async ({ page }) => {
  await start(page)
  await page.setViewportSize({ width: 320, height: 640 })
  for (const [lang, strings] of Object.entries(locales)) {
    await langSelect(page).selectOption(lang)
    await button(page, strings.sheet).click()
    const dialog = page.getByRole('dialog', { name: strings.sheet })
    await expect(dialog).toHaveAccessibleDescription(strings.sheetHint.replace('{max}', '288'))
    await expect(dialog.locator('#sheet-count')).toHaveText(strings.sheetFrames + ' · 12')
    await expect(button(page, strings.sheetDownload)).toBeInViewport()
    await layout(page)
    await dialog.getByLabel(strings.sheetStart).fill('288')
    await dialog.getByLabel(strings.sheetEnd).fill('1')
    await expect(dialog.getByRole('alert')).toHaveText(strings.sheetOrder)
    await expect(button(page, strings.sheetDownload)).toBeDisabled()
    await layout(page)
    await button(page, strings.sheetFull).click()
    await dialog.getByRole('button', { name: strings.close, exact: true }).click()
    await expect(button(page, strings.sheet)).toBeFocused()
  }
})

test('a decoder that stops before the chosen range cannot trigger a fallback download', async ({
  page,
}) => {
  await start(page)
  await expect(page.locator('.mode.precise')).toBeVisible()
  await button(page, 'Contact sheet').click()
  await page.locator('#sheet-start').fill('145')
  await page.locator('#sheet-end').fill('147')
  await page.evaluate(() => {
    const decode = VideoDecoder.prototype.decode
    VideoDecoder.prototype.decode = function (chunk) {
      if (chunk.timestamp < 6_000_000) decode.call(this, chunk)
    }
    HTMLAnchorElement.prototype.click = () => {
      document.body.dataset.download = 'unexpected'
    }
  })
  await button(page, 'Download PNG').click()
  await expect(page.locator('#sheet-note')).toHaveText(locales.en.sheetError)
  await expect(page.locator('body')).not.toHaveAttribute('data-download')
  await button(page, 'Contact sheet').click()
  await expect(page.locator('.sheet-preview b')).toHaveText(['#145', '#146', '#147'])
})

test('cancel and replace a file while a contact sheet is encoding', async ({ page }) => {
  await start(page)
  await expect(button(page, 'Contact sheet')).toBeEnabled()
  await page.evaluate(() => {
    HTMLCanvasElement.prototype.toBlob = function (callback) {
      document.body.dataset.encoding = 'pending'
      document.addEventListener(
        'release-encoder',
        () => {
          delete document.body.dataset.encoding
          callback(new Blob(['canceled']))
        },
        { once: true },
      )
    }
    // A late click is detectable even if the browser suppresses a download.
    HTMLAnchorElement.prototype.click = () => {
      document.body.dataset.download = 'unexpected'
    }
  })
  for (const action of ['Cancel contact sheet', 'switch', 'Close file']) {
    await button(page, 'Contact sheet').click()
    if (action === 'Close file') {
      await expect(page.locator('#sheet-start')).toHaveValue('1')
      await expect(page.locator('#sheet-end')).toHaveValue('288')
    }
    await page.locator('#sheet-start').fill('145')
    await page.locator('#sheet-end').fill('147')
    await button(page, 'Download PNG').click()
    await expect(page.locator('body')).toHaveAttribute('data-encoding', 'pending')
    await expect(button(page, 'Cancel contact sheet')).toHaveText('3 / 3')
    if (action === 'switch') {
      await page.locator('.sample select').selectOption('jpg')
      await expect(page.locator('h1')).toHaveText('Ember-Lake.jpg')
      await page.locator('.sample select').selectOption('mp4')
      await expect(page.locator('.mode.precise')).toBeVisible()
    } else await button(page, action).click()
    await page.evaluate(() => document.dispatchEvent(new Event('release-encoder')))
    await expect(page.locator('body')).not.toHaveAttribute('data-encoding')
    await expect(page.locator('body')).not.toHaveAttribute('data-download')
    await expect(page.locator('#sheet-note')).toHaveCount(0)
  }
})

test('without WebCodecs, never label a browser seek as exact', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'VideoDecoder', { value: undefined }))
  await start(page)
  await button(page, 'Next frame').click()
  await expect
    .poll(() => page.locator('video').evaluate((v) => (v as HTMLVideoElement).currentTime))
    .toBeGreaterThan(0.03)
  await expect(page.locator('.mode')).toHaveText('Approximate seek')
  await expect(page.locator('.compare-set')).toBeDisabled()
  await expect(page.locator('.compare-note')).toHaveText(locales.en.compareUnavailable)
  await expect(button(page, 'Contact sheet')).toBeDisabled()
  await expect(page.locator('#sheet-note')).toHaveText(locales.en.sheetUnavailable)
  await jumpToggle(page).click()
  await expect(page.getByText(locales.en.jumpUnverified)).toBeVisible()
  await page.getByLabel('Frame number').fill('145')
  await button(page, 'Go to frame').click()
  await expect(page.locator('video')).toHaveJSProperty('currentTime', 6)
  await expect(page.locator('.counter')).toContainText('≈145')
  const json = await report(page)
  expect(json.position.mode).toBe('approximate')
  expect(json.position.frame).toBeUndefined()
})

test('image zoom, panning, sample switch and raster containers', async ({ page }) => {
  await start(page)
  await page.locator('.sample select').selectOption('jpg')
  await expect(page.locator('aside')).toContainText('JPEG')
  await button(page, 'Actual pixels').click()
  await expect(page.locator('.scale')).toHaveText('100%')
  await button(page, 'Zoom in').click()
  await expect(page.locator('.scale')).toHaveText('150%')
  const rect = (await page.locator('.viewport').boundingBox())!
  await page.mouse.move(rect.x + 70, rect.y + 70)
  await page.mouse.down()
  await page.mouse.move(rect.x + 110, rect.y + 130)
  await page.mouse.up()
  await expect(page.locator('.viewport img')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 40, 60)')
  await langSelect(page).selectOption('ja')
  await expect(page.locator('.scale')).toHaveText('150%')
  await button(page, '全体表示').click()
  await expect(page.locator('.scale')).not.toHaveText('150%')
  const canvas = createCanvas(18, 12)
  canvas.getContext('2d').fillRect(1, 1, 2, 3)
  for (const [format, buffer] of [
    ['PNG', canvas.toBuffer('image/png')],
    ['WebP', canvas.toBuffer('image/webp')],
    ['GIF', canvas.toBuffer('image/gif')],
  ] as const) {
    await input(page).setInputFiles({
      name: format + '.bin',
      mimeType: 'application/octet-stream',
      buffer,
    })
    await expect(page.locator('h1')).toHaveText(format + '.bin')
    await expect(page.locator('aside')).toContainText(format)
    await expect(page.locator('aside')).toContainText('18 × 12')
  }
})

test('audio reads real sample count, shows both plots and follows seek', async ({ page }) => {
  await start(page)
  await input(page).setInputFiles({
    name: 'empty-channel.wav',
    mimeType: 'audio/wav',
    buffer: silentWave(),
  })
  await expect(page.getByRole('img', { name: 'Waveform' })).toBeVisible()
  await expect(page.getByRole('img', { name: 'Spectrum' })).toBeVisible()
  await expect(page.locator('aside')).toContainText('16,000 Hz')
  await expect(page.locator('aside')).toContainText('−∞ dBFS')
  await page.getByRole('slider', { name: 'Waveform' }).click()
  await expect(page.locator('.clock')).toContainText(/00:00\.[45]/)
  const data = await report(page)
  expect(data.kind).toBe('audio')
  expect(data.position.spectrum).toEqual({ channel: 1, window: 'Hann', samples: 4096, peakHz: null })
  await expect(page.locator('.ruler')).toContainText('0.50s')
  await page.locator('.probe').hover()
  // Chromium rounds the pointer to a CSS pixel, which can span several FFT bins.
  const reading = await page.locator('.probe output').innerText()
  expect(Math.abs(parseFloat(reading) - 4000)).toBeLessThan(16)
  expect(reading).toContain('≤ −100 dBFS')
  expect(JSON.stringify(data)).toContain('sampleCount')
  await page.setViewportSize({ width: 320, height: 640 })
  await layout(page)
})

test('failure states, no playlist fetch, recovery and clearing', async ({ page }) => {
  const remote: string[] = []
  await page.route('https://**', (r) => {
    remote.push(r.request().url())
    return r.abort()
  })
  await start(page)
  for (const [buffer, key] of [
    [Buffer.alloc(0), 'emptyFile'],
    [Buffer.from('not media'), 'unsupported'],
    [Buffer.from('#EXTM3U\n#EXTINF:1,\nhttps://example.invalid/track.ts'), 'unsupported'],
    [Buffer.from([255, 216, 255, 0]), 'badImage'],
    [(await readFile(sample)).subarray(0, 128), 'corrupt'],
  ] as const) {
    await input(page).setInputFiles({ name: 'broken.mp4', mimeType: 'video/mp4', buffer })
    await expect(page.getByRole('alert')).toHaveText(locales.en[key])
    await expect(page.locator('.player')).toHaveCount(0)
  }
  expect(remote).toEqual([])
  await input(page).setInputFiles(photo)
  await expect(page.locator('.viewport')).toBeVisible()
  await button(page, 'Close file').click()
  await expect(page.locator('h1')).toHaveText(locales.en.dropTitle)
  await button(page, locales.en.sampleMovie).click()
  await expect(page.locator('.mode.precise')).toBeVisible()
})

test('file drop, multiple replacements and export work offline without requests or saved file data', async ({
  page,
  context,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await start(page)
  await expect(page.locator('.mode.precise')).toBeVisible()
  const requests: string[] = []
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) requests.push(r.method() + ' ' + r.url())
  })
  await context.setOffline(true)
  const data = await page.evaluateHandle(
    (bytes) => {
      const dt = new DataTransfer()
      dt.items.add(new File([new Uint8Array(bytes)], 'private-test.wav', { type: 'audio/wav' }))
      return dt
    },
    [...silentWave(800)],
  )
  await page.dispatchEvent('body', 'dragover', { dataTransfer: data })
  await expect(page.locator('.overlay')).toBeVisible()
  await page.dispatchEvent('body', 'drop', { dataTransfer: data })
  await expect(page.locator('h1')).toHaveText('private-test.wav')
  await input(page).setInputFiles(sample)
  await expect(page.locator('.mode.precise')).toBeVisible()
  await input(page).setInputFiles(photo)
  await expect(page.locator('.viewport')).toBeVisible()
  const result = await report(page)
  expect(result.sample).toBe(false)
  expect(JSON.stringify(result)).not.toMatch(/private-test|base64|blob:|\/Users\//)
  await button(page, 'Close file').click()
  expect(await txt(page)).not.toContain('private-test.wav')
  expect(
    await page.evaluate(async () => [
      localStorage.length,
      sessionStorage.length,
      (await indexedDB.databases()).length,
    ]),
  ).toEqual([0, 0, 0])
  expect(errors).toEqual([])
  expect(requests).toEqual([])
})

test('selected EXIF tags survive re-labeling and JSON export', async ({ page }) => {
  await start(page)
  // A tiny synthetic APP1 with one IFD0 Make tag ("Field Lab").
  const jpeg = await readFile(photo)
  const app = Buffer.from(
    'ffe1002a45786966000049492a000800000001000f0102000a0000001a000000000000004669656c64204c616200',
    'hex',
  )
  app.writeUInt16BE(app.length - 2, 2)
  const buffer = Buffer.concat([jpeg.subarray(0, 2), app, jpeg.subarray(2)])
  await input(page).setInputFiles({ name: 'camera.jpg', mimeType: 'image/jpeg', buffer })
  await expect(page.locator('h1')).toHaveText('camera.jpg')
  await button(page, 'Metadata').click()
  await expect(page.locator('.metabody')).toContainText('Field Lab')
  await langSelect(page).selectOption('zh-Hant')
  await expect(page.locator('.metabody')).toContainText('製造商')
  const privacy = page.getByRole('checkbox', { name: locales['zh-Hant'].omitTags })
  await expect(privacy).toBeChecked()
  const redacted = await report(page)
  expect(redacted.redacted).toBe(true)
  expect(redacted.metadata).toEqual([])
  expect(JSON.stringify(redacted)).not.toMatch(/camera\.jpg|Field Lab/)
  await privacy.uncheck()
  expect((await report(page)).metadata).toContainEqual({
    id: 'make',
    status: 'measured',
    value: 'Field Lab',
  })
  await input(page).setInputFiles(photo)
  await expect(page.locator('h1')).toHaveText('Ember-Lake.jpg')
  await expect(privacy).toBeChecked()
})

test('clipboard, clear state and localized errors remain usable in every language', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await start(page)
  await expect(page.locator('.mode.precise')).toBeVisible()
  await button(page, 'Copy JSON report').click()
  await expect(page.getByRole('status')).toHaveText('Report copied')
  const saved = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()))
  expect(saved.kind).toBe('video')
  expect(saved.redacted).toBe(true)
  expect(JSON.stringify(saved)).not.toContain('Ember-Lake.mp4')
  expect(saved.position.frame).toBe(1)
  for (const [id, strings] of Object.entries(locales)) {
    await langSelect(page).selectOption(id)
    await input(page).setInputFiles({
      name: 'empty.mp4',
      mimeType: 'video/mp4',
      buffer: Buffer.alloc(0),
    })
    await expect(page.getByRole('alert')).toHaveText(strings.emptyFile)
    await button(page, strings.sampleStill).click()
    await expect(page.locator('h1')).toHaveText('Ember-Lake.jpg')
    await expect(button(page, strings.zoomIn)).toBeVisible()
    await button(page, strings.clear).click()
    await expect(page.locator('h1')).toHaveText(strings.dropTitle)
  }
})

test('no late sample load can replace a local file', async ({ page }) => {
  let release!: () => void
  const paused = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/samples/*.mp4', async (route) => {
    await paused
    await route.continue()
  })
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('status')).toHaveText('Reading on this device…')
  await input(page).setInputFiles(photo)
  release()
  await expect(page.locator('h1')).toHaveText('Ember-Lake.jpg')
  await expect(page.locator('.sample')).toHaveCount(0)
  await expect(page.locator('video')).toHaveCount(0)
})

test('frame and timecode jumps pause playback offline and only report verified positions', async ({
  page,
  context,
}) => {
  await start(page)
  await expect(page.locator('.mode.precise')).toBeVisible()
  const requests: string[] = []
  page.on('request', (req) => {
    if (/^https?:/.test(req.url())) requests.push(req.url())
  })
  await context.setOffline(true)
  const frame = page.getByRole('textbox', { name: 'Frame number' })
  const time = page.getByRole('textbox', { name: 'Timecode' })
  const trigger = jumpToggle(page)
  const position = async (n: number, clock: string) => {
    await expect(page.locator('.mode.precise')).toBeVisible()
    await expect(page.locator('.counter')).toHaveText('Frame ' + n + ' / 288')
    await expect(page.locator('.clock')).toContainText(clock)
    await expect(page.locator('video')).toHaveJSProperty('paused', true)
  }
  await button(page, 'Play').click()
  await expect(page.locator('.mode.approximate')).toBeVisible()
  await page.keyboard.press('g')
  await expect(frame).toBeFocused()
  await frame.fill('145')
  await frame.press('Enter')
  await position(145, '00:06.000')
  await expect(trigger).toBeFocused()
  const json = await report(page)
  expect(json.position).toEqual({ mode: 'precise', frame: 145, seconds: 6 })
  expect(json.redacted).toBe(true)
  expect(json.metadata).toEqual([])
  expect(JSON.stringify(json)).not.toContain('Ember-Lake')

  await page.getByRole('slider', { name: 'Timeline' }).focus()
  await page.keyboard.press('Shift+g')
  await expect(time).toBeFocused()
  await time.fill('00:00.083')
  await time.press('ArrowLeft')
  await position(145, '00:06.000')
  await time.press('Enter')
  await position(3, '00:00.083')
  await page.keyboard.press('ArrowRight')
  await position(4, '00:00.125')

  await trigger.click()
  await frame.fill('288')
  await button(page, 'Go to frame').click()
  await position(288, '00:11.958')
  await expect(button(page, 'Next frame')).toBeDisabled()
  await trigger.click()
  await time.fill('0')
  await button(page, 'Go to timecode').click()
  await position(1, '00:00.000')
  await expect(button(page, 'Previous frame')).toBeDisabled()
  await page.keyboard.press('Shift+g')
  await time.fill('00:00:12.000')
  await time.press('Enter')
  await position(288, '00:11.958')
  expect(requests).toEqual([])
})

test('invalid input and Escape preserve playback position, file replacement clears the editor', async ({
  page,
}) => {
  await start(page)
  const frame = page.getByRole('textbox', { name: 'Frame number' })
  const time = page.getByRole('textbox', { name: 'Timecode' })
  await jumpToggle(page).click()
  for (const value of ['0', '289', '12.5', '-1']) {
    await frame.fill(value)
    await frame.press('Enter')
    await expect(frame).toHaveAttribute('aria-invalid', 'true')
    await expect(page.getByRole('alert')).toHaveText(locales.en.jumpFrameRange.replace('{max}', '288'))
  }
  await time.fill('00:60')
  await time.press('Enter')
  await expect(page.getByRole('alert')).toHaveText(locales.en.jumpTimeFormat)
  await time.fill('12.001')
  await time.press('Enter')
  await expect(page.getByRole('alert')).toHaveText(
    locales.en.jumpTimeRange.replace('{end}', '00:12.000'),
  )
  await time.press('Escape')
  await expect(jumpToggle(page)).toBeFocused()
  await expect(page.locator('.counter')).toHaveText('Frame 1 / 288')
  await page.keyboard.press('g')
  await frame.fill('102')
  await input(page).setInputFiles(photo)
  await expect(page.locator('.viewport')).toBeVisible()
  await expect(jumpToggle(page)).toHaveCount(0)
  await input(page).setInputFiles(sample)
  await expect(page.locator('.mode.precise')).toBeVisible()
  await expect(page.locator('.counter')).toHaveText('Frame 1 / 288')
  await expect(frame).toHaveCount(0)
  await jumpToggle(page).click()
  await expect(frame).toHaveValue('')
})

test('replacing the video immediately after a jump starts a fresh inspection', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await start(page)
  await expect(page.locator('.mode.precise')).toBeVisible()
  await page.locator('.compare-set').click()
  const oldA = await page.locator('.reference-frame').elementHandle()
  await expect(page.locator('.reference-frame')).toHaveJSProperty('width', 1600)
  await page.getByRole('checkbox').uncheck()
  const replacement = await page.evaluateHandle(async () => {
    const blob = await (await fetch('./samples/Ember-Lake.mp4')).blob()
    const data = new DataTransfer()
    data.items.add(new File([blob], 'replacement.mp4', { type: 'video/mp4' }))
    return data
  })
  await page.keyboard.press('g')
  const frame = page.getByRole('textbox', { name: 'Frame number' })
  await frame.fill('288')
  await frame.press('Enter')
  // Drop before waiting for the old video's asynchronous frame verification.
  await page.dispatchEvent('body', 'drop', { dataTransfer: replacement })
  await expect(page.locator('h1')).toHaveText('replacement.mp4')
  expect(await oldA!.evaluate((el) => (el as HTMLCanvasElement).width)).toBe(0)
  await expect(page.locator('.compare-readout')).toHaveCount(0)
  await expect(page.locator('.reference-frame')).toHaveJSProperty('width', 0)
  await expect(page.locator('.mode.precise')).toBeVisible()
  await expect(page.locator('.counter')).toHaveText('Frame 1 / 288')
  await expect(page.getByRole('checkbox')).toBeChecked()
  const json = await report(page)
  expect(json.position).toEqual({ mode: 'precise', seconds: 0, frame: 1 })
  expect(json.redacted).toBe(true)
  expect(errors).toEqual([])
})

test('immediate export during a frame step never reports the previous verified frame', async ({
  page,
}) => {
  await start(page)
  await expect(page.locator('.mode.precise')).toBeVisible()
  await button(page, 'JSON').click()
  const exportButton = button(page, 'Export report')
  await exportButton.focus()
  // Trigger export on the first visible change instead of racing the decoder with a sleep.
  await page.evaluate(() => {
    const mode = document.querySelector('.mode')!
    const observer = new MutationObserver(() => {
      if (!mode.classList.contains('approximate')) return
      observer.disconnect()
      document.querySelector<HTMLButtonElement>('button.export')!.click()
    })
    observer.observe(mode, { attributeFilter: ['class'] })
  })
  const pending = page.waitForEvent('download')
  await page.keyboard.press('ArrowRight')
  const json = JSON.parse(await readFile(await (await pending).path(), 'utf8'))
  expect(json.position).toEqual({ mode: 'approximate', seconds: 1 / 24 })
  expect(json.redacted).toBe(true)
  await expect(exportButton).toBeFocused()
  await expect(page.locator('.mode.precise')).toBeVisible()
  const verified = await report(page)
  expect(verified.position).toEqual({ mode: 'precise', seconds: 1 / 24, frame: 2 })
  expect(JSON.parse(await page.locator('pre').innerText())).toEqual(verified)
})

test('help keeps the jump draft and returns focus to its opener on every dismissal', async ({
  page,
}) => {
  await start(page)
  await expect(page.locator('.mode.precise')).toBeVisible()
  await page.keyboard.press('Shift+g')
  const time = page.getByRole('textbox', { name: 'Timecode' })
  await time.fill('00:04.250')
  for (const method of ['Escape', 'Enter', 'click', 'backdrop']) {
    const opener = button(page, method === 'backdrop' ? 'Local only' : 'Help & privacy')
    await opener.click()
    const dialog = page.getByRole('dialog')
    const close = dialog.getByRole('button', { name: 'Close' })
    await expect(close).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('g')
    if (method === 'click') await close.click()
    else if (method === 'backdrop') await page.mouse.click(5, 5)
    else await page.keyboard.press(method)
    await expect(dialog).toBeHidden()
    await expect(opener).toBeFocused()
    await expect(time).toHaveValue('00:04.250')
    await expect(page.locator('.counter')).toHaveText('Frame 1 / 288')
  }
})

test('a delayed copy result cannot announce the old report on a different sample', async ({ page }) => {
  await start(page)
  // Simulate slow clipboard permission without touching the system clipboard.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: () =>
          new Promise<void>((resolve) => {
            document.addEventListener('finish-copy', () => resolve(), { once: true })
          }),
      },
    })
  })
  await page.getByRole('checkbox').uncheck()
  await button(page, 'Copy JSON report').click()
  await page.locator('.sample select').selectOption('jpg')
  await expect(page.locator('.viewport')).toBeVisible()
  await expect(page.getByRole('checkbox')).toBeChecked()
  await page.evaluate(async () => {
    document.dispatchEvent(new Event('finish-copy'))
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    )
  })
  expect(await page.locator('.toast').count()).toBe(0)
})
