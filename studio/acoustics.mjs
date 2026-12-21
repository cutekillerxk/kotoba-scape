// Approximate voiced fundamental frequency from the decoded recording. Use
// overlapping 40 ms windows. Leave unvoiced / unreliable frames unconnected.
function frequency(frame, rate) {
  let mean = 0
  for (const x of frame) mean += x
  mean /= frame.length
  let energy = 0
  for (let j = 0; j < frame.length; j++) {
    frame[j] -= mean
    energy += frame[j] * frame[j]
  }
  if (energy / frame.length < 0.000064) return null
  const first = Math.floor(rate / 500)
  const last = Math.ceil(rate / 80)
  const correlation = new Float32Array(last + 2)
  let best = 0
  for (let lag = first - 1; lag <= last + 1; lag++) {
    let xy = 0,
      xx = 0,
      yy = 0
    for (let j = lag; j < frame.length; j++) {
      const x = frame[j],
        y = frame[j - lag]
      xy += x * y
      xx += x * x
      yy += y * y
    }
    const c = xy / Math.sqrt(xx * yy || 1)
    correlation[lag] = c
    if (c > best) best = c
  }
  const threshold = Math.max(0.66, best * 0.91)
  for (let lag = first; lag <= last; lag++) {
    const a = correlation[lag - 1],
      b = correlation[lag],
      c = correlation[lag + 1]
    if (b < threshold || b <= a || b < c) continue
    const refined = lag + (0.5 * (a - c)) / (a - 2 * b + c)
    const hz = rate / refined
    if (hz >= 80 && hz <= 500) return Math.round(hz)
  }
  return null
}
// Reject isolated estimates and abrupt octave errors at the edges of
// voiced segments. Require three neighbouring frames that agree locally.
export function stablePitch(pitch) {
  let start = 0
  for (let i = 1; i <= pitch.length; i++) {
    const a = pitch[i - 1].hz,
      b = pitch[i]?.hz
    if (a && b && Math.max(a, b) / Math.min(a, b) <= 1.2) continue
    if (i - start < 3) for (let n = start; n < i; n++) pitch[n].hz = null
    start = i
  }
  return pitch
}
export function analyse(samples, sampleRate) {
  if (!(sampleRate >= 8000 && sampleRate <= 192000) || !samples.length)
    throw Error('无法分析空白音轨或无效采样率')
  const stride = Math.max(1, Math.floor(sampleRate / 8000)),
    rate = sampleRate / stride
  const duration = samples.length / sampleRate
  const pcm = new Float32Array(Math.floor(samples.length / stride))
  const peaks = new Float32Array(260)
  for (let i = 0; i < samples.length; i++) {
    const value = samples[i]
    const bin = Math.floor((i * peaks.length) / samples.length)
    peaks[bin] = Math.max(peaks[bin], Math.abs(value))
    if (i < pcm.length * stride) pcm[Math.floor(i / stride)] += value / stride
  }
  const pitch = []
  const size = Math.round(rate * 0.04),
    step = Math.round(rate * 0.01)
  for (let start = 0; start + size <= pcm.length; start += step) {
    pitch.push({
      time: (start + size / 2) / rate,
      hz: frequency(pcm.slice(start, start + size), rate),
    })
  }
  return { duration, peaks, pitch: stablePitch(pitch) }
}
