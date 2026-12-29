import { writeFileSync } from "node:fs";
import { loadGateConfig, parseGateConfig } from "./config.ts";
import type { GateConfigFile, Mode } from "./types.ts";

export function createConfigStore(path: string, timezoneFallback: string) {
  let current = loadGateConfig(path, timezoneFallback);

  const persist = () => {
    writeFileSync(path, `${JSON.stringify(current, null, 2)}\n`, "utf8");
  };

  return {
    get(): GateConfigFile {
      return current;
    },
    reload() {
      current = loadGateConfig(path, timezoneFallback);
      return current;
    },
    setOverride(mode: Mode | null) {
      current = { ...current, override: mode };
      persist();
      return current;
    },
    replace(next: unknown) {
      current = parseGateConfig(next);
      persist();
      return current;
    },
  };
}
