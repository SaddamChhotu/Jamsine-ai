"""Single offline speech job. PCM and text travel only over stdio."""
import os
import sys
import json
import site
import time
from pathlib import Path

def speak():
    import base64
    import hashlib
    text = sys.stdin.buffer.read(2049).decode('utf-8').strip()
    if not text or len(text) > 320:
        return {'ok': False, 'code': 'tts'}
    folder = Path.home()/'.cache'/'jasmine-voice'/'hi_IN-pratham-medium'
    model = folder/'hi_IN-pratham-medium.onnx'
    config = folder/'hi_IN-pratham-medium.onnx.json'
    for file, digest in ((model, '169964b0871667f6793416d4b35e97357a68ba1ad01df8580c28048989ee7693'),
                         (config, 'b68edd2cd7950dd436314013b7cd12e9699e5a3f6fe5af5af94294cf6aa7b9fd')):
        with file.open('rb') as stream:
            if hashlib.file_digest(stream, 'sha256').hexdigest() != digest:
                return {'ok': False, 'code': 'tts'}
    from piper import PiperVoice
    voice = PiperVoice.load(model, config_path=config, use_cuda=False)
    pcm = bytearray()
    for chunk in voice.synthesize(text):
        if chunk.sample_rate != 22050 or len(pcm)+len(chunk.audio_int16_bytes) > 22050*2*45:
            return {'ok': False, 'code': 'tts'}
        pcm.extend(chunk.audio_int16_bytes)
    return {'ok': bool(pcm), 'pcm': base64.b64encode(pcm).decode('ascii')}

HINDI_HINT = ('हिंदी में बातचीत। अभी समय क्या है? कितने बजे हैं? आज की तारीख और दिन। '
              'समय बताओ। कौन सा दिन है? जोड़, घटा, गुणा, भाग। योजना, गिनो, मदद।')

def hindi_speech(samples):
    # Keep all pauses inside the utterance. Only trim outside the detected speech.
    import numpy as np
    from faster_whisper.vad import VadOptions, get_speech_timestamps
    samples = samples - samples.mean()
    peak = float(np.max(np.abs(samples)))
    if peak < .008:
        return None
    samples = np.clip(samples * min(5., .8/peak), -1., 1.)
    regions = get_speech_timestamps(samples, VadOptions(
        threshold=.35, min_speech_duration_ms=120, speech_pad_ms=350))
    if not regions:
        return None
    return samples[regions[0]['start']:regions[-1]['end']]

def run():
    started = time.monotonic()
    # The installed interpreter is isolated from cwd and PYTHONPATH. The owner's
    # installed optional ASR wheels are under its version-specific user site.
    user_packages = Path(site.getusersitepackages())
    if user_packages.is_dir():
        sys.path.append(str(user_packages))
    os.environ.update(HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1', HF_HUB_DISABLE_TELEMETRY='1',
                      TOKENIZERS_PARALLELISM='false', OMP_NUM_THREADS='2')
    language = sys.argv[1]
    if language == 'speak-hi':
        return speak()
    if language not in ('hi','en'):
        return {'ok':False,'code':'audio'}
    raw = sys.stdin.buffer.read(256001)
    if len(raw) < 6400 or len(raw)>256000 or len(raw)%2:
        return {'ok':False,'code':'audio'}
    hub = Path.home()/'.cache'/'huggingface'/'hub'
    required = ('model.bin','config.json','tokenizer.json','vocabulary.txt')
    sizes = ('tiny',)
    if language == 'hi':
        sizes = ('base', 'tiny') if 'low-memory' in sys.argv[2:] else ('small', 'base', 'tiny')
    for size in sizes:
        model_dir = hub/('models--Systran--faster-whisper-'+size)/'snapshots'
        paths = [d for d in sorted(model_dir.glob('*')) if all((d/f).is_file() for f in required)]
        if paths:
            break
    if not paths:
        return {'ok':False,'code':'model'}
    try:
        import numpy as np
        from faster_whisper import WhisperModel
    except Exception:
        return {'ok':False,'code':'python'}
    samples = np.frombuffer(raw,dtype='<i2').astype('float32')/32768.0
    if float(np.max(np.abs(samples))) < .008:
        return {'ok':False,'code':'silent'}
    if language == 'hi':
        samples = hindi_speech(samples)
        if samples is None:
            return {'ok':False,'code':'silent'}
    model = WhisperModel(str(paths[-1]),device='cpu',compute_type='int8',cpu_threads=4 if size=='small' else 2,
                         num_workers=1,local_files_only=True)
    ready = time.monotonic()
    prompt = HINDI_HINT if language == 'hi' else None
    parts,_ = model.transcribe(samples,language=language,beam_size=3,temperature=0,
                               condition_on_previous_text=False,without_timestamps=True,initial_prompt=prompt)
    text = ' '.join(p.text.strip() for p in parts if p.no_speech_prob < .75).strip()[:240]
    return {'ok':bool(text),'text':text,'model':size,'code':'' if text else 'silent',
            'loadMs':round((ready-started)*1000),'asrMs':round((time.monotonic()-ready)*1000)}

if __name__ == '__main__':
    try:
        response = run()
    except Exception:
        response = {'ok':False,'code':'failed'}
    print(json.dumps(response,ensure_ascii=True))
