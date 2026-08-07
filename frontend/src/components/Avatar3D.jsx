import { useEffect, useRef } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module";

/*
 * Avatar3D — three.js head with ARKit blendshapes, lips driven by the
 * backend's amplitude-envelope viseme timeline (SYSTEM_DESIGN.md §4.4).
 *
 * The model is served locally from /models/companion.glb (the "Face Cap"
 * head bundled with three.js — 52 ARKit morph targets), so the demo has no
 * runtime network dependency. The design doc originally named Ready Player
 * Me, but the readyplayer.me CDN no longer resolves; any GLB whose meshes
 * expose jawOpen / eyeBlink_* / mouthSmile_* morphs can be dropped in as a
 * replacement.
 *
 * Contract with the parent page:
 *   - mouthRef: ref whose .current is the target mouth-openness (0..1),
 *     updated by the parent's audio playback loop and read here every
 *     frame, so React never re-renders at 60fps.
 *   - onError: called once if the model can't load, so the parent can swap
 *     in the 2D SVG fallback face.
 */

const MODEL_URL = "/models/companion.glb";
const TRANSCODER_PATH = "/models/"; // basis_transcoder.{js,wasm} for KTX2 textures

const MOUTH_MORPHS = ["jawOpen", "mouthOpen", "viseme_aa"];
const BLINK_MORPHS = ["eyeBlink_L", "eyeBlink_R", "eyesClosed"];
const SMILE_MORPHS = ["mouthSmile_L", "mouthSmile_R", "mouthSmile"];

export default function Avatar3D({ mouthRef, onError, size = 280 }) {
  const mountRef = useRef(null);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return undefined;

    let disposed = false;
    let rafId = null;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 50);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(size, size);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    mount.appendChild(renderer.domElement);

    // soft three-point lighting
    scene.add(new THREE.HemisphereLight(0xbfd0ff, 0x1a2135, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(0.6, 1.2, 1.4);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x5c7cfa, 1.2);
    rim.position.set(-1.2, 0.8, -1.0);
    scene.add(rim);

    // morph-target bookkeeping, filled once the model loads
    const mouthTargets = []; // { mesh, index }
    const blinkTargets = [];
    const smileTargets = [];
    let avatarRoot = null;

    const collectMorphs = (mesh, names, bucket) => {
      const dict = mesh.morphTargetDictionary;
      if (!dict) return;
      names.forEach((name) => {
        if (dict[name] !== undefined) bucket.push({ mesh, index: dict[name] });
      });
    };

    const ktx2 = new KTX2Loader()
      .setTranscoderPath(TRANSCODER_PATH)
      .detectSupport(renderer);

    const loader = new GLTFLoader()
      .setKTX2Loader(ktx2)
      .setMeshoptDecoder(MeshoptDecoder);

    loader.load(
      MODEL_URL,
      (gltf) => {
        if (disposed) return;
        avatarRoot = gltf.scene;

        avatarRoot.traverse((obj) => {
          if (obj.isMesh || obj.isSkinnedMesh) {
            obj.frustumCulled = false;
            collectMorphs(obj, MOUTH_MORPHS, mouthTargets);
            collectMorphs(obj, BLINK_MORPHS, blinkTargets);
            collectMorphs(obj, SMILE_MORPHS, smileTargets);
          }
        });

        // auto-frame: fit the head's bounding box into the viewport
        const box = new THREE.Box3().setFromObject(avatarRoot);
        const center = box.getCenter(new THREE.Vector3());
        const sizeV = box.getSize(new THREE.Vector3());
        const maxDim = Math.max(sizeV.x, sizeV.y, sizeV.z);
        const dist = (maxDim / 2) / Math.tan((camera.fov * Math.PI) / 360) * 1.18;
        camera.position.set(center.x, center.y + sizeV.y * 0.02, center.z + dist);
        camera.lookAt(center);

        scene.add(avatarRoot);
      },
      undefined,
      () => { if (!disposed) onErrorRef.current?.(); }
    );

    const setInfluences = (bucket, value) => {
      bucket.forEach(({ mesh, index }) => {
        mesh.morphTargetInfluences[index] = value;
      });
    };

    // blink scheduling
    let nextBlinkAt = performance.now() + 2400;
    let blinkValue = 0;
    let blinking = false;

    let smoothedMouth = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      if (disposed) return;
      rafId = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();
      const now = performance.now();

      // lip-sync: chase the viseme value so the mouth moves organically
      const target = Math.min(Math.max(mouthRef?.current ?? 0, 0), 1);
      smoothedMouth += (target - smoothedMouth) * 0.45;
      setInfluences(mouthTargets, smoothedMouth * 0.75);
      setInfluences(smileTargets, 0.22 + smoothedMouth * 0.06);

      // blink: quick close/open every few seconds
      if (!blinking && now >= nextBlinkAt) blinking = true;
      if (blinking) {
        blinkValue += 0.28;
        if (blinkValue >= 2) {
          blinkValue = 0;
          blinking = false;
          nextBlinkAt = now + 2200 + Math.random() * 2600;
        }
        setInfluences(blinkTargets, blinkValue <= 1 ? blinkValue : 2 - blinkValue);
      }

      // idle life: gentle sway + breathing
      if (avatarRoot) {
        avatarRoot.rotation.y = Math.sin(t * 0.45) * 0.08;
        avatarRoot.rotation.x = Math.sin(t * 0.8) * 0.015;
        avatarRoot.position.y = Math.sin(t * 1.1) * 0.004;
      }

      renderer.render(scene, camera);
    };
    animate();

    return () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      ktx2.dispose();
      renderer.dispose();
      scene.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m) => {
            Object.values(m).forEach((v) => { if (v?.isTexture) v.dispose(); });
            m.dispose();
          });
        }
      });
      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
    };
  }, [mouthRef, size]);

  return (
    <div
      ref={mountRef}
      style={{ width: size, height: size, borderRadius: "50%", overflow: "hidden" }}
      role="img"
      aria-label="3D avatar companion"
    />
  );
}
