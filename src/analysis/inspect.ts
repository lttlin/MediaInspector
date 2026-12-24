import {
  Input,
  BlobSource,
  MP4,
  QTFF,
  WEBM,
  MATROSKA,
  MP3,
  WAVE,
  OGG,
  FLAC,
  ADTS,
  MPEG_TS,
  EncodedPacketSink,
  type InputVideoTrack,
} from 'mediabunny'
import exifr from 'exifr'
import type { Key } from '../i18n.ts'
import { field, type Field, type Inspection } from './model.ts'
import { envelope } from './signal.ts'

// Only self-contained formats. Never pass a URL or playlist to a demuxer.
const formats = [MP4, QTFF, WEBM, MATROSKA, MP3, WAVE, OGG, FLAC, ADTS, MPEG_TS]
export class InspectError extends Error {
  key: Key
  constructor(key: Key) {
    super(key)
    this.key = key
  }
}
export function imageType(header: Uint8Array) {
  const ascii = String.fromCharCode(...header.subarray(0, 32))
  if (header[0] === 255 && header[1] === 216 && header[2] === 255) return ['JPEG', 'JPEG']
  if (ascii.startsWith('\x89PNG\r\n\x1a\n')) return ['PNG', 'DEFLATE']
  if (/^GIF8[79]a/.test(ascii)) return ['GIF', 'LZW']
  if (ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WEBP') {
    const chunk = ascii.slice(12, 16)
    return ['WebP', chunk === 'VP8 ' ? 'VP8' : chunk === 'VP8L' ? 'VP8L' : undefined]
  }
  if (/^....ftyp(avi[fs])/.test(ascii)) return ['AVIF', 'AV1']
  if (ascii.startsWith('BM')) return ['BMP', undefined]
}

// A truncated fast-start movie may still expose a perfectly readable prefix.
// Check container boundaries before reporting a partial duration as a full one.
async function checkBoundaries(file: File, header: Uint8Array, signal: AbortSignal) {
  const signature = String.fromCharCode(...header)
  if (
    signature.startsWith('RIFF') &&
    header.length >= 12 &&
    new DataView(header.buffer).getUint32(4, true) + 8 > file.size
  ) {
    throw new InspectError('corrupt')
  }
  if (signature.slice(4, 8) !== 'ftyp') return
  let offset = 0
  // Only scan top-level boxes and cap reads on unusual fragmented files.
  for (let i = 0; i < 256 && offset + 8 <= file.size; i++) {
    signal.throwIfAborted()
    const view = new DataView(await file.slice(offset, offset + 16).arrayBuffer())
    let size = view.getUint32(0)
    if (size === 0) return
    if (size === 1) {
      if (view.byteLength < 16) throw new InspectError('corrupt')
      size = Number(view.getBigUint64(8))
      if (size < 16) throw new InspectError('corrupt')
    }
    if (size < 8 || offset + size > file.size) throw new InspectError('corrupt')
    offset += size
  }
}
function selectedTags(tags: Record<string, unknown> | undefined, map: Record<string, Key>) {
  const fields: Field[] = []
  if (tags)
    for (const [key, id] of Object.entries(map)) {
      let value = tags[key]
      if (value instanceof Date && isFinite(+value)) value = value.toISOString()
      if (typeof value === 'string') value = value.replaceAll('\0', '').trim().slice(0, 1024)
      if (typeof value === 'number' || (typeof value === 'string' && value))
        fields.push(field(id, value))
    }
  return fields
}
function dimensions(width: number, height: number) {
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)
  const d = gcd(width, height)
  return [
    field('resolution', d ? width + ' × ' + height : null),
    field('ratio', d ? width / d + ':' + height / d : null, undefined, true),
  ]
}

