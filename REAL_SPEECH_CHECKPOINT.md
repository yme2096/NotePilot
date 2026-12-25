# Real speech repair checkpoint — 2026-12-22

**Release blocked. Do not merge or deploy.** This is a private-recording diagnostic;
no audio, individual reference or private model transcript is committed.

## Evidence
- User-supplied 15.06-second WebM/Opus: 48 kHz mono, 223,811 bytes.
- FFmpeg decode to 16 kHz mono Float32: 240,960 samples, all finite, peak
  0.97597, RMS 0.08408; first second silent, later substantial signal.
- Transformers.js 3.8.1 ONNX q8 CPU (not browser WASM): all three Tiny/Base/Small
  failed to reproduce the reported subject on this file. Tiny and Small emitted
  sound-label-only captions; Base produced unrelated dialogue. Normalization
  changed the hallucinations but did not fix recognition. Energy-based coverage
  of word-bearing timestamps was 0% for sound-label-only results, about 2.5%
  for Tiny's short conditioned caption and 36.2% for Base. The proposed gate
  flags all these cases. This is a heuristic, not verified speech alignment.
- Transformers.js logs and source confirm omitted language **defaults to English**
  (language detection is not implemented in 3.8.1). The previous UI's Auto
  detect label was misleading. Faster-Whisper CPU int8 Base/Small/Medium
  independently preferred Telugu on the uploaded audio (about 99% detector
  probability); generated inconsistent text, including unexpected scripts.
  A model's language probability does not establish the actual spoken words.
- Exact WER/CER for private clip is not measurable until a human reference is
  available. It is not established that this is the original longer failing
  recording or that the audio is a NotePilot explanation. Browser decoding
  comparison was blocked by missing Chromium binary and failed browser download.
- The prior PR CI run 50999847437 passed frontend build/unit tests, the Docker
  build and account isolation smoke; the real browser notes step timed out
  after 240 s while displaying model download 100%. Extension checks were skipped.

## Models and quality
Public-domain JFK control: Base CPU q8 reproduced the reference words. Qwen
0.5B CPU q4 generated a topically related draft but did not supply a timestamp
itself. On a separate authored NotePilot meeting transcript with known facts,
Qwen 0.5B invented a dedicated API, a Saturday deadline, and changed the zero-cost
budget, and several modes omitted details or ended mid-sentence. Therefore neither
the notes model nor the user recording meets release acceptance.

The browser model choices remain experimental; Base is a provisional English
default, Small an experimental multilingual choice. No final model is selected.
No inference used a paid API. All model inputs stayed in the diagnostic workspace.

## Implemented safeguards
- Preserve new media before decode; failed or cancelled retries retain previous
  transcript/notes; no failed partial replacement; explicit review for coverage issue.
- Screen raw PCM before normalization and model load. Do not apply unnecessary
  gain to normal-level windows.
- Detect sound-label-only output, repeated tokens/sentences, invalid timestamps,
  malformed text, unexpected dominant Indic/other script and poor energy coverage.
- Explicit language selection both initial and retry; no false auto-detect label.
- Reject empty/non-assistant/placeholder/prompt-echo notes and basic unsupported
  weekdays/quantities; distinguish unverified drafts from extractive output;
  source section timestamps; distinct mode instructions and custom focus/length.
  These checks are not semantic factuality certification.
- Added local diagnostic script: from web/ run
  `node scripts/quality-audio.mjs /private/recording.weba /private/reference.txt english`
  (requires ffmpeg and npm install; use actual spoken language). Reports
  per-model raw/normalized CPU WER/CER, time, resident memory, quality and coverage.
  Do not commit the private audio/reference or the printed outputs.

## Release gates outstanding
Actual reference and physical recording checks; browser PCM reproduction; true
language detection/mixed-language support; representative Indian English, Hindi,
Telugu and code-mixed benchmarks; robust VAD, long audio verification; truthful
notes model; full CI, extension compatibility and production smoke. The existing
Render Free and Neon Free resources are unchanged. Cost incurred: ₹0.

## Public benchmark results (completed)
Three FLEURS validation clips each from en_us, hi_in, te_in, 27 model/clip
combinations. Dataset supplied references (not independently re-listened).
Mean per-clip WER/CER, native CPU ONNX q8, raw FFmpeg PCM, explicit language.
WER can exceed 100% because insertions count as errors. RSS is process memory
including models/cache, not peak browser memory. English en_us is not proof
of Indian-English accuracy.

| Model | en_us WER/CER | hi_in WER/CER | te_in WER/CER | mean inference seconds en/hi/te | max sampled RSS MB |
|---|---:|---:|---:|---:|---:|
| Tiny | 11.5 / 5.1% | 102.1 / 134.6% | 904.8 / 589.2% | 2.48 / 3.47 / 13.69 | 692 |
| Base | 8.2 / 3.4% | 102.5 / 116.4% | 281.0 / 705.1% | 2.08 / 3.11 / 12.91 | 1072 |
| Small | 10.2 / 3.7% | 53.3 / 29.5% | 100.0 / 99.7% | 3.38 / 9.14 / 30.51 | 1981 |

All Hindi/Telugu acceptance gates failed. Repetition was visible within individual
segments, including malformed decoder text; the new tests cover these patterns.
The separate 1.5B notes model attempt was killed (exit 137) while other workloads
were running; no output was scored. Local Qwen 0.5B tested six output modes on
the authored meeting transcript and failed factuality. Unit tests on available
source: 27 passed; TypeScript and Vite production build passed. Earlier full
CI and local browser runtime remain blocked, not passed. CI now aggregates
speech-quality failures and requires measured thresholds rather than only logging
them; the synthetic repeated-clip timing test accepts an expected review warning
but still checks preserved timestamps and markers.

### Follow-up notes model experiment
A serial retry of Qwen2.5-1.5B-Instruct q4 completed one controlled Minutes of
Meeting draft in 17.88 s with sampled RSS 4,996 MB, but fabricated an action
to consider a paid API budget, omitted the stated owner and truncated the
final list. It is not selected either. With the new mode-specific prompts,
0.5B still invented three attendees and executive roles and a cloud-platform
history on the authored transcript. The action-item draft was rejected by the
new unsupported-weekday guard. Additional placeholder, truncated-list and
unsupported-timestamp safeguards now reject some of those real failure patterns.
These checks cannot certify factuality or prevent every invented person.
28 available local tests and the frontend build passed after this change.
