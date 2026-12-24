import { test, expect } from '@playwright/test'
import { execFileSync, spawnSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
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
  for (const time of ['00:00.042', '00:00.167', '00:00.417']) {
    await page.getByRole('button', { name: 'Next frame' }).click()
    await expect(page.locator('.clock')).toContainText(time)
    await expect(page.locator('.mode.precise')).toBeVisible()
  }
  await page.getByRole('button', { name: 'Previous frame' }).click()
  await expect(page.locator('.clock')).toContainText('00:00.167')
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Contact sheet' }).click()
  const png = await readFile(await (await pending).path())
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([640, 424])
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
