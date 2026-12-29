"""ComfyUI node for Caramel-2 text to speech.

The model is written for MLX, so it runs in Linux (WSL) in its own environment (~/caramel), not inside ComfyUI.
Install: copy this folder to ComfyUI/custom_nodes/ and restart ComfyUI. Setup of ~/caramel is in setup.sh.
"""
import subprocess
import uuid
from pathlib import Path, PureWindowsPath

import comfy.model_management
import folder_paths

HERE = Path(__file__).resolve().parent
VOICES = ["caramel-2-female", "caramel-2-male"]
TONES = ["normal", "happy", "excited", "thinking", "serious", "shout"]


def linux_path(path):
    windows = PureWindowsPath(path)
    return f"/mnt/{windows.drive[0].lower()}/" + "/".join(windows.parts[1:])


class CaramelSpeech:
    CATEGORY = "audio"
    FUNCTION = "speak"
    RETURN_TYPES = ()
    OUTPUT_NODE = True

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {
            "text": ("STRING", {"multiline": True}),
            "voice": (VOICES,),
            "tone": (TONES,),
            "seed": ("INT", {"default": 697, "min": 0, "max": 2147483647}),
        }}

    def speak(self, text, voice, tone, seed):
        # Caramel needs about 6 GB, so give up whatever ComfyUI is holding first.
        comfy.model_management.unload_all_models()
        comfy.model_management.soft_empty_cache()
        name = f"speech_{uuid.uuid4().hex[:12]}.wav"
        out = Path(folder_paths.get_output_directory()) / name
        # The text goes through stdin and the other values as arguments, never through a shell string.
        command = ["wsl.exe", "-d", "Ubuntu", "--exec", "bash", "-c", 'exec "$HOME/caramel/.venv/bin/python" "$@"', "caramel",
                   linux_path(HERE / "speak.py"), linux_path(out), voice, tone, str(int(seed))]
        done = subprocess.run(command, input=text.encode("utf-8"), capture_output=True, timeout=900)
        if done.returncode != 0 or not out.exists():
            raise RuntimeError("Caramel-2 failed: " + done.stderr.decode("utf-8", "replace")[-600:])
        return {"ui": {"audio": [{"filename": name, "subfolder": "", "type": "output"}]}}


NODE_CLASS_MAPPINGS = {"CaramelSpeech": CaramelSpeech}
NODE_DISPLAY_NAME_MAPPINGS = {"CaramelSpeech": "Caramel-2 speech"}
