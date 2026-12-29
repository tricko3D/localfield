import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../skills", import.meta.url));

const header = (name: string, line: RegExp) => line.exec(readFileSync(join(ROOT, name, "SKILL.md"), "utf8"))?.[1]?.trim() ?? "";

/** What the website says about each skill. It comes from the `metadata` block of its SKILL.md. */
export function skillCards() {
  return listSkills().map((skill) => {
    const field = (key: string) => header(skill.name, new RegExp(`^  ${key}: "(.+)"$`, "m"));
    return { ...skill, title: field("title") || skill.name, group: field("group") || "More", about: field("about") || skill.description, example: field("example") };
  });
}

export function listSkills() {
  return readdirSync(ROOT, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => ({
      name,
      description: header(name, /^description: (.+)$/m),
      files: readdirSync(join(ROOT, name)).filter((file) => /\.(md|py)$/.test(file)),
    }))
    .filter((skill) => skill.description); // skills/localfield has none: it explains how to connect, and callers already are
}

/** Only names from the listing are read, so a caller can never reach another path. */
export function readSkillFile(name: string, file = "SKILL.md"): string {
  const skill = listSkills().find((s) => s.name === name);
  if (!skill) throw new Error(`Unknown skill. Choose one of: ${listSkills().map((s) => s.name).join(", ")}`);
  if (!skill.files.includes(file)) throw new Error(`Unknown file. Choose one of: ${skill.files.join(", ")}`);
  return readFileSync(join(ROOT, name, file), "utf8");
}
