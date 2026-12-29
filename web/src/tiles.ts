const files = import.meta.glob<string>("./tiles/*.webp", { eager: true, query: "?url", import: "default" });

/** Example pictures. All of them were made with the studio's own local models. */
export const tile = (name: string): string | undefined => files[`./tiles/${name}.webp`];
