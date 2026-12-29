"""Reads text on stdin and writes it as speech. Run by the Python in ~/caramel/.venv.

usage: speak.py OUTPUT.wav VOICE TONE SEED
"""
import re
import sys
import tempfile
from pathlib import Path

import numpy as np
import soundfile as sf

sys.path.insert(0, str(Path.home() / "caramel"))
from caramel import CaramelEngine, SAMPLE_RATE

out, voice, tone, seed = Path(sys.argv[1]), sys.argv[2], sys.argv[3], int(sys.argv[4])
text = sys.stdin.buffer.read().decode("utf-8").strip()
engine = CaramelEngine()
gap = np.zeros(int(SAMPLE_RATE * 0.28), np.float32)
parts = []
with tempfile.TemporaryDirectory() as folder:
    # One sentence at a time: the model makes most of its mistakes on long replies.
    for sentence in filter(None, re.split(r"(?<=[.!?])\s+", text)):
        path = engine.generate(sentence, voice=voice, style=tone, seed=seed, output=Path(folder) / "part.wav")[0]
        parts += [sf.read(path, dtype="float32")[0], gap]
sf.write(out, np.concatenate(parts[:-1]), SAMPLE_RATE, subtype="PCM_16")
