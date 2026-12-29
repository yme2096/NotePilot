"""Reproduce distinct 30/60-minute public LibriSpeech recognition benchmarks.
Requires FFmpeg, sherpa-onnx, numpy, rapidfuzz and the native int8 Parakeet v2 model.
Use OpenSLR LibriSpeech test-clean and csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8.
"""
import argparse, array, json, pathlib, re, subprocess, time
import numpy as np
import sherpa_onnx as sherpa
from rapidfuzz.distance import Levenshtein

p=argparse.ArgumentParser(description=__doc__)
p.add_argument('--librispeech',type=pathlib.Path,required=True)
p.add_argument('--model',type=pathlib.Path,required=True)
p.add_argument('--output',type=pathlib.Path,required=True)
p.add_argument('--threads',type=int,default=4)
args=p.parse_args()
args.output.mkdir(parents=True,exist_ok=True)
refs={}
for f in sorted(args.librispeech.rglob('*.trans.txt')):
    for line in f.read_text().splitlines():
        key,value=line.split(' ',1);refs[key]=value
samples=array.array('h'); used=[]
for key,text in refs.items():
    path=args.librispeech.joinpath(*key.split('-')[:2],key+'.flac')
    if not path.exists():continue
    a=array.array('h',subprocess.check_output(['ffmpeg','-v','error','-i',str(path),'-ac','1','-ar','16000','-f','s16le','-']))
    if len(samples)+len(a)>3600*16000:break
    start=len(samples)/16000;samples.extend(a);used.append(dict(start=start,end=len(samples)/16000,text=text))
if not used or used[-1]['end']<3500:raise SystemExit('Need at least 3500 seconds of distinct speech')
samples.extend(array.array('h',[0])*(3600*16000-len(samples)))
audio=args.output/'real-hour.ogg'
subprocess.run(['ffmpeg','-y','-v','error','-f','s16le','-ar','16000','-ac','1','-i','-','-c:a','libopus','-b:a','32k',str(audio)],input=samples.tobytes(),check=True)
(args.output/'browser-manifest.json').write_text(json.dumps([dict(audio=str(audio.resolve()),utterances=used)]))
r=sherpa.OfflineRecognizer.from_transducer(encoder=str(args.model/'encoder.int8.onnx'),decoder=str(args.model/'decoder.int8.onnx'),joiner=str(args.model/'joiner.int8.onnx'),tokens=str(args.model/'tokens.txt'),num_threads=args.threads,model_type='nemo_transducer')
a=np.array(samples,dtype=np.float32)/32768
allwords=[];t=time.monotonic()
for start in range(0,len(a),28*16000):
    end=min(start+28*16000,len(a));rs=max(0,start-2*16000);re_=min(len(a),end+2*16000)
    st=r.create_stream();st.accept_waveform(16000,a[rs:re_]);r.decode_stream(st)
    result=st.result;words=[]
    for token,ts,d in zip(result.tokens,result.timestamps,result.durations):
        ts+=rs/16000
        if token.startswith(' ') or not words:words.append([token.strip(),ts,ts+d])
        else:words[-1][0]+=token;words[-1][2]=ts+d
    allwords.extend(w for w in words if start/16000<=(w[1]+w[2])/2<end/16000)
    if start//(28*16000)%20==0:print('progress',start/16000,flush=True)
def norm(text):return re.findall(r'[a-z0-9]+',text.lower())
scores=[]
for limit in [1800,3600]:
    selected=[x for x in used if x['end']<=limit]
    cutoff=selected[-1]['end'];ref=norm(' '.join(x['text'] for x in selected))
    hyp=norm(' '.join(w[0] for w in allwords if w[2]<=cutoff))
    ops=Levenshtein.editops(ref,hyp)
    scores.append(dict(minutes=limit/60,utterances=len(selected),reference_words=len(ref),hypothesis_words=len(hyp),wer=len(ops)/len(ref),cer=Levenshtein.distance(''.join(ref),''.join(hyp))/len(''.join(ref)),insertions=sum(o.tag=='insert' for o in ops),deletions=sum(o.tag=='delete' for o in ops),substitutions=sum(o.tag=='replace' for o in ops)))
report=dict(scores=scores,inference_seconds=time.monotonic()-t)
try:
    import resource
    report['peak_rss_kib']=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
except ImportError:pass
print(json.dumps(report,indent=2))
(args.output/'native-results.json').write_text(json.dumps(report,indent=2))
if any(s['wer']>.15 for s in scores):raise SystemExit('WER threshold failed')
