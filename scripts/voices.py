# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["supertonic==1.3.1"]
# ///
"""Generate compact, offline Cube Buddy voice packs. Run via `npm run voices`."""

import argparse
import hashlib
import json
import subprocess
from pathlib import Path

import numpy as np
from supertonic import TTS

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.voice-cache'
OUTPUT = ROOT / 'src/voices'
LANGS = ('en', 'de')
MODEL = 'supertonic-3'
STEPS = 12


def encode(audio, rate):
    # Trim only outer silence. Leave margins for quiet consonants and breaths.
    audio = audio.flatten()
    active = np.flatnonzero(np.abs(audio) > np.max(np.abs(audio)) * 0.005)
    if not len(active):
        raise ValueError('Silent recording')
    audio = audio[max(0, active[0] - rate // 12) : active[-1] + rate // 8]
    # MP3 plays through Web Audio even on older Safari without Ogg Opus.
    return subprocess.run(
        [
            'ffmpeg',
            '-v',
            'error',
            '-f',
            'f32le',
            '-ar',
            str(rate),
            '-ac',
            '1',
            '-i',
            '-',
            '-af',
            'loudnorm=I=-18:TP=-2:LRA=7',
            '-ar',
            '24000',
            '-c:a',
            'libmp3lame',
            '-b:a',
            '48k',
            '-f',
            'mp3',
            '-',
        ],
        input=audio.astype('<f4').tobytes(),
        stdout=subprocess.PIPE,
        check=True,
    ).stdout


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--lang', choices=LANGS, help='Rebuild just one language')
    parser.add_argument('--voice', default='F1', help='Supertonic preset: F1–F5 or M1–M5')
    parser.add_argument('--speed', type=float, default=0.94)
    parser.add_argument(
        '--preview', metavar='CUE', help='Audition a single line without changing the app'
    )
    args = parser.parse_args()
    lines = json.loads(
        subprocess.check_output(
            [
                'node',
                '--experimental-strip-types',
                '--input-type=module',
                '-e',
                "import {lines} from './src/lines.ts'; console.log(JSON.stringify(lines))",
            ],
            cwd=ROOT,
        )
    )
    if args.preview and args.preview not in lines:
        parser.error('Choose a cue: ' + ', '.join(lines))
    CACHE.mkdir(exist_ok=True)
    OUTPUT.mkdir(exist_ok=True)
    model = None
    for column, lang in enumerate(LANGS):
        if args.lang and args.lang != lang:
            continue
        index = {}
        pack = bytearray()
        for cue, translations in lines.items():
            if args.preview and args.preview != cue:
                continue
            text = translations[column]
            key = [MODEL, STEPS, args.voice, args.speed, lang, text]
            digest = hashlib.sha256(json.dumps(key).encode()).hexdigest()
            path = CACHE / f'{lang}-{cue.replace(":", "_")}-v2-{digest[:16]}.mp3'
            if not path.exists():
                if model is None:
                    model = TTS(model=MODEL, intra_op_num_threads=4)
                    style = model.get_voice_style(args.voice)
                print(f'{lang} {cue}: {text}', flush=True)
                np.random.seed(int(digest[:8], 16))
                audio, _ = model.synthesize(
                    text, voice_style=style, lang=lang, total_steps=STEPS, speed=args.speed
                )
                clip = encode(audio, model.sample_rate)
                if len(clip) < 2000 or not np.isfinite(audio).all() or np.max(np.abs(audio)) < 0.01:
                    raise ValueError(f'Bad recording: {cue}')
                path.write_bytes(clip)
            if args.preview:
                print(path)
                continue
            start = len(pack)
            pack.extend(path.read_bytes())
            index[cue] = [start, len(pack)]
        if not args.preview:
            # One request per language, but decode only the clips we need.
            script = '\n'.join(pair[column] for pair in lines.values())
            meta = {'sha256': hashlib.sha256(script.encode()).hexdigest(), 'index': index}
            header = json.dumps(meta, separators=(',', ':')).encode() + b'\n'
            target = OUTPUT / f'{lang}.bin'
            target.write_bytes(header + pack)
            print(f'{target}: {len(index)} clips, {len(pack) / 1e6:.2f} MB')


if __name__ == '__main__':
    main()
