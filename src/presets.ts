/** Where people and their agents get the source. Change it if you publish your own version. */
export const REPO_URL = "https://github.com/tricko3D/localfield";

// The studio's vocabulary, shared by the web app and the MCP tools. Everything here is plain prompt
// wording, so adding a preset or an app only means adding a line.
type Choices = Record<string, string>;

export const SHAPES: Record<string, [number, number]> = {
  "16:9": [1344, 768], "21:9": [1536, 640], "1:1": [1024, 1024], "4:3": [1152, 864], "4:5": [896, 1120], "9:16": [768, 1344],
};

export const CINEMA: Record<string, { label: string; choices: Choices }> = {
  camera: { label: "Camera", choices: { "Large-format digital": "shot on a large-format digital cinema camera, clean detail and wide dynamic range", "35mm film": "shot on 35mm motion picture film, fine organic grain", "16mm film": "shot on 16mm film, visible grain and soft edges", "Home-movie film": "shot on vintage 8mm home-movie film, faded color", Phone: "casual phone camera photo, deep focus, unpolished" } },
  lens: { label: "Lens", choices: { "14mm ultra wide": "14mm ultra-wide lens, stretched perspective", "24mm wide": "24mm wide lens", "35mm natural": "35mm lens", "85mm portrait": "85mm portrait lens, compressed background", "200mm telephoto": "200mm telephoto lens, strong compression", Macro: "macro lens, extreme close detail", Anamorphic: "anamorphic lens, oval bokeh and horizontal flares" } },
  focus: { label: "Focus", choices: { Shallow: "wide open aperture, very shallow depth of field", Medium: "moderate depth of field", Deep: "small aperture, everything in sharp focus" } },
  framing: { label: "Framing", choices: { "Extreme close-up": "extreme close-up", "Close-up": "close-up", "Medium shot": "medium shot from the waist up", "Full body": "full-body shot", "Wide shot": "wide establishing shot with the subject small in frame" } },
  angle: { label: "Angle", choices: { "Eye level": "eye-level camera", "Low angle": "low camera angle looking up", "High angle": "high camera angle looking down", Overhead: "directly overhead top-down view", Tilted: "tilted dutch angle", "Over the shoulder": "over-the-shoulder view" } },
  light: { label: "Light", choices: { "Golden hour": "low golden-hour sunlight", "Blue hour": "cool blue-hour light", Overcast: "soft overcast daylight", "Hard sun": "hard midday sun with crisp shadows", Window: "soft window light from one side", Neon: "colored neon practical lights at night", "Low key": "low-key lighting, deep shadows, single source", Studio: "clean studio softbox lighting" } },
  color: { label: "Color", choices: { Natural: "natural color", "Teal and amber": "teal shadows and amber highlights", Bleached: "bleached low-saturation grade with high contrast", Pastel: "soft pastel palette", "Black and white": "black and white, rich mid-tones" } },
};

export const MOTIONS: Choices = {
  "Still camera": "locked-off static camera, only the subject moves", "Slow push in": "camera slowly pushes in toward the subject", "Pull back": "camera slowly pulls back, revealing the surroundings", Orbit: "camera orbits smoothly around the subject", "Pan left": "camera pans left", "Pan right": "camera pans right", "Crane up": "camera rises smoothly upward", Tracking: "camera tracks alongside the moving subject", Handheld: "natural handheld camera movement", "Fast zoom": "sudden fast zoom in on the subject", "Fly-over": "aerial drone shot flying forward over the scene", "Slow motion": "slow motion, graceful movement",
};

export const VOICES = { Female: "caramel-2-female", Male: "caramel-2-male" } as const;
export const TONES = ["normal", "happy", "excited", "thinking", "serious", "shout"] as const;
export const SECONDS: Record<string, number> = { "2": 49, "3": 73, "4": 97, "5": 121 };

export interface StudioApp {
  id: string;
  name: string;
  about: string;
  group: "Camera" | "Look" | "People" | "Products";
  pictures: string[];
  /** keep: edits in place. pick: a new picture in a shape the person chooses. */
  shape: "keep" | "pick";
  options?: string[];
  text?: { label: string; optional?: boolean };
  prompts(option: string, text: string): string[];
}

const KEEP = "Keep the subject's identity, clothing, proportions and details exactly the same.";