async function inspectImage(media: Inspection, format: (string | undefined)[], fileFields: Field[]) {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(media.file)
  } catch {
    throw new InspectError('badImage')
  }
  const { width, height } = bitmap
  bitmap.close()
  media.width = width
  media.height = height
  fileFields.push(field('container', format[0]))
  const tags = await exifr
    .parse(media.file, {
      gps: false,
      reviveValues: false,
      translateValues: false,
      pick: [
        'Make',
        'Model',
        'LensModel',
        'DateTimeOriginal',
        'Software',
        'Artist',
        'Copyright',
        'ISO',
        'FNumber',
        'ExposureTime',
        'FocalLength',
        'Orientation',
        'ColorSpace',
      ],
    })
    .catch(() => undefined)
  media.metadata = selectedTags(tags, {
    Make: 'make',
    Model: 'model',
    LensModel: 'lens',
    DateTimeOriginal: 'captured',
    Software: 'software',
    Artist: 'artist',
    Copyright: 'copyright',
    ISO: 'iso',
    FNumber: 'aperture',
    ExposureTime: 'exposure',
    FocalLength: 'focal',
    Orientation: 'orientation',
    ColorSpace: 'colorCode',
  })
  media.groups.push({
    title: 'image',
    fields: [
      field('codec', format[1]),
      ...dimensions(width, height),
      field('pixels', (width * height) / 1e6, 'MP', true),
    ],
  })
  return media
}
async function indexVideo(track: InputVideoTrack) {
  const result: number[] = []
  for await (const packet of new EncodedPacketSink(track).packets(undefined, undefined, {
    metadataOnly: true,
  })) {
    if (result.length >= 36000 || !Number.isFinite(packet.timestamp)) return
    result.push(packet.timestamp)
  }
  result.sort((a, b) => a - b)
  if (
    result.length === 0 ||
    Math.abs(result[0]) > 1e-6 ||
    result.some((t, i) => i > 0 && t - result[i - 1] < 0.00001)
  )
    return
  return result
}
const codecNames: Record<string, string> = {
  avc: 'H.264 / AVC',
  hevc: 'H.265 / HEVC',
  av1: 'AV1',
  vp9: 'VP9',
  vp8: 'VP8',
}
const codecName = (name: string | null) => (name ? (codecNames[name] ?? name.toUpperCase()) : null)

async function audioAnalysis(media: Inspection, rate: number, channels: number) {
  if (
    media.file.size > 64 * 1024 ** 2 ||
    rate * channels * media.duration > 48e6 ||
    rate < 8000 ||
    rate > 96000
  ) {
    media.warning = 'audioLimit'
    return
  }
  try {
    const data = await new OfflineAudioContext(1, 1, rate).decodeAudioData(
      await media.file.arrayBuffer(),
    )
    const audio = (media.audio = envelope(data.getChannelData(0), data.sampleRate))
    const level = (id: Key, x: number) =>
      x > 0 ? field(id, 20 * Math.log10(x), 'dBFS') : field(id, '−∞ dBFS')
    media.groups.push({
      title: 'channelOne',
      fields: [
        level('peak', audio.peak),
        level('rms', audio.rms),
        field('sampleCount', audio.samples.length),
      ],
    })
  } catch {
    media.warning = 'audioError'
  }
}

