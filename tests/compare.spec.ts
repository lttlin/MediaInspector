import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { locales } from '../src/i18n.ts'

async function start(page: Page) {
  await page.goto('/')
  await expect(page.locator('.mode.precise')).toBeVisible()
  await expect(page.locator('.compare-set')).toBeEnabled()
}

async function jump(page: Page, value: string, time = false) {
  await page.keyboard.press(time ? 'Shift+g' : 'g')
  const input = page.locator(time ? '#jump-time' : '#jump-frame')
  await input.fill(value)
  await input.press('Enter')
}

test('A/B keyboard controls move the divider independently, replace A and restore focus', async ({
  page,
}) => {
  await start(page)
  const pin = page.getByRole('button', { name: 'Compare A/B', exact: true })
  const divider = page.getByRole('slider', { name: 'A/B divider' })
  await pin.press('Enter')
  await expect(divider).toBeFocused()
  await expect(page.locator('.compare-guide')).toHaveText(locales.en.compareNext)
  for (const [key, value] of [
    ['ArrowRight', '51'],
    ['Home', '0'],
    ['End', '100'],
    ['ArrowLeft', '99'],
  ]) {
    await divider.press(key)
    await expect(divider).toHaveValue(value)
    await expect(page.locator('.counter')).toHaveText('Frame 1 / 288')
  }
  await jump(page, '00:06.000', true)
  await expect(page.locator('.compare-a strong')).toHaveText('#1')
  await expect(page.locator('.compare-b strong')).toHaveText('#145')
  await expect(page.locator('.compare-delta strong')).toHaveText('+144')
  await expect(page.locator('.compare-delta > span')).toHaveText('+00:06.000')
  await expect(divider).toHaveValue('99')
  await page.locator('.compare-set').press('Enter')
  await expect(divider).toBeFocused()
  await expect(page.locator('.compare-a strong')).toHaveText('#145')
  await divider.press('Escape')
  await expect(page.locator('.compare-set')).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(page.locator('.compare-b strong')).toHaveText('#144')
  await expect(page.locator('.compare-delta > span')).toHaveText('−00:00.042')
  await page.locator('.compare-clear').press('Enter')
  await expect(pin).toBeFocused()
  await expect(page.locator('.reference-frame')).toHaveJSProperty('width', 0)
  await expect(page.locator('.compare-readout')).toHaveCount(0)
  await expect(divider).toBeHidden()
  await pin.click()
  await expect(divider).toHaveValue('50')
})

test('A/B stays offline and exports only B, even when A covers the entire picture', async ({
  page,
  context,
}) => {
  await start(page)
  const requests: string[] = []
  page.on('request', (request) => {
    if (/^https?:/.test(request.url())) requests.push(request.url())
  })
  await context.setOffline(true)
  const download = async (selector: string) => {
    const pending = page.waitForEvent('download')
    await page.locator(selector).click()
    const file = await pending
    return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) }
  }
  const capture = () => download('.capture-frame')
  const sheet = async () => {
    await page.locator('.sheet-toggle').click()
    await page.locator('#sheet-start').fill('145')
    await page.locator('#sheet-end').fill('147')
    return download('.sheet-actions .primary')
  }
  await jump(page, '145')
  await expect(page.locator('.mode.precise')).toBeVisible()
  const original = await capture()
  const report = await download('.export')
  const grid = await sheet()
  expect(JSON.parse(report.bytes.toString()).position).toEqual({
    frame: 145,
    seconds: 6,
    mode: 'precise',
  })
  await jump(page, '1')
  await expect(page.locator('.mode.precise')).toBeVisible()
  const firstFrame = await page.evaluateHandle(() =>
    document.querySelector<HTMLCanvasElement>('.current-frame')!.toDataURL(),
  )
  await page.locator('.compare-set').click()
  await jump(page, '145')
  await expect(page.locator('.compare-b strong')).toHaveText('#145')
  await page.locator('#compare-split').press('End')
  // Check that the actual pixel buffers differ while B remains intact underneath A.
  expect(
    await page.evaluate((first) => {
      const a = document.querySelector<HTMLCanvasElement>('.reference-frame')!
      const b = document.querySelector<HTMLCanvasElement>('.current-frame')!
      return a.toDataURL() === first && b.toDataURL() !== first
    }, firstFrame),
  ).toBe(true)
  await firstFrame.dispose()
  await expect(page.locator('video')).toHaveJSProperty('currentTime', 6)
  for (const [actual, expected] of [
    [await capture(), original],
    [await download('.export'), report],
    [await sheet(), grid],
  ]) {
    expect(actual.name).toBe(expected.name)
    expect(actual.bytes.equals(expected.bytes)).toBe(true)
  }
  await expect(page.locator('#compare-split')).toHaveValue('100')
  expect(requests).toEqual([])
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0])
})

