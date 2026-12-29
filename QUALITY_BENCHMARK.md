# NotePilot speech and notes quality acceptance protocol

## Evidence and scope
The reported failure is four identical unrelated sentences at 0, 6, 12 and 18 seconds instead of the user's NotePilot explanation. The original recorded audio and verified reference transcript have **not** been supplied, so that exact failure cannot yet be acoustically reproduced, scored or claimed resolved.

### Code-level defects confirmed on 2026-12-22
- The previous worker transcribed every window containing *any* nonzero audio sample. Background noise, codec artifacts and silence were passed to Whisper.
- The default speech model was `whisper-tiny` regardless of suitability. A previous limited FLEURS validation documented 11.5% English, 52.2% Hindi and 100% Telugu mean WER across three clips each (not representative accent benchmarks).
- No final transcript quality gate caught recurring unrelated sentences before notes generation.
- `generate()` explicitly labeled copied source excerpts `Detailed notes` and `Transcript highlights`; `Xenova/flan-t5-small` used 950-character fragments and 155 output tokens, insufficient evidence for comprehensive notes.
- This is evidence of failure-prone design, **not proof of what acoustically caused this user's exact recording to fail.**

### Quality repair branch
`fix/transcription-notes-quality` is review-only until real recordings, accent tests and notes-factuality checks pass. It adds low-level signal conditioning, energy-based silence gating (not a trained VAD), 28-second overlapping chunks, independent PCM views, repetition/timestamp quality checks, explicit transcript retry, quality modes, and experimental browser-local Qwen2.5-0.5B-Instruct drafting in place of FLAN-T5-small. Extractive source excerpts are labeled separately; unresolved transcript warnings block notes generation. It does not delete repeated speech. No paid API or GPU is required.

## Reproducible benchmark
Maintain an authorized set with verified references for Indian-accented English, Hindi, Telugu, English/Telugu code switching, microphone, tab audio, mixed capture, project explanations, lectures and meetings. Include 1/5/15/30/60 minute recordings, silence and controlled noise. Keep user recordings private and use only consented test fixtures.

For each fixture, record source, consent, transcription reference, language, device model, browser version, sample rate, model revision, wall time, peak RAM, segment timings and notes quality ratings. Report `wordErrorRate` and `characterErrorRate` from `web/src/quality-metrics.ts`, plus omissions, suspected hallucinations, suspicious duplicates and factual grounding after listening to audio. Report per-sample results and mean; **do not count nonempty text or passing unit tests as accuracy.**

Proposed release targets (NOT measured achievements):
- English Indian accents: WER <= 15%; Hindi and Telugu: WER <= 25%; code-mixed: WER <= 30% on representative consented evaluation sets.
- Silence: zero invented transcript segments; repetitive hallucinations flagged before notes.
- No lost speech at chunk boundaries, no dropped source audio, and no unacknowledged failed segment.
- Major topic coverage >= 90% and correctly grounded named entities, numbers, decisions and actions >= 95% on human-scored note fixtures.
- No false invented meeting owner, deadline, decision or topic; manually inspect every generated output from the acceptance set.
- Record actual browser memory and inference duration on Windows 11 Intel i5/16 GB; accurate and multilingual modes may be too slow for real-time use.

## Stop conditions and limitations
**Do not deploy** changes to the production Render service or merge existing draft PR #1 while the real-audio quality gate remains unsatisfied. Current Render auto-deploys **main**; review branch pushes do not change production. Preserve existing Neon database. A written user recording is necessary to isolate the specific failure. A green extension test proves audio transfer, not transcript content quality. Local Qwen drafting is **experimental** until meaningful real-transcript notes are measured. Silent audio and repeat detection are heuristics, not perfect VAD or speech recognition guarantees.

## Follow-up evidence
The uploaded 15.06-second recording was processed locally and is not part of this
repository. See REAL_SPEECH_CHECKPOINT.md for the CPU model comparison, real
failure evidence, and remaining acceptance gates. The WER/CER release targets
remain unchanged; do not interpret detected language or nonempty notes as accuracy.
