import assert from "node:assert/strict";
import { it } from "node:test";
import { skillCards } from "../src/skills.ts";

it("tells people what every skill does and what to ask for", () => {
  const cards = skillCards();
  assert.ok(cards.length >= 8);
  for (const card of cards) {
    assert.notEqual(card.title, card.name, `${card.name} needs a title`);
    assert.ok(card.example, `${card.name} needs an example`);
    assert.ok(["Films", "Pictures", "3D", "Games", "Set up"].includes(card.group), `${card.name} has an unknown group`);
  }
});
