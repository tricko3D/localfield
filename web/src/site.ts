import { REPO_URL } from "../../src/presets.ts";

export { REPO_URL };
/** What someone pastes into their agent to get a LocalField of their own. */
export const BUILD_PROMPT = `Set up LocalField on this computer with me. Clone ${REPO_URL} and follow its AGENTS.md one step at a time. Ask me before you install or download anything.`;