export const APPS: StudioApp[] = [
  { id: "nine-shots", name: "Nine shots", about: "One picture, nine framings", group: "Camera", pictures: ["Picture"], shape: "pick", prompts: () => ["extreme close-up of the face or main detail", "close-up", "medium shot", "full-body or full-object shot", "wide establishing shot", "low angle looking up", "high angle looking down", "side profile view", "view from behind"].map((s) => `Show the same subject in the same place and light as a ${s}. ${KEEP}`) },
  { id: "zoom-steps", name: "Zoom steps", about: "Near to far in five frames", group: "Camera", pictures: ["Picture"], shape: "keep", prompts: () => ["extreme macro detail", "tight close-up", "medium view", "wide view", "very distant view with the subject tiny in its surroundings"].map((s) => `Reframe this scene as a ${s}, same moment and light. ${KEEP}`) },
  { id: "new-angle", name: "New angle", about: "Move the camera around the scene", group: "Camera", pictures: ["Picture"], shape: "keep", options: ["45 degrees to the left", "45 degrees to the right", "a full side view", "from behind", "from high above", "from ground level"], prompts: (o) => [`Rotate the camera to show the same scene ${o}. ${KEEP}`] },
  { id: "expand", name: "Expand", about: "More picture around the edges", group: "Camera", pictures: ["Picture"], shape: "pick", prompts: () => ["Extend this picture into the larger frame. Keep the original content the same and continue the surroundings naturally beyond its old edges."] },
  { id: "relight", name: "Relight", about: "Put the light where you want it", group: "Look", pictures: ["Picture"], shape: "keep", options: ["warm sunset from the left", "warm sunset from the right", "cool moonlight from above", "soft window light", "hard studio spotlight from above", "pink and blue neon from both sides", "firelight from below"], prompts: (o) => [`Relight this picture with ${o}. Update shadows, highlights and reflections to match. Do not change anything else.`] },
  { id: "color-grade", name: "Color grade", about: "Change the mood, not the shapes", group: "Look", pictures: ["Picture"], shape: "keep", options: ["teal shadows and amber highlights", "faded vintage film", "high-contrast black and white", "soft pastel", "cold desaturated thriller tones", "rich saturated summer color"], prompts: (o) => [`Color grade this picture with ${o}. Keep every shape and detail unchanged.`] },
  { id: "restyle", name: "Restyle", about: "Paint, clay, pixels or paper", group: "Look", pictures: ["Picture"], shape: "keep", options: ["loose watercolor", "thick oil paint", "ink line drawing", "pixel art", "clay stop-motion", "cut-paper collage", "soft 3D render", "halftone print"], prompts: (o) => [`Redraw the entire picture, background included, as ${o}, with no photographic parts left. Keep the composition and subject recognizable.`] },
  { id: "sketch-to-photo", name: "Sketch to photo", about: "A drawing becomes real", group: "Look", pictures: ["Sketch"], shape: "keep", text: { label: "What is it?", optional: true }, prompts: (_, t) => [`Turn this sketch into a realistic photograph with the same layout and pose. ${t}`.trim()] },
  { id: "new-place", name: "New place", about: "Same subject, somewhere else", group: "Look", pictures: ["Picture"], shape: "keep", text: { label: "Where?" }, prompts: (_, t) => [`Move the subject to this place: ${t}. Match the light and shadows to it. ${KEEP}`] },
  { id: "outfit-swap", name: "Outfit swap", about: "A person plus a set of clothes", group: "People", pictures: ["Person", "Outfit"], shape: "keep", prompts: () => ["Dress the person in the first picture in the outfit from the second picture. Keep their face, hair, body, pose and background the same. Make the fabric fit and fold naturally."] },
  { id: "headshot", name: "Headshot", about: "A clean work portrait", group: "People", pictures: ["Person"], shape: "pick", options: ["light gray studio", "dark studio", "bright modern office", "outdoor greenery"], prompts: (o) => [`Professional head-and-shoulders portrait of this person, ${o} background, soft flattering light, natural skin texture, neat smart clothing. Keep their face exactly the same.`] },
  { id: "skin-retouch", name: "Skin retouch", about: "Tidy, with real texture kept", group: "People", pictures: ["Person"], shape: "keep", prompts: () => ["Lightly retouch the skin: even tone and fewer temporary blemishes, with real pores and texture kept. Do not change the face shape, features, hair or anything else."] },
  { id: "character-sheet", name: "Character sheet", about: "Front, side, back and close-ups", group: "People", pictures: ["Character"], shape: "pick", prompts: () => ["Character reference sheet of this character on a plain light background: full-body front, side and back views in a row, plus two face close-ups. Same outfit, colors and proportions in every view."] },
  { id: "figurine", name: "Figurine", about: "A small collectible on a desk", group: "People", pictures: ["Picture"], shape: "pick", prompts: () => ["Turn the subject into a small painted collectible figurine on a round plain base, standing on a wooden desk, product photo, shallow depth of field."] },
  { id: "product-photo", name: "Product photo", about: "A studio shot for your shop", group: "Products", pictures: ["Product"], shape: "pick", options: ["on a seamless white studio background", "on a dark glossy surface", "on stone with soft shadows", "with splashing water", "surrounded by fresh ingredients", "floating in mid-air"], prompts: (o) => [`Commercial product photo of this exact product ${o}, crisp highlights. Keep its shape, label and text exactly the same.`] },
  { id: "billboard", name: "Billboard", about: "Your ad out in the street", group: "Products", pictures: ["Ad or product"], shape: "pick", options: ["in a city square at night", "beside a highway at sunset", "on a subway platform", "on the side of a truck"], prompts: (o) => [`Realistic photo of a large billboard ${o} showing this picture as its advertisement, correct perspective and light.`] },
  { id: "giant-product", name: "Giant product", about: "As tall as a building", group: "Products", pictures: ["Product"], shape: "pick", prompts: () => ["This exact product, as large as a skyscraper, standing among the buildings of a modern city, tiny people below, realistic daylight photo."] },
  { id: "poster", name: "Poster", about: "A picture plus a headline", group: "Products", pictures: ["Picture"], shape: "pick", text: { label: "Headline" }, prompts: (_, t) => [`Design a striking poster around this subject with the headline "${t}" in large clean type, strong layout and plenty of empty space. The headline is the only text you add: no small print, dates or logos.`] },
];
