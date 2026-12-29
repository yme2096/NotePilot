// Browser-side PCM conditioning. Whisper receives 16-kHz mono floating-point audio.
export function normalizeSpeech(samples: Float32Array) {
  if (!samples.length) return samples
  let dc = 0
  for (const v of samples) {
    if (!Number.isFinite(v)) throw new Error('Audio contains invalid PCM samples.')
    dc += v
  }
  dc /= samples.length
  let energy = 0, peak = 0
  for (const v of samples) {
    const centered = v-dc
    energy += centered*centered
    peak=Math.max(peak,Math.abs(centered))
  }
  const rms=Math.sqrt(energy/samples.length)
  if (peak < 0.0001 || rms < 0.00005) return new Float32Array(samples.length)
  // No aggressive silence amplification; cap both peak and overall gain.
  const gain=Math.max(0.1,Math.min(8,0.07/Math.max(rms,0.001),0.93/peak))
  if (Math.abs(dc)<0.00001 && gain>0.98 && gain<1.02) return samples
  const output=new Float32Array(samples.length)
  for(let i=0;i<samples.length;i++)output[i]=Math.max(-1,Math.min(1,(samples[i]-dc)*gain))
  return output
}
