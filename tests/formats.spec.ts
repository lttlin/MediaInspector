import { test, expect } from '@playwright/test'
import { execFileSync, spawnSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { locales } from '../src/i18n.ts'
import { silentWave } from './fixtures.ts'

const available = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0
test.skip(!available, 'Install FFmpeg to run additional container tests.')
function convert(path: string, args: string[], input?: Buffer) {
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...args, path], { input })
}

for (const [ext, encoder, codec] of [
  ['mp3', 'libmp3lame', 'MP3'],
  ['flac', 'flac', 'FLAC'],
  ['m4a', 'aac', 'AAC'],
  ['ogg', 'libopus', 'OPUS'],
]) {
  test('reads ' + ext + ' tags and analyzes decoded samples', async ({ page }, info) => {
    const file = info.outputPath('silence.' + ext)
    convert(file, ['-i', 'pipe:0', '-metadata', 'title=Silent fixture', '-c:a', encoder], silentWave())
    await page.goto('/')
    await page.locator('input[type=file]').setInputFiles(file)
    await expect(page.getByRole('img', { name: 'Spectrum' })).toBeVisible()
    await expect(page.locator('aside')).toContainText(codec)
    await page.getByRole('button', { name: 'Metadata', exact: true }).click()
    await expect(page.locator('aside')).toContainText('Silent fixture')
  })
}

test('VFR WebM steps over variable intervals by packet time', async ({ page }, info) => {
  const file = info.outputPath('irregular.webm')
  convert(file, [
    '-t',
    '1',
    '-i',
    'public/samples/Ember-Lake.mp4',
    '-an',
    '-vf',
    "select='eq(n,0)+eq(n,1)+eq(n,4)+eq(n,10)',scale=320:180",
    '-fps_mode',
    'vfr',
    '-c:v',
    'libvpx-vp9',
  ])
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles(file)
  await expect(page.locator('h1')).toHaveText('irregular.webm')
  await expect(page.locator('aside')).toContainText('VP9')
  await expect(page.locator('.mode.precise')).toBeVisible()
  await page.locator('.compare-set').click()
  for (const time of ['00:00.042', '00:00.167', '00:00.417']) {
    await page.getByRole('button', { name: 'Next frame' }).click()
    await expect(page.locator('.clock')).toContainText(time)
    await expect(page.locator('.mode.precise')).toBeVisible()
  }
  await page.getByRole('button', { name: 'Previous frame' }).click()
  await expect(page.locator('.clock')).toContainText('00:00.167')
  await expect(page.locator('.compare-delta')).toContainText('+00:00.167')
  await page.locator('.compare-set').click()
  // The long interval [0.167, 0.417) still belongs to frame 3.
  for (const [field, value, n, pts] of [
    ['Frame number', '4', 4, 0.417],
    ['Timecode', '00:00.166', 2, 0.042],
    ['Timecode', '0.416', 3, 0.167],
  ] as const) {
    await page.getByRole('button', { name: /^Go to(?: G)?$/ }).click()
    const control = page.getByRole('textbox', { name: field })
    await control.fill(value)
    await control.press('Enter')
    await expect(page.locator('.mode.precise')).toBeVisible()
    await expect(page.locator('.counter')).toHaveText('Frame ' + n + ' / 4')
    await expect(page.locator('video')).toHaveJSProperty('currentTime', pts)
    await expect(page.locator('.compare-a strong')).toHaveText('#3')
    await expect(page.locator('.compare-b strong')).toHaveText('#' + n)
    await expect(page.locator('.compare-delta > span')).toHaveText(
      n === 4 ? '+00:00.250' : n === 2 ? '−00:00.125' : '00:00.000',
    )
  }
  await page.getByRole('button', { name: 'Contact sheet' }).click()
  const save = async () => {
    const pending = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Download PNG' }).click()
    return readFile(await (await pending).path())
  }
  const png = await save()
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([640, 424])
  await page.getByRole('button', { name: 'Contact sheet' }).click()
  await page.locator('#sheet-start').fill('2')
  await page.locator('#sheet-end').fill('3')
  await expect(page.locator('.sheet-preview li')).toHaveText(['#2 00:00.042', '#3 00:00.167'])
  const range = await save()
  expect([range.readUInt32BE(16), range.readUInt32BE(20)]).toEqual([640, 212])
  // Compare the actual pictures and the captions with the same cells on the full sheet.
  const matches = await page.evaluate(
    async (encoded) => {
      const [full, selected] = await Promise.all(
        encoded.map(async (data) => {
          const image = new Image()
          image.src = 'data:image/png;base64,' + data
          await image.decode()
          return image
        }),
      )
      const canvas = document.createElement('canvas')
      canvas.width = 320
      canvas.height = 212
      const ctx = canvas.getContext('2d')!
      function tile(image: HTMLImageElement, i: number) {
        ctx.drawImage(image, -(i % 2) * 320, -Math.floor(i / 2) * 212)
        return canvas.toDataURL()
      }
      return [0, 1].map((i) => tile(selected, i) === tile(full, i + 1))
    },
    [png.toString('base64'), range.toString('base64')],
  )
  expect(matches).toEqual([true, true])
  await expect(page.locator('.clock')).toContainText('00:00.167')
})

