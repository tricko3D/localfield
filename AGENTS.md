# Instructions for agents

LocalField is a studio website and MCP server in front of a private ComfyUI. This file has two parts: setting it up with a person, and working on the code.

# Part 1: set it up with someone

Do one step at a time. Say what the step does, do it, check it, then go on. When a step offers a choice, ask, and wait for the answer. If the person only wants it for themselves, stop after step 6.

**Rules**

- Ask before you install or download anything, and say how big it is.
- The person types passwords and secrets into LocalField, GitHub and Cloudflare themselves. Never ask for one in the chat, and never write one to a file.
- Never make ComfyUI's port (8188) reachable from other devices. It has no sign-in. Only LocalField's port goes through the tunnel.
- If a check fails, fix it before moving on. If you can't, say what failed and show the message.

## 1. Look at the PC

You need Node.js 22.12 or newer and Git. Then, in this folder:

```bash
npm install
npm run setup
npm run check
```

`npm run check` shows the graphics card, the memory, whether ComfyUI is running, and what each tool still needs.

LocalField was built and tested on Windows 11 with an NVIDIA RTX 4070 Ti (12 GB) and 32 GB of memory. Tell the person where their PC differs:

| Graphics memory | What to expect |
| --- | --- |
| 12 GB or more | Every tool, as tested |
| 8 to 12 GB | Not tested. Start with cutout, enlarge and image, and try each before adding more |
| Less, or no NVIDIA card | Not tested. The local models may be too slow or not start |

macOS and Linux are not tested. Voice needs Windows with WSL.

## 2. Get ComfyUI running

If ComfyUI isn't answering, ask whether they already have it and where. If they don't, follow its official guide: https://docs.comfy.org/installation. Version 0.47.3 is the one tested, and older ones may lack nodes these workflows use.

Leave it listening on `127.0.0.1`, which is its default. Copy `extras/localfield-guard` to ComfyUI's `custom_nodes` folder. It makes ComfyUI refuse requests that a website sends under its own name. Start ComfyUI, then run `npm run check` again.

On Windows you can put the path of its start file in `.env` as `COMFYUI_PATH`, so that LocalField's launcher starts it too.

## 3. Choose the tools

Ask: **"Which of these do you want? You can add more later."** Show the size left to download from `npm run check`.

| Tool | Models | Download |
| --- | --- | --- |
| `image` | Qwen Image 2.1. Also runs edits and all the one-click apps | 14.2 GB |
| `video` | Wan 2.2 5B, clips up to 5 seconds, no sound | 18.1 GB |
| `3d` | TRELLIS.2 | 14.0 GB |
| `cutout` | BiRefNet, shared with 3D | 0.4 GB |
| `enlarge` | Real-ESRGAN | 0.1 GB |
| `voice` | Caramel-2, in WSL. Works best in English | about 6 GB |

