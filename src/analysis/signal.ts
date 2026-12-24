// Waveform envelopes and Hann-windowed, single-sided FFT of channel 1.
export type AudioDataSet = {
  samples: Float32Array
  rate: number
  envelope: Float32Array
  peak: number
  rms: number
}
export function envelope(samples: Float32Array, rate: number, bins = 2048): AudioDataSet {
  const envelope = new Float32Array(bins)
  let peak = 0,
    sum = 0
  for (let i = 0; i < samples.length; i++) {
    const magnitude = Math.abs(samples[i])
    const bin = Math.floor((i * bins) / samples.length)
    envelope[bin] = Math.max(envelope[bin], magnitude)
    peak = Math.max(peak, magnitude)
    sum += magnitude * magnitude
  }
  return { samples, rate, envelope, peak, rms: Math.sqrt(sum / samples.length) }
}
export function spectrum({ samples, rate }: AudioDataSet, seconds: number) {
  const n = 4096,
    re = new Float64Array(n),
    im = new Float64Array(n)
  const offset = Math.max(0, Math.min(samples.length - n, Math.round(seconds * rate) - n / 2))
  for (let i = 0; i < n; i++)
    re[i] = (samples[offset + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)))
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    while (j & bit) {
      j ^= bit
      bit >>= 1
    }
    j ^= bit
    if (i < j) [re[i], re[j]] = [re[j], re[i]]
  }
  for (let len = 2; len <= n; len *= 2) {
    for (let j = 0; j < len / 2; j++) {
      const a = (-2 * Math.PI * j) / len,
        x = Math.cos(a),
        y = Math.sin(a)
      for (let i = j; i < n; i += len) {
        const k = i + len / 2,
          u = x * re[k] - y * im[k],
          v = x * im[k] + y * re[k]
        re[k] = re[i] - u
        im[k] = im[i] - v
        re[i] += u
        im[i] += v
      }
    }
  }
  const db = new Float32Array(n / 2)
  let peak = 0
  for (let i = 0; i < db.length; i++) {
    const amplitude = (Math.hypot(re[i], im[i]) * (i ? 4 : 2)) / (n - 1)
    db[i] = Math.max(-100, 20 * Math.log10(amplitude))
    if (db[i] > db[peak]) peak = i
  }
  return { db, frequency: db[peak] > -100 ? (peak * rate) / n : null }
}
