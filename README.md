# LocalField

**A film studio on your own PC, shared with friends by sending a link.** Think of a decentralized Higgsfield: pictures, clips, voices and 3D models, made on your graphics card instead of someone's cloud.

![A picture made with LocalField](web/src/tiles/hero.webp)

## Set it up

Paste this into Claude Code, Codex or another agent that can use your computer:

> Set up LocalField on this computer with me. Clone https://github.com/tricko3D/localfield and follow its AGENTS.md one step at a time. Ask me before you install or download anything.

It checks your graphics card, asks which tools you want, gets the models, and helps with the domain and sign-in. You can also follow [AGENTS.md](AGENTS.md) yourself.

**You need** an NVIDIA card, [ComfyUI](https://docs.comfy.org/installation), Node.js 22.12 or newer, and space for the models. It was built and tested on Windows 11 with a 12 GB RTX 4070 Ti and 32 GB of memory. Other setups are untested.

## What you get

- **A studio website** with a camera kit for pictures, video, edits, voice, 3D, saved characters and 18 one-click apps.
- **An MCP server**, so Claude, Codex, Cursor and others can use every tool. It comes with [skills](skills) for short films, product ads, repeating characters, 3D models and making games.
- **Invite links.** A friend opens one, signs in with GitHub and is in. Nobody copies a key.
- **A dashboard** only you can open: the queue, people and their limits, opening hours, and tools on or off.
- **A launcher** in the dashboard, for ComfyUI and for models that run outside it. Language models (.gguf files) show up by themselves and run in llama.cpp. Add other programs in `launchers.json`.
- **Cloud models if you want them.** Connect your own OpenRouter account and pick a model per job. Only you can use it, and it's off until you connect it.

## Models

| Tool | Model | License |
| --- | --- | --- |
| Pictures, edits, apps | Qwen Image 2.1 | [Qwen Research License](https://huggingface.co/Qwen/Qwen-Image-2.1/blob/main/LICENSE), **no commercial use** |
| Video | Wan 2.2 5B | Apache 2.0 |
| 3D | TRELLIS.2 | MIT |
| Cut out | BiRefNet | MIT |
| Enlarge | Real-ESRGAN | BSD 3-Clause |
| Voice | Caramel-2 | Apache 2.0 |

LocalField downloads none of them until you ask. Clips are up to 5 seconds and have no sound.

## How it stays private

- ComfyUI only listens on your PC. People and apps reach LocalField, never ComfyUI.
- The public address goes through a Cloudflare Tunnel, so no port is opened on your router.
- Outside your PC, sign-in is with GitHub, and only people you invited or approved get in. LocalField reads their public profile, not their email or repositories.
- People pick a tool and its settings. They can't run their own workflows.
- As the owner you can see what everyone makes, so tell your friends.

## Commands

| Command | What it does |
| --- | --- |
| `npm start` | Runs LocalField |
| `npm run check` | Shows what this PC can run and what's missing |
| `npm run models -- image video --to PATH_TO_COMFYUI` | Gets the models for the tools you name |
| `npm run models -- match` | Switches tools on or off to match your models |
| `npm run admin` | Lists the other commands, such as resetting the password |
| `npm run publish-site` | Keeps the home page and skills online while your PC is off, on a free Cloudflare Worker |
| `npm test` | Runs the tests |

Scripts on your PC can use the HTTP API at `/openapi.json` with a key from `npm run admin -- key issue`. Discord approvals are optional, see `.env.example`.

## License

LocalField's code is [MIT](LICENSE). The models have their own licenses, listed above. This project isn't connected to or endorsed by Higgsfield.