async function inspectTracks(
  media: Inspection,
  input: Input,
  fileFields: Field[],
  signal: AbortSignal,
) {
  if (!(await input.canRead())) throw new InspectError('unsupported')
  const format = await input.getFormat()
  const video = await input.getPrimaryVideoTrack(),
    audio = await input.getPrimaryAudioTrack()
  if (!video && !audio) throw new InspectError('noTracks')
  const primary = video ?? audio!
  const packet = await new EncodedPacketSink(primary).getFirstPacket()
  if (!packet?.data.length) throw new InspectError('corrupt')
  const duration = await input.computeDuration()
  if (!Number.isFinite(duration) || duration <= 0) throw new InspectError('corrupt')
  media.duration = duration
  media.kind = video ? 'video' : 'audio'
  fileFields.push(
    field('container', format.name),
    field('duration', duration, 's'),
    field('bitrate', (media.file.size * 8) / duration, 'bit/s', true),
  )
  const tags = await input.getMetadataTags().catch(() => undefined)
  media.metadata = selectedTags(tags, {
    title: 'title',
    artist: 'artist',
    album: 'album',
    description: 'description',
    genre: 'genre',
    date: 'date',
    creationTime: 'created',
    comment: 'comment',
  })
  media.metadata.push(
    ...selectedTags(tags?.raw, { '©too': 'encoder', ISFT: 'encoder', ENCODER: 'encoder' }),
  )
  signal.throwIfAborted()
  if (video) {
    media.video = video
    // The primary video may start after zero. Only use this offset for estimates.
    if (packet.timestamp > 0 && packet.timestamp < duration) media.videoStart = packet.timestamp
    const width = (media.width = await video.getDisplayWidth())
    const height = (media.height = await video.getDisplayHeight())
    const stats = await video.computePacketStats(240, { metadataOnly: true }).catch(() => null)
    media.fps = stats?.averagePacketRate
    if (!Number.isFinite(media.fps) || !media.fps || media.fps < 1 || media.fps > 1000)
      media.fps = undefined
    if (duration * (media.fps ?? 0) <= 40000)
      media.times = await indexVideo(video).catch(() => undefined)
    const color = await video.getColorSpace().catch(() => null)
    media.groups.push({
      title: 'video',
      fields: [
        field('codec', codecName(await video.getCodec())),
        ...dimensions(width, height),
        field('rate', media.fps, 'fps', true),
        field('frames', media.times?.length, undefined, true),
        field('color', color?.primaries),
        field('rotation', await video.getRotation(), '°'),
      ],
    })
    media.metadata.push(
      field('videoId', await video.getCodecParameterString().catch(() => null)),
      field('videoTracks', (await input.getVideoTracks()).length),
    )
  }
  if (audio) {
    const channels = await audio.getNumberOfChannels(),
      rate = await audio.getSampleRate()
    media.groups.push({
      title: 'audio',
      fields: [
        field('codec', codecName(await audio.getCodec())),
        field('sampleRate', rate, 'Hz'),
        field('channels', channels),
      ],
    })
    media.metadata.push(
      field('audioId', await audio.getCodecParameterString().catch(() => null)),
      field('audioTracks', (await input.getAudioTracks()).length),
    )
    if (!video) {
      signal.throwIfAborted()
      await audioAnalysis(media, rate, channels)
    }
  } else media.groups.push({ title: 'audio', fields: [field('audioTracks', 0)] })
  return media
}

export async function inspect(file: File, sample: boolean, signal: AbortSignal) {
  if (!file.size) throw new InspectError('emptyFile')
  const header = new Uint8Array(await file.slice(0, 32).arrayBuffer())
  await checkBoundaries(file, header, signal)
  const image = imageType(header)
  const fields = [field('name', file.name), field('size', file.size, 'B')]
  const media: Inspection = {
    kind: 'image',
    file,
    sample,
    groups: [{ title: 'file', fields }],
    metadata: [],
    width: 0,
    height: 0,
    duration: 0,
  }
  signal.throwIfAborted()
  if (image) await inspectImage(media, image, fields)
  else {
    if (/^\s*(#EXTM3U|<|\{|\[playlist\])/i.test(String.fromCharCode(...header)))
      throw new InspectError('unsupported')
    const input = (media.input = new Input({ source: new BlobSource(file), formats }))
    signal.addEventListener('abort', () => input.dispose(), { once: true })
    try {
      await inspectTracks(media, input, fields, signal)
    } catch (error) {
      input.dispose()
      throw error instanceof InspectError ? error : new InspectError('corrupt')
    }
  }
  if (!sample && file.lastModified > 0 && file.lastModified <= 8.64e15)
    media.metadata.unshift(field('modified', new Date(file.lastModified).toISOString()))
  media.metadata.unshift(field('mime', file.type, undefined, true))
  return media
}
