import { test } from 'node:test'
import assert from 'node:assert/strict'
import { frameLimit, jumpTarget } from '../src/analysis/jump.ts'
import { timecode } from '../src/analysis/model.ts'

const sample = { times: Array.from({ length: 288 }, (_, i) => i / 24), duration: 12, fps: 24 }

test('1-based frame input includes both ends, rejects partial numbers and never wraps', () => {
  assert.equal(jumpTarget('frame', '1', sample), 0)
  assert.equal(jumpTarget('frame', ' ００３ ', sample), 2 / 24)
  assert.equal(jumpTarget('frame', '288', sample), 287 / 24)
  for (const raw of [
    '',
    '0',
    '289',
    '-1',
    '1.2',
    '3.0',
    '1e2',
    '+1',
    '12abc',
    '0x10',
    '00:01',
    '9'.repeat(40),
  ]) {
    assert.equal(jumpTarget('frame', raw, sample), 'jumpFrameRange', raw)
  }
})

test('all 288 frame timestamps round-trip through the displayed millisecond timecode', () => {
  for (const [i, pts] of sample.times.entries()) {
    assert.equal(jumpTarget('time', timecode(pts), sample), pts, 'frame ' + (i + 1))
  }
  assert.equal(jumpTarget('time', '0', sample), 0)
  assert.equal(jumpTarget('time', '00:00:12.000', sample), 287 / 24)
  assert.equal(jumpTarget('time', '12.001', sample), 'jumpTimeRange')
})

test('timecode syntax, locale variants, long clips and rounded duration boundaries', () => {
  const long = { duration: 3723.456789 }
  for (const raw of ['1:02:03.456', '01:02:03,456', '  62:03.456 ', '3723.456', '３７２３．４５６']) {
    assert.equal(jumpTarget('time', raw, long), 3723.456)
  }
  assert.equal(jumpTarget('time', timecode(long.duration), long), long.duration)
  assert.equal(jumpTarget('time', '01:02:03.458', long), 'jumpTimeRange')
  assert.equal(jumpTarget('time', '2,5', long), 2.5)
  for (const raw of [
    '',
    '1:60',
    '1:02:60',
    '1:60:00',
    '9:8',
    '00::15',
    '1:2:3:4',
    '1.',
    '-1',
    '+1',
    '1e3',
    '1.0001',
    '1:02x',
    'NaN',
    'Infinity',
    '9'.repeat(40),
  ]) {
    assert.equal(jumpTarget('time', raw, long), 'jumpTimeFormat', raw)
  }
})

test('VFR uses presentation intervals even when fps is inconsistent or unknown', () => {
  const timeline = { times: [0, 0.042, 0.167, 0.417], duration: 0.459 }
  assert.equal(frameLimit(timeline), 4)
  assert.equal(jumpTarget('frame', '3', { ...timeline, fps: 30 }), 0.167)
  assert.equal(jumpTarget('frame', '4', timeline), 0.417)
  assert.equal(jumpTarget('time', '00:00.166', timeline), 0.042)
  assert.equal(jumpTarget('time', '0.167', timeline), 0.167)
  assert.equal(jumpTarget('time', '0.416', timeline), 0.167)
  assert.equal(jumpTarget('time', '0.459', timeline), 0.417)
  assert.equal(jumpTarget('time', '0.800', { duration: 1, times: [0] }), 0)
})

test('unindexed frame estimates use the stream start and cannot invent a rate', () => {
  const timeline = { duration: 12, videoStart: 2, fps: 24 }
  assert.equal(frameLimit(timeline), 240)
  assert.equal(jumpTarget('frame', '1', timeline), 2)
  assert.equal(jumpTarget('frame', '240', timeline), 2 + 239 / 24)
  assert.equal(jumpTarget('frame', '241', timeline), 'jumpFrameRange')
  for (const fps of [undefined, 0, NaN, Infinity, -1]) {
    const unknown = { duration: 12, fps }
    assert.equal(frameLimit(unknown), undefined)
    assert.equal(jumpTarget('frame', '1', unknown), 'jumpNoRate')
    assert.equal(jumpTarget('time', '00:03.25', unknown), 3.25)
  }
})