**Tell them about the licenses.** Qwen Image 2.1 is under the [Qwen Research License](https://huggingface.co/Qwen/Qwen-Image-2.1/blob/main/LICENSE), which does not allow commercial use without a separate license. The others are listed in `models.json`.

Once they agree to the size, use the names they picked and the ComfyUI folder that contains `models`:

```bash
npm run models -- image cutout enlarge --to PATH_TO_COMFYUI
```

Downloads take a while. If one stops, the same command continues it.

**Voice** has its own steps. It needs WSL with Ubuntu, and `uv` inside it.

1. Copy `extras/comfyui-caramel` to ComfyUI's `custom_nodes` folder.
2. In Ubuntu, run `bash setup.sh` from that folder.

Restart ComfyUI, then switch off the tools that have no models:

```bash
npm run models -- match
```

## 4. Start LocalField

```bash
npm run build:web
npm start
```

Keep it running in its own terminal. On Windows, `scripts/install-shortcut.ps1` adds a desktop shortcut and `scripts/start-on-login.ps1 -Toggle on` starts it with the PC. Ask before using either.

Port 8787 already taken? Set another `PORT` in `.env`.

### Models outside ComfyUI (optional)

The dashboard's Launch page starts and stops other programs on this PC. `npm run setup` creates `launchers.json` for it.

- `.gguf` language models in `modelFolders` appear by themselves. They need llama.cpp's `llama-server`. Ask before installing it.
- Add anything else under `programs`, for example `{ "id": "my-tts", "name": "My voice model", "command": "C:/path/python.exe", "args": ["server.py"], "cwd": "C:/path", "health": "http://127.0.0.1:9000/", "open": "http://127.0.0.1:9000/" }`. Set `"gpu": false` if it doesn't need the graphics card.
- Make each program listen on 127.0.0.1 only. The website can start what is in this file, but it can never change the file.

## 5. Choose the password

Ask the person to open http://localhost:8787 on this PC and choose a password. It makes them the owner. It works on this PC only, never over the internet.

**Check:** they make one small picture on the Image page. The first one is slow, because the model has to load.

## 6. Connect their AI app

The studio's MCP page has the steps for each app. For Claude Code on this PC:

```bash
claude mcp add --transport http --scope user localfield http://localhost:8787/mcp
```

They then type `/mcp`, choose `localfield`, sign in and press Allow.

Ask: **"Do you want friends, your phone or Claude on the web to use it too?"** If not, you're done.

## 7. Open it to friends

They need a domain whose nameservers are at Cloudflare (the free plan is enough) and a GitHub account.

Have them open **Dashboard, Public address** on this PC. The page has every value with a copy button. Walk them through it:

1. **Address.** Ask which name to use, such as `studio.their-domain.com`. It adds one record and leaves the rest of the domain alone.
2. **GitHub sign-in.** They create an OAuth app with the values shown, then type the client ID and secret into the page.
3. **Tunnel.** They install `cloudflared` from [Cloudflare's download page](https://developers.cloudflare.com/tunnel/downloads/), create a tunnel in the Cloudflare dashboard, and run the install command it shows as administrator. That command holds a token, so don't ask them to paste it to you.
4. **Route.** They add the address as a published application for `http://localhost:8787`.

**Check:** `https://<address>/health` answers, `https://<address>/admin` asks for a sign-in, and they can sign in with GitHub from a phone that isn't on their Wi-Fi.

To use it from Claude on the web or phone, they press **Add to Claude** on the studio's MCP page.

Tell them the address only works while this PC is on, awake and running LocalField.

**Keep the home page and skills online (optional).** A small free Cloudflare Worker can answer those two by itself, so they work while the PC is off. The studio, sign-in, dashboard and MCP still need the PC.

1. They sign in to Cloudflare: `npx --yes wrangler@4.177.0 login` opens their browser, and they press Allow.
2. Run `npm run publish-site`. It builds the website and publishes it at their address. The tunnel stays as it is.
3. In the Cloudflare dashboard, open the Worker `localfield`, then its route, and set the request limit to **fail open**. The free plan covers 100,000 requests a day, and past that visitors then go straight to the PC.

**Check:** stop LocalField, then open `https://<address>/`, `/skills` and `/studio`. The first two work and the third says the studio isn't answering. Start LocalField again.

Run `npm run publish-site` again after every change to the website or a skill. To undo it, delete the Worker in the Cloudflare dashboard.

## 8. Invite someone

In **Dashboard, People, Invite someone**, they make a link and send it. The friend opens it, signs in with GitHub, and is in. Each link works once, for a week.

To approve every job of one person, tick **Ask me** under their name on the same page. Their jobs then wait in **Queue**.

Finish by telling them: where the dashboard is, that they can block anyone or close the studio there at any time, and how to update (`git pull`, `npm install`, `npm run build:web`, then restart LocalField, and `npm run publish-site` if they use it).

## If something goes wrong

| What you see | What to do |
| --- | --- |
| A tool says it's switched off | `npm run check`, get what's missing, then `npm run models -- match` and reload the templates in the dashboard |
| Jobs stay in line | ComfyUI isn't running, or the studio's rule or the person's **Ask me** setting wants each job approved. See Health and Queue in the dashboard |
| Out of memory | Close other programs that use the graphics card. Use draft quality |
| GitHub says the redirect doesn't match | The callback in the GitHub app must be exactly `https://<address>/api/auth/callback/github` |
| The public address shows a Cloudflare error, or says the studio is offline | LocalField or `cloudflared` isn't running on the PC |
| Forgotten password | `npm run admin -- password forget`, then choose a new one on the PC |

# Part 2: work on the code

| Where | What |
| --- | --- |
| `src/presets.ts` | Camera settings, motions and one-click apps. Adding one is adding a line |
| `workflows/` | ComfyUI graphs in API format, each with a manifest that names what may be set |
| `models.json` | Which models each tool needs and where they come from |
| `skills/` | Guides served at `/skills` and over MCP. The `metadata` in each SKILL.md is what the website shows |
| `src/launcher.ts`, `launchers.json` | Starting and stopping programs outside ComfyUI |
| `src/login.ts` | Sign-in, invites and app connections, on Better Auth |
| `edge/worker.ts`, `src/publish-site.ts` | The copy of the home page and skills on Cloudflare, and the command that publishes it |
| `src/app.ts`, `src/web.ts`, `src/admin.ts` | Routes for everyone, the studio and the dashboard |
| `src/mcp/http.ts` | The MCP tools |
| `web/src/style.css` | The theme. Every color is a token here |
| `web/src/worlds.ts`, `web/src/worlds/` | The film scenes on the front page and page headers. A clip named after a scene plays in its place |
| `web/src/ui.tsx`, `web/src/tools.ts` | Shared components and the list of tools |

Before you finish a change, run `npm run typecheck`, `npm test` and `npm run build:web`.

Keep these true:

- People send a tool name and settings, never a ComfyUI graph.
- The password works on the PC only. The public address accepts GitHub accounts only, and only invited or approved ones get past the landing page.
- `.env`, `config.json` and `data/` stay out of Git.
