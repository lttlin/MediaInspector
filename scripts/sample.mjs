// Original landscape, “Ember Lake”. All geometry is seeded. No external artwork or audio.
import { createCanvas } from '@napi-rs/canvas'
import { writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { once } from 'node:events'

const W = 1600,
  H = 900
let seed = 34831
function rand() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 4294967296
}
const range = (a, b) => a + (b - a) * rand()
const layer = () => createCanvas(W, H).getContext('2d')
let c = layer()
const sky = c
function poly(color, ...pts) {
  c.beginPath()
  for (let i = 0; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1])
  c.closePath()
  c.fillStyle = color
  c.fill()
}
function rect(color, ...coords) {
  c.fillStyle = color
  c.fillRect(...coords)
}
function grad(y, y2, ...colors) {
  const g = c.createLinearGradient(0, y, 0, y2)
  colors.forEach((x, i) => g.addColorStop(i / (colors.length - 1), x))
  return g
}
function circle(col, x, y, r) {
  c.beginPath()
  c.arc(x, y, r, 0, Math.PI * 2)
  c.fillStyle = col
  c.fill()
}
rect(grad(0, 540, '#eb5449', '#ff8847', '#ffc260', '#ffe09b'), 0, 0, W, H)
const halo = c.createRadialGradient(570, 328, 130, 570, 328, 545)
halo.addColorStop(0, '#ffdd6cbb')
halo.addColorStop(1, '#ffc89500')
rect(halo, 0, 0, W, H)
const clouds = (c = layer())
for (let i = 0; i < 65; i++) {
  const x = range(-250, 1650),
    y = range(4, 408),
    w = range(20, 410),
    h = w * range(0.01, 0.066)
  const base = rand() > 0.38 ? '#ffe9a24d' : '#ffd28238'
  poly(
    base,
    x - w,
    y + 3,
    x + w * 0.08,
    y - h,
    x + w * 0.24,
    y - h * 0.67,
    x + w * 0.43,
    y - h * 1.5,
    x + w * 0.76,
    y - 4,
    x + w,
    y - 3,
    x + w * 0.62,
    y,
    x + w * 0.75,
    y + 2,
  )
}
function rough(x, y, u, v, d) {
  if (u - x < 4) return [x, y]
  const m = (x + u) / 2,
    n = (y + v) / 2 + range(-d, d)
  return [...rough(x, y, m, n, d * 0.58), ...rough(m, n, u, v, d * 0.58)]
}
function ridge(col, pts, d) {
  const path = []
  for (let i = 0; i < pts.length - 2; i += 2) path.push(...rough(...pts.slice(i, i + 4), d))
  poly(col, ...path, ...pts.slice(-2), W, H, 0, H)
  return path
}
const far = (c = layer())
ridge(
  grad(284, 587, '#f48a50', '#ffc574'),
  [0, 300, 214, 334, 398, 407, 489, 365, 569, 415, 720, 324, 889, 396, 1120, 279, 1290, 316, 1600, 202],
  23,
)
ridge(
  grad(310, 585, '#df5e46', '#ffb15b'),
  [0, 384, 190, 379, 420, 464, 542, 435, 612, 446, 764, 368, 902, 389, 1060, 340, 1360, 299, 1600, 309],
  15,
)
function peak(x, y, w, h, shade, lit, ice) {
  const left = rough(x - w, y + h, x, y, w * 0.055),
    right = rough(x, y, x + w * 0.81, y + h, w * 0.052)
  poly(shade, ...left, ...right, x + w * 0.81, y + h)
  const edge = rough(x - w * 0.38, y + h, x, y, w * 0.051)
  poly(lit, ...left, x, y, ...edge.reverse().map((_, i) => edge[i ^ 1]))
  for (let i = 0; i < edge.length - 4; i += 4) {
    const X = edge[i + 1],
      Y = edge[i],
      l = range(0.02, 0.48) * w
    poly(shade, X, Y, X - l * 0.49, Y + l * 0.32, X - l, Y + l * 0.87, edge[i + 3], edge[i + 2])
  }
  for (let i = 0; i < right.length - 3; i += 4) {
    const X = right[i],
      Y = right[i + 1],
      l = range(0.02, 0.36) * w
    poly(
      lit,
      X,
      Y,
      X - l * 0.15,
      Y + l * 0.28,
      X - l * 0.59,
      Y + l,
      X + l * 0.24,
      Y + l * 0.34,
      right[i + 2],
      right[i + 3],
    )
  }
  for (let i = 0; i < left.length - 4; i += 4) {
    const X = left[i],
      Y = left[i + 1],
      l = range(0.03, 0.23) * w
    poly(ice, X, Y, X - l * 0.24, Y + l * 0.53, X + l * 0.52, Y - l * 0.14, left[i + 2], left[i + 3])
  }
}
peak(209, 274, 429, 283, grad(269, 551, '#9b454d', '#ff8948'), '#ff9c5a', '#ffc477')
peak(1310, 213, 553, 396, grad(200, 590, '#854561', '#ec6c4c'), '#ff985a', '#ffcb71')
peak(
  997,
  230,
  462,
  333,
  grad(210, 562, '#803454', '#f67349'),
  grad(230, 520, '#ffd183', '#fa7343'),
  '#ffe29b',
)
ridge(
  grad(360, 612, '#a34359', '#ff8b49'),
  [0, 380, 168, 384, 285, 448, 480, 490, 660, 458, 731, 451, 958, 403, 1190, 406, 1450, 344, 1600, 297],
  19,
)
function pine(x, y, h, col) {
  rect(col, x - h * 0.018, y - h * 0.79, h * 0.036, h * 0.81)
  for (const sign of [-1, 1]) {
    const pts = [x, y - h]
    for (let i = 0; i < 16; i++) {
      const n = (i + 1) / 17,
        dy = y - h + n * h * 0.88,
        dx = h * sign * (0.02 + n * 0.16) * range(0.61, 1.1)
      pts.push(
        x + dx * 0.3,
        dy - h * 0.061,
        x + dx * 0.69,
        dy - h * 0.021,
        x + dx,
        dy,
        x + dx * 0.54,
        dy - h * 0.013,
        x + dx * 0.86,
        dy + h * 0.012,
      )
    }
    poly(col, ...pts, x, y - h * 0.16)
  }
}
function forest(col, pts, d, lo, hi) {
  const path = ridge(col, pts, d)
  for (let i = 0; i < path.length; i += 2) pine(path[i], path[i + 1] + 3, range(lo, hi), col)
}
forest(
  grad(375, 617, '#66345a', '#da5c4c'),
  [0, 343, 180, 397, 318, 486, 544, 539, 795, 504, 870, 455, 1045, 423, 1350, 412, 1600, 349],
  9,
  5,
  16,
)
forest(
  grad(417, 624, '#402c53', '#9c4452'),
  [0, 393, 290, 511, 501, 561, 825, 542, 930, 499, 1150, 438, 1380, 420, 1600, 383],
  10,
  6,
  24,
)
forest(
  grad(491, 647, '#291f43', '#6f3754'),
  [0, 444, 182, 490, 372, 569, 594, 599, 803, 568, 955, 546, 1040, 525, 1300, 501, 1600, 432],
  7,
  8,
  24,
)
const lake = 624
rect(grad(lake, H, '#ffad57', '#f17851', '#703952'), 0, lake, W, H - lake)
for (let i = 0; i < 1650; i++) {
  const y = range(lake, H)
  rect(rand() > 0.51 ? '#6229563b' : '#ffd67548', range(0, W), y, range(6, 108), range(0.45, 2))
}
const near = (c = layer())
function island(col, x, y, w, h) {
  const points = rough(x - w, y, x + w, y, h * 0.19)
  for (let i = 0; i < points.length; i += 2)
    points[i + 1] -= Math.max(0, 1 - Math.abs(points[i] - x) / w) * h
  poly(col, ...points, x + w, y + 3, x - w, y + 3)
  for (let i = 0; i < points.length; i += 4) pine(points[i], points[i + 1] + 2, range(6, h * 0.55), col)
  for (let i = 0; i < 35; i++) rect(col, range(x - w, x + w), y + range(0, 13), range(20, 90), 1.1)
}
island('#492544', 1030, 631, 269, 47)
island('#322040', 27, 645, 444, 102)
island('#241c38', 1510, 660, 613, 145)
island('#191933', 133, 700, 213, 73)
function tower(x, y) {
  const ink = '#19172e'
  c.save()
  c.translate(x, y)
  for (const s of [-1, 1]) {
    poly(ink, s * 44, 0, s * 36, 0, s * 25, -146, s * 31, -146)
    for (let i = 0; i < 3; i++) {
      const y = -i * 49,
        w = 40 - 4 * i
      poly(ink, s * w, y, s * w, y - 5, -s * (w - 5), y - 51, -s * (w - 5), y - 46)
      rect(ink, -w, y - 1, w * 2, 5)
    }
  }
  rect(ink, -56, -152, 112, 8)
  rect(ink, -55, -169, 110, 3)
  for (let i = -54; i <= 54; i += 9) rect(ink, i, -169, 2, 19)
  rect(ink, -38, -192, 76, 40)
  rect('#ff8537', -36, -189, 46, 18)
  for (let i = -35; i < 12; i += 12) rect(ink, i, -189, 2, 18)
  rect('#9b4234', -35, -169, 43, 16)
  poly(ink, -53, -191, -8, -214, 52, -191)
  poly('#ff7134', -53, -191, -8, -214, 14, -192)
  rect(ink, 26, -241, 2, -191 + 241)
  rect(ink, 19, -232, 16, 2)
  c.restore()
}
tower(1220, 563)
forest(
  '#151730',
  [
    0, 849, 278, 900, 675, 970, 877, 756, 1070, 606, 1179, 551, 1274, 549, 1314, 580, 1399, 548, 1600,
    470,
  ],
  14,
  10,
  39,
)
for (let i = 0; i < 34; i++) {
  const x = range(1320, 1660)
  pine(x, 615 - (x - 1320) * 0.34, range(87, 289), '#151730')
}
for (let i = 0; i < 28; i++) {
  const x = range(0, 275)
  pine(x, 611 + x * 0.8, range(66, 254), '#14142a')
}
forest(
  '#10132a',
  [0, 643, 236, 748, 374, 794, 558, 893, 659, 922, 820, 860, 973, 762, 1355, 638, 1600, 575],
  12,
  12,
  65,
)
for (let i = 0; i < 26; i++) {
  const x = range(-60, 385)
  pine(x, 755 + x * 0.37, range(72, 365) * (1 - x / 526), '#10132a')
}
pine(82, 782, 579, '#10132a')
pine(163, 746, 361, '#10132a')
pine(1495, 737, 523, '#10132a')
pine(1554, 686, 546, '#10132a')
const grain = (c = layer())
const pixels = c.createImageData(W, H)
for (let i = 0; i < pixels.data.length; i += 4) {
  const v = rand() > 0.5 ? 255 : 0
  pixels.data.set([v, v, v, rand() * 10], i)
}
c.putImageData(pixels, 0, 0)
const scene = (c = layer())
function frame(t) {
  c.drawImage(sky.canvas, 0, 0)
  circle('#fff4be', 570, 309 + 8 * t, 137)
  c.drawImage(clouds.canvas, -5 * t, 0, W + 60, H)
  c.drawImage(far.canvas, -t * 2, -t * 0.55, W + t * 4, H + t * 2.25)
  seed = 157
  for (let i = 0; i < 270; i++) {
    const y = range(lake, 900)
    rect(
      '#ffec958c',
      570 + range(-1, 1) * (35 + (y - lake) * 0.56) + 8 * Math.sin(i + 2 * t),
      y,
      range(5, 76),
      0.35 + 2 * Math.abs(Math.sin(t + i)),
    )
  }
  c.drawImage(near.canvas, -t * 10, -t * 2.5, W + t * 18, H + t * 10.125)
  for (let i = 0; i < 9; i++) {
    const x = range(416, 704) + t * (30 + i * 0.62),
      y = range(122, 330) - t * 5 + Math.sin(t * 2 + i) * 4
    const w = range(5, 17),
      h = w * (0.27 + 0.38 * Math.sin(i + t * 5))
    poly(
      '#392035',
      x - w,
      y - h,
      x - w * 0.42,
      y - h * 0.77 - 2,
      x,
      y,
      x + w * 0.57,
      y - h * 0.85 - 4,
      x + w,
      y - h - 4,
      x + w * 0.43,
      y - h * 0.38,
      x,
      y + 2,
      x - w * 0.4,
      y - h * 0.33,
    )
  }
  c.drawImage(grain.canvas, 0, 0)
}
frame(0)
writeFileSync('public/samples/Ember-Lake.jpg', scene.canvas.toBuffer('image/jpeg', 93))
if (!process.argv.includes('--still')) {
  const pipe = spawn(
    'ffmpeg',
    [
      '-v',
      'error',
      '-y',
      '-f',
      'image2pipe',
      '-vcodec',
      'png',
      '-framerate',
      '24',
      '-i',
      '-',
      '-an',
      '-c:v',
      'libx264',
      '-crf',
      '21',
      '-pix_fmt',
      'yuv420p',
      '-g',
      '48',
      '-movflags',
      '+faststart',
      '-metadata',
      'title=Ember Lake',
      '-metadata',
      'artist=MediaInspector contributors',
      'public/samples/Ember-Lake.mp4',
    ],
    { stdio: ['pipe', 'inherit', 'inherit'] },
  )
  for (let i = 0; i < 288; i++) {
    frame(i / 24)
    const image = scene.canvas.toBuffer('image/png', { compressionLevel: 0, filters: 8 })
    if (!pipe.stdin.write(image)) await once(pipe.stdin, 'drain')
  }
  pipe.stdin.end()
  if ((await once(pipe, 'exit'))[0] !== 0) process.exitCode = 1
}