test('portrait contact sheet fits the full frame with letterboxing', async ({ page }, info) => {
  const file = info.outputPath('portrait.webm')
  convert(file, [
    '-i',
    'public/samples/Ember-Lake.mp4',
    '-an',
    '-frames:v',
    '3',
    '-vf',
    'scale=144:192',
    '-c:v',
    'libvpx-vp9',
  ])
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles(file)
  await expect(page.locator('h1')).toHaveText('portrait.webm')
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Contact sheet' }).click()
  await page.getByRole('button', { name: 'Download PNG' }).click()
  const png = await readFile(await (await pending).path())
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([360, 704])
  const rows = await page.evaluate(async (encoded) => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + encoded
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 180
    canvas.height = 320
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(image, 0, 0)
    const brightness = (y: number) => Math.max(...ctx.getImageData(90, y, 1, 1).data.slice(0, 3))
    return [brightness(10), brightness(45), brightness(310)]
  }, png.toString('base64'))
  expect(rows[0]).toBeLessThan(40)
  expect(rows[1]).toBeGreaterThan(120)
  expect(rows[2]).toBeLessThan(40)
})

test('MP4 with an audio stream exposes both codecs and mute control', async ({ page }, info) => {
  const file = info.outputPath('two-tracks.mp4')
  convert(
    file,
    ['-t', '1', '-i', 'public/samples/Ember-Lake.mp4', '-i', 'pipe:0', '-c:v', 'copy', '-c:a', 'aac'],
    silentWave(),
  )
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles(file)
  await expect(page.locator('h1')).toHaveText('two-tracks.mp4')
  await expect(page.locator('aside')).toContainText('AAC')
  await expect(page.locator('aside')).toContainText('H.264')
  await page.getByRole('button', { name: 'Mute', exact: true }).click()
  await expect(page.locator('video')).toHaveJSProperty('muted', true)
})

test('nonzero start without an index supports estimates and time-only seeking when fps is unknown', async ({
  page,
}, info) => {
  await page.goto('/')
  for (const rate of [24, 0.5]) {
    const file = info.outputPath('offset-' + rate + '.webm')
    convert(file, [
      '-i',
      'public/samples/Ember-Lake.mp4',
      '-an',
      '-frames:v',
      '4',
      '-vf',
      'scale=160:90,fps=' + rate,
      '-output_ts_offset',
      '2',
      '-c:v',
      'libvpx-vp9',
    ])
    await page.locator('input[type=file]').setInputFiles(file)
    await expect(page.locator('h1')).toHaveText('offset-' + rate + '.webm')
    await expect(page.locator('.clock')).toContainText('00:02.000')
    await expect(page.locator('.compare-set')).toBeDisabled()
    await expect(page.locator('.compare-note')).toHaveText(locales.en.compareUnavailable)
    await expect(page.getByRole('button', { name: 'Contact sheet' })).toBeDisabled()
    await expect(page.locator('#sheet-note')).toHaveText(locales.en.sheetUnavailable)
    await page.getByRole('button', { name: /^Go to(?: G)?$/ }).click()
    const frame = page.getByRole('textbox', { name: 'Frame number' })
    const time = page.getByRole('textbox', { name: 'Timecode' })
    if (rate === 24) {
      await expect(page.getByText(locales.en.jumpEstimate)).toBeVisible()
      await frame.fill('3')
      await frame.press('Enter')
      await expect(page.locator('.clock')).toContainText('00:02.084')
    } else {
      await expect(page.getByText(locales.en.jumpNoRate)).toBeVisible()
      await expect(frame).toBeDisabled()
      await expect(time).toBeFocused()
      await time.fill('5')
      await time.press('Enter')
      await expect(page.locator('.clock')).toContainText('00:05.000')
    }
    await expect(page.locator('.mode.approximate')).toBeVisible()
    await expect(page.locator('.counter')).toHaveCount(0)
    await page.getByRole('button', { name: 'JSON', exact: true }).click()
    const data = JSON.parse(await page.locator('pre').innerText())
    expect(data.position.mode).toBe('approximate')
    expect(data.position.frame).toBeUndefined()
    // Browser seeks to the first playable timestamp if the requested time is earlier.
    await page.keyboard.press('Shift+g')
    await time.fill('0.1')
    await time.press('Enter')
    await expect(page.locator('.clock')).toContainText('00:02.000')
  }
})
