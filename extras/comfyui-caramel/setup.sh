#!/usr/bin/env bash
# Sets up Caramel-2 (Apache 2.0, huggingface.co/naklecha/caramel-2) in Linux or WSL with an NVIDIA card. Needs uv.
set -e
mkdir -p ~/caramel && cd ~/caramel
for f in caramel.py requirements.txt LICENSE NOTICE; do curl -fsSLO "https://huggingface.co/naklecha/caramel-2/resolve/main/$f"; done
[ -d .venv ] || uv venv -q --python 3.12 .venv
# Same pinned versions as the model's requirements.txt, with MLX's NVIDIA backend instead of Apple's.
sed 's/^mlx==/mlx[cuda12]==/' requirements.txt > requirements-cuda.txt
uv pip install -q --python .venv/bin/python -r requirements-cuda.txt 'nvidia-cuda-runtime-cu12==12.9.*'  # CUDA headers MLX compiles against
.venv/bin/hf download naklecha/caramel-2 config.json tokenizer.json model.safetensors vocoder.safetensors voices.safetensors --local-dir weights >/dev/null
.venv/bin/python -c "import mlx.core as mx; print(mx.default_device(), mx.__version__)"
