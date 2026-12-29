"""Optional local benchmark. pip install faster-whisper; install ffmpeg.
No third-party inference calls: only public model/dataset downloads.
Use --audio for a local private clip (never commit audio or resulting text).
"""
import argparse
import json
import subprocess
import tempfile
import time
import urllib.request
from pathlib import Path
import numpy as np
from faster_whisper import WhisperModel

parser = argparse.ArgumentParser()
parser.add_argument("--model", default="turbo")
parser.add_argument("--audio", type=Path)
parser.add_argument("--language", default="en")
parser.add_argument("--clips", type=int, default=3)
parser.add_argument("--threads", type=int, default=4)
args = parser.parse_args()
model = WhisperModel(args.model, device="cpu", compute_type="int8", cpu_threads=args.threads)

def transcribe(path, lang, vad=True):
    # Independently decode the original container; PyAV is not used here.
    pcm = np.frombuffer(subprocess.check_output([
        "ffmpeg", "-v", "error", "-i", str(path), "-f", "f32le",
        "-ac", "1", "-ar", "16000", "-"
    ]), dtype="<f4")
    start = time.monotonic()
    segments, info = model.transcribe(pcm, language=lang, vad_filter=vad,
        beam_size=5, temperature=0, condition_on_previous_text=False)
    output = [{"start": s.start, "end": s.end, "text": s.text,
        "avg_logprob": s.avg_logprob, "no_speech_prob": s.no_speech_prob} for s in segments]
    return {"seconds": round(time.monotonic()-start, 3), "audio_seconds": len(pcm)/16000,
            "segments": output, "hyp": " ".join(s["text"] for s in output)}

if args.audio:
    for vad in (False, True):
        print(json.dumps({"model": args.model, "vad": vad, **transcribe(args.audio,args.language,vad)}, ensure_ascii=False), flush=True)
else:
    with tempfile.TemporaryDirectory() as temporary:
        for config, language in [("en_us","en"),("hi_in","hi"),("te_in","te")]:
            url = f"https://datasets-server.huggingface.co/first-rows?dataset=google%2Ffleurs&config={config}&split=validation"
            with urllib.request.urlopen(url, timeout=60) as response:
                rows = json.load(response)["rows"][:args.clips]
            for row in rows:
                path = Path(temporary) / f"{config}-{row['row_idx']}.wav"
                urllib.request.urlretrieve(row["row"]["audio"][0]["src"], path)
                print(json.dumps({"lang": language, "ref": row["row"]["transcription"],
                    "row": row["row_idx"], **transcribe(path,language)}, ensure_ascii=False), flush=True)