test('a late decode cannot overwrite B or be pinned while verification is pending', async ({
  page,
}) => {
  await start(page)
  await page.locator('.compare-set').click()
  await page.evaluate(() => {
    const decode = VideoDecoder.prototype.decode
    const flush = VideoDecoder.prototype.flush
    const last = new WeakSet<VideoDecoder>()
    VideoDecoder.prototype.decode = function (chunk) {
      if (chunk.timestamp > 11_958_000) last.add(this)
      decode.call(this, chunk)
    }
    // Hold the sample's last frame until a newer jump has finished.
    VideoDecoder.prototype.flush = async function () {
      await flush.call(this)
      if (!last.has(this)) return
      document.body.dataset.held = 'true'
      await new Promise((resolve) => document.addEventListener('release-last', resolve, { once: true }))
      delete document.body.dataset.held
    }
  })
  await jump(page, '288')
  await expect(page.locator('body')).toHaveAttribute('data-held', 'true')
  await expect(page.locator('.compare-set')).toBeDisabled()
  await expect(page.locator('.compare-message')).toHaveText(locales.en.compareWaiting)
  await expect(page.locator('.compare-delta')).toHaveCount(0)
  await page.locator('.compare-set').evaluate((e) => (e as HTMLButtonElement).click())
  await jump(page, '3')
  await expect(page.locator('.compare-b strong')).toHaveText('#3')
  await page.evaluate(async () => {
    document.dispatchEvent(new Event('release-last'))
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
  await expect(page.locator('body')).not.toHaveAttribute('data-held')
  await expect(page.locator('.compare-a strong')).toHaveText('#1')
  await expect(page.locator('.compare-b strong')).toHaveText('#3')
  await expect(page.locator('.compare-delta > span')).toHaveText('+00:00.083')
})

test('playback, rapid stepping and a failed verification never reuse a stale B', async ({ page }) => {
  await start(page)
  await page.locator('.compare-set').click()
  const split = page.locator('#compare-split')
  await split.press('ArrowLeft')
  await page.locator('.play').click()
  await expect(split).toBeHidden()
  await expect(page.locator('.compare-message')).toHaveText(locales.en.comparePlaying)
  await expect(page.locator('.compare-set')).toBeDisabled()
  await expect(page.locator('.compare-delta')).toHaveCount(0)
  await page.locator('.play').click()
  await expect(split).toHaveValue('49')
  await expect(split).toBeVisible()
  await jump(page, '10')
  await expect(page.locator('.compare-b strong')).toHaveText('#10')
  for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowRight')
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowLeft')
  await expect(page.locator('.compare-b strong')).toHaveText('#16')
  await page.evaluate(() => {
    const decode = VideoDecoder.prototype.decode
    VideoDecoder.prototype.decode = function (chunk) {
      if (chunk.timestamp < 6_000_000) decode.call(this, chunk)
    }
  })
  await jump(page, '145')
  await expect(page.locator('.compare-message')).toHaveText(locales.en.compareMiss)
  await expect(page.locator('.compare-set')).toBeDisabled()
  await expect(split).toBeHidden()
  await expect(page.locator('.compare-b')).toHaveCount(0)
  await page.locator('.compare-set').evaluate((e) => (e as HTMLButtonElement).click())
  await expect(page.locator('.compare-a strong')).toHaveText('#1')
  await jump(page, '3')
  await expect(page.locator('.compare-b strong')).toHaveText('#3')
  await expect(split).toHaveValue('49')
  const old = await page.locator('.reference-frame').elementHandle()
  await page.locator('.file-actions .icon').click()
  await expect(page.locator('.movie')).toHaveCount(0)
  expect(await old!.evaluate((e) => (e as HTMLCanvasElement).width)).toBe(0)
  await page.locator('.samples button').last().click()
  await expect(page.locator('.photo')).toBeVisible()
  await expect(page.locator('.compare-set')).toHaveCount(0)
})

test.describe('touch and localization', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 640 } })
  test('the divider follows real touch drags without seeking at 320 and 390 pixels', async ({
    page,
    context,
  }) => {
    await start(page)
    await page.locator('.compare-set').tap()
    await jump(page, '288')
    await expect(page.locator('.compare-b strong')).toHaveText('#288')
    const session = await context.newCDPSession(page)
    const split = page.locator('#compare-split')
    for (const [width, to] of [
      [320, 80],
      [390, 25],
    ]) {
      await page.setViewportSize({ width, height: 740 })
      const rect = (await split.boundingBox())!
      const from = Number(await split.inputValue())
      const point = (percent: number) => ({
        x: rect.x + (rect.width * percent) / 100,
        y: rect.y + rect.height / 2,
      })
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point(from)] })
      for (let n = 1; n <= 8; n++) {
        await session.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [point(from + ((to - from) * n) / 8)],
        })
      }
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await expect(split).toHaveValue(String(to))
      await expect(page.locator('video')).toHaveJSProperty('paused', true)
      await expect(page.locator('.compare-b strong')).toHaveText('#288')
    }
    for (const [lang, t] of Object.entries(locales)) {
      await page.locator('.lang select').selectOption(lang)
      await expect(split).toHaveAccessibleName(t.compareSplit)
      await expect(split).toHaveValue('25')
      await expect(page.locator('.compare-set')).toHaveAccessibleName(t.compareReplace)
      await expect(page.locator('.compare-clear')).toHaveAccessibleName(t.compareClear)
      await expect(page.locator('.compare-a strong')).toHaveText('#1')
      await expect(page.locator('.compare-b strong')).toHaveText('#288')
      for (const width of [320, 390, 1334]) {
        await page.setViewportSize({ width, height: 844 })
        expect(
          await page.evaluate(() =>
            [
              document.documentElement,
              ...document.querySelectorAll('.movie, .compare-readout, .captures, .playerfoot'),
            ].every((el) => el.scrollWidth <= el.clientWidth + 1),
          ),
        ).toBe(true)
      }
    }
  })
})
