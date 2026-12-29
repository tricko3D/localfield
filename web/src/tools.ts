import { AudioLines, Box, Clapperboard, Image, Maximize, Scissors, WandSparkles, type LucideIcon } from "lucide-react";

export interface Tool {
  name: string;
  about: string;
  /** The local model behind it. */
  model: string;
  /** The template that has to be switched on. */
  needs: string;
  action: string;
  icon: LucideIcon;
  /** Pictures-from-words tools put the prompt bar at the bottom and the results in the middle. */
  headline?: [string, string];
}

/** The studio's tools, in the order people see them. Every page reads this list. */
export const TOOLS: Record<string, Tool> = {
  image: { name: "Image", about: "From words, with a real camera kit", model: "Qwen Image 2.1", needs: "studio-image", action: "Make image", icon: Image, headline: ["Describe the shot.", "Pick the lens."] },
  video: { name: "Video", about: "Up to five seconds, from words or a picture", model: "Wan 2.2 5B", needs: "studio-video", action: "Make video", icon: Clapperboard },
  edit: { name: "Edit", about: "Say what should change", model: "Qwen Image 2.1", needs: "studio-edit", action: "Change it", icon: WandSparkles, headline: ["Add a picture.", "Say what changes."] },
  voice: { name: "Voice", about: "Speech in two voices and six tones", model: "Caramel-2", needs: "text-to-speech", action: "Make speech", icon: AudioLines },
  "3d": { name: "3D", about: "One picture to a textured model", model: "TRELLIS.2", needs: "image-to-3d-draft", action: "Make 3D model", icon: Box },
  cutout: { name: "Cut out", about: "The subject on a clear background", model: "BiRefNet", needs: "studio-cutout", action: "Cut it out", icon: Scissors },
  enlarge: { name: "Enlarge", about: "Two or four times the size", model: "Real-ESRGAN", needs: "studio-upscale", action: "Enlarge it", icon: Maximize },
};
