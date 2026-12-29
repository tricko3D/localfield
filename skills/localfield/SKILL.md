# LocalField

Use this when someone wants pictures, clips, speech or 3D from a LocalField studio.

## Setup

If an MCP server named `localfield` is connected, use its tools. If not, add `<studio address>/mcp` as a remote MCP server. The person signs in and presses Allow in their browser, so never ask for a key.

## Procedure

1. For a piece with several steps (film, ads, a repeating character, 3D for a game), call `list_skills` and follow the matching one.
2. Start work with `generate_image`, `edit_image`, `run_app`, `generate_video`, `speak` or `make_3d`. Each returns job ids at once.
3. Call `wait_for_results` until every job is finished. A `pending` job waits for the owner, so do not send it again.
4. Reuse a result as input with `job:<job id>/<filename>`.

Stop and tell the person when you get `GATE_CLOSED`, `RATE_LIMITED`, `QUOTA_EXCEEDED` or `USER_BLOCKED`. Never send raw workflow JSON or contact ComfyUI directly.
