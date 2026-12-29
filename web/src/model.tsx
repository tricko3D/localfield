import { useEffect, useRef, useState } from "react";
import { ACESFilmicToneMapping, Box3, PerspectiveCamera, PMREMGenerator, Scene, Vector3, WebGLRenderer } from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

/** Turn a .glb around with the mouse or a finger. */
export default function Model({ src }: { src: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    const el = host.current!;
    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      setProblem("This browser can't show 3D here. Download the file instead.");
      return;
    }
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.domElement.setAttribute("aria-label", "3D model. Drag to turn it.");
    el.append(renderer.domElement);
    const scene = new Scene();
    scene.environment = new PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
    const camera = new PerspectiveCamera(35, 1, 0.01, 100);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.autoRotate = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    const resize = new ResizeObserver(() => {
      renderer.setSize(el.clientWidth, el.clientHeight);
      camera.aspect = el.clientWidth / el.clientHeight;
      camera.updateProjectionMatrix();
    });
    resize.observe(el);
    let gone = false;
    new GLTFLoader().loadAsync(src).then(({ scene: model }) => {
      if (gone) return;
      const box = new Box3().setFromObject(model);
      const size = box.getSize(new Vector3()).length();
      model.position.sub(box.getCenter(new Vector3()));
      scene.add(model);
      camera.position.set(size * 0.9, size * 0.5, size * 1.4);
    }, () => !gone && setProblem("The model couldn't be opened here. Download the file instead."));
    renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });
    return () => {
      gone = true;
      resize.disconnect();
      controls.dispose();
      renderer.setAnimationLoop(null);
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [src]);
  return <div ref={host} className="relative h-[60dvh] overflow-hidden rounded-xl bg-raised">{problem && <p className="absolute inset-0 grid place-items-center p-6 text-center">{problem}</p>}</div>;
}
