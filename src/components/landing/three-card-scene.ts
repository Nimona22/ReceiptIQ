import * as THREE from "three";
import { CSS3DObject, CSS3DRenderer } from "three/addons/renderers/CSS3DRenderer.js";
import { gsap } from "gsap";
import {
  formatJourneyMoney,
  JOURNEY_CUMULATIVE_MINOR,
  JOURNEY_RECORDS,
  JOURNEY_TOTAL_MINOR,
} from "./journey-data";

export type ThreeCardConceptId = "verify" | "organize" | "understand";

export type ThreeCardRendererMode = "loading" | "webgl" | "css-fallback";

export type ThreeCardMotionMode = "running" | "reduced" | "suspended";

export type ThreeCardDebugState = {
  time: number;
  totalTime: number;
  duration: number;
  phase: 0 | 1 | 2;
  reviewed: number;
  organized: number;
  incomeMinor: number;
  totalMinor: number;
  renderer: ThreeCardRendererMode;
  frames: number;
  dpr: number;
  motion: ThreeCardMotionMode;
  calls: number;
  buffer: { width: number; height: number } | null;
};

export type ThreeCardSceneElements = {
  stage: HTMLElement;
  cardPool: HTMLElement;
  cards: readonly [HTMLElement, HTMLElement, HTMLElement];
  reviewRows: readonly HTMLElement[];
  archiveRows: readonly HTMLElement[];
  miniFolder: HTMLElement | null;
  bars: readonly HTMLElement[];
  dots: readonly SVGElement[];
  reviewNumber: HTMLElement;
  organizeNumber: HTMLElement;
  incomeNumber: HTMLElement;
  ring: SVGCircleElement;
  line: SVGPathElement;
  typedReference: HTMLElement;
  typingMark: HTMLElement;
  loopProgress: HTMLElement;
};

export type ThreeCardSceneCallbacks = {
  onActiveChange: (index: 0 | 1 | 2, announce: boolean) => void;
  onReviewedCountChange: (count: number) => void;
  onRendererModeChange: (mode: ThreeCardRendererMode) => void;
  onPointerNoteChange: (note: string) => void;
};

export type ThreeCardController = {
  inspect: (index: 0 | 1 | 2) => void;
  sample: (time: number) => ThreeCardDebugState;
  getDebugState: () => ThreeCardDebugState;
  dispose: () => void;
};

type CardPose = {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  emphasis: number;
};

type ProgressState = {
  reviewed: number;
  organized: number;
  reference: number;
  incomeMinor: number;
  line: number;
  bar0: number;
  bar1: number;
  bar2: number;
};

const DURATION = 24;
const HOLD_TIMES: readonly [number, number, number] = [4.8, 12, 20.5];
const CHAPTER_START_TIMES: readonly [number, number, number] = [0, 7.5, 14.7];
const CONCEPT_IDS: readonly [ThreeCardConceptId, ThreeCardConceptId, ThreeCardConceptId] = [
  "verify",
  "organize",
  "understand",
];

const CONFIGURATIONS: readonly [
  readonly [CardPose, CardPose, CardPose],
  readonly [CardPose, CardPose, CardPose],
  readonly [CardPose, CardPose, CardPose],
] = [
  [
    { x: 16, y: -2, z: 110, rx: -0.02, ry: 0.035, rz: -0.025, emphasis: 1 },
    { x: -137, y: 22, z: -150, rx: 0.015, ry: 0.12, rz: -0.155, emphasis: 0 },
    { x: -125, y: 26, z: -175, rx: 0.02, ry: 0.1, rz: -0.13, emphasis: 0 },
  ],
  [
    { x: -137, y: 22, z: -150, rx: 0.015, ry: 0.12, rz: -0.155, emphasis: 0 },
    { x: 10, y: -2, z: 110, rx: -0.015, ry: -0.025, rz: 0.012, emphasis: 1 },
    { x: -125, y: 26, z: -175, rx: 0.02, ry: 0.1, rz: -0.13, emphasis: 0 },
  ],
  [
    { x: 130, y: 22, z: -175, rx: 0.015, ry: -0.1, rz: 0.14, emphasis: 0 },
    { x: 137, y: 25, z: -150, rx: 0.015, ry: -0.1, rz: 0.155, emphasis: 0 },
    { x: 10, y: -2, z: 110, rx: -0.015, ry: 0.025, rz: -0.012, emphasis: 1 },
  ],
];

const SELECTED_PROGRESS_KEYS: readonly [
  readonly (keyof ProgressState)[],
  readonly (keyof ProgressState)[],
  readonly (keyof ProgressState)[],
] = [["reviewed", "reference"], ["organized"], ["incomeMinor", "line", "bar0", "bar1", "bar2"]];

function createRoundedGeometry(
  width: number,
  height: number,
  radius: number,
  depth: number,
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const left = -width / 2;
  const bottom = -height / 2;
  shape.moveTo(left + radius, bottom);
  shape.lineTo(left + width - radius, bottom);
  shape.quadraticCurveTo(left + width, bottom, left + width, bottom + radius);
  shape.lineTo(left + width, bottom + height - radius);
  shape.quadraticCurveTo(left + width, bottom + height, left + width - radius, bottom + height);
  shape.lineTo(left + radius, bottom + height);
  shape.quadraticCurveTo(left, bottom + height, left, bottom + height - radius);
  shape.lineTo(left, bottom + radius);
  shape.quadraticCurveTo(left, bottom, left + radius, bottom);

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 1.5,
    bevelSize: 1.25,
    bevelSegments: 5,
    curveSegments: 16,
    steps: 1,
  });
  geometry.translate(0, 0, -depth / 2);
  return geometry;
}

function setText(element: HTMLElement, text: string): void {
  if (element.textContent !== text) {
    element.textContent = text;
  }
}

export function mountThreeCardScene(
  elements: ThreeCardSceneElements,
  callbacks: ThreeCardSceneCallbacks,
): ThreeCardController {
  const {
    stage,
    cardPool,
    cards,
    archiveRows,
    miniFolder,
    bars,
    dots,
    reviewNumber,
    organizeNumber,
    incomeNumber,
    ring,
    line,
    typedReference,
    typingMark,
    loopProgress,
  } = elements;

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
  const narrow = window.matchMedia("(max-width: 600px)");

  const progress: ProgressState = {
    reviewed: 0,
    organized: 0,
    reference: 0,
    incomeMinor: 0,
    line: 0,
    bar0: 0,
    bar1: 0,
    bar2: 0,
  };

  let disposed = false;
  let motionReduced = reduced.matches;
  let visible = true;
  let dirty = true;
  let active: 0 | 1 | 2 = 0;
  let activeInitialized = false;
  let lastReviewedCount = -1;
  let bounds: DOMRect | null = null;
  let navigation: gsap.core.Timeline | null = null;
  let selectedOverride: 0 | 1 | 2 | null = null;
  let renderer: THREE.WebGLRenderer | null = null;
  let rendererMode: ThreeCardRendererMode = "loading";
  let motionMode: ThreeCardMotionMode = "running";
  let graphicsActive = false;
  let frameCount = 0;
  let pointerX = 0;
  let pointerY = 0;
  let targetX = 0;
  let targetY = 0;
  let lastTick = 0;
  let lastWidth = 0;
  let lastHeight = 0;
  let lastDpr = 0;

  const cleanups: Array<() => void> = [];

  const webScene = new THREE.Scene();
  const htmlScene = new THREE.Scene();
  const world = new THREE.Group();
  const htmlWorld = new THREE.Group();
  webScene.add(world);
  htmlScene.add(htmlWorld);

  const camera = new THREE.PerspectiveCamera(34, 1, 1, 4000);
  const htmlRenderer = new CSS3DRenderer();
  htmlRenderer.domElement.className = "three-card-dom-stage";
  htmlRenderer.domElement.style.position = "absolute";
  htmlRenderer.domElement.style.inset = "0";
  htmlRenderer.domElement.style.pointerEvents = "none";

  function updateRendererMode(mode: ThreeCardRendererMode): void {
    rendererMode = mode;
    stage.dataset.renderer = mode;
    callbacks.onRendererModeChange(mode);
  }

  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: "default",
    });
    renderer.setClearColor(0xfff9ed, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    renderer.domElement.setAttribute("aria-hidden", "true");
    renderer.domElement.style.position = "absolute";
    renderer.domElement.style.inset = "0";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.pointerEvents = "none";
    stage.prepend(renderer.domElement);
    graphicsActive = true;

    const canvas = renderer.domElement;
    const onContextLost = (event: Event) => {
      event.preventDefault();
      graphicsActive = false;
      updateRendererMode("css-fallback");
    };
    const onContextRestored = () => {
      graphicsActive = true;
      updateRendererMode("webgl");
      dirty = true;
    };
    canvas.addEventListener("webglcontextlost", onContextLost);
    canvas.addEventListener("webglcontextrestored", onContextRestored);
    cleanups.push(() => {
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
    });
  } catch {
    renderer = null;
    graphicsActive = false;
  }

  updateRendererMode(graphicsActive ? "webgl" : "css-fallback");
  stage.append(htmlRenderer.domElement);

  webScene.add(new THREE.HemisphereLight(0xfffdf7, 0x8ea393, 2.2));
  const keyLight = new THREE.DirectionalLight(0xfff9ed, 2.6);
  keyLight.position.set(-300, 500, 850);
  webScene.add(keyLight);
  const rimLight = new THREE.DirectionalLight(0x9fb8a5, 1.4);
  rimLight.position.set(450, -120, 350);
  webScene.add(rimLight);

  const states: CardPose[] = CONFIGURATIONS.map((poses) => ({ ...poses[0] }));
  const geometry = createRoundedGeometry(400, 520, 18, 16);
  const materials: THREE.MeshPhysicalMaterial[] = [];

  const objects = cards.map((face, index) => {
    const material = new THREE.MeshPhysicalMaterial({
      color: index === 1 ? 0x194b3a : 0xe5ddc9,
      roughness: index === 1 ? 0.52 : 0.72,
      metalness: 0.02,
      clearcoat: index === 1 ? 0.16 : 0.05,
      clearcoatRoughness: 0.58,
    });
    materials.push(material);
    const mesh = new THREE.Mesh(geometry, material);
    world.add(mesh);
    const html = new CSS3DObject(face);
    htmlWorld.add(html);
    return { mesh, html, face, material };
  });

  function setActive(index: 0 | 1 | 2, announce = false): void {
    if (activeInitialized && index === active && !announce) return;
    activeInitialized = true;
    active = index;
    stage.dataset.concept = CONCEPT_IDS[index];
    cards.forEach((face, number) => {
      face.inert = number !== index;
      face.setAttribute("aria-hidden", String(number !== index));
    });
    callbacks.onActiveChange(index, announce);
  }

  function updateUI(): void {
    if (disposed) return;
    const time = timeline.time();
    const index: 0 | 1 | 2 =
      selectedOverride ?? (time < 7.2 ? 0 : time < 14.4 ? 1 : time < 22.6 ? 2 : 0);
    setActive(index);

    const reviewed = Math.min(3, Math.floor(progress.reviewed + 0.0001));
    const organized = Math.min(3, Math.round(progress.organized));
    setText(reviewNumber, String(reviewed));
    setText(organizeNumber, String(organized));
    setText(incomeNumber, formatJourneyMoney(Math.round(progress.incomeMinor)));
    ring.style.strokeDashoffset = String(151 * (1 - progress.reviewed / 3));

    const reference = JOURNEY_RECORDS[2].reference;
    setText(typedReference, reference.slice(0, Math.round(progress.reference * reference.length)));
    typingMark.style.opacity = progress.reference > 0.99 ? "0" : "1";

    if (reviewed !== lastReviewedCount) {
      lastReviewedCount = reviewed;
      callbacks.onReviewedCountChange(reviewed);
    }

    line.style.strokeDashoffset = String(1 - progress.line);
    const barValues = [progress.bar0, progress.bar1, progress.bar2];
    bars.forEach((bar, number) => {
      const value = barValues[number] ?? 0;
      bar.style.transform = `scaleY(${value.toFixed(3)})`;
    });
    dots.forEach((dot, number) => {
      dot.style.opacity = progress.line > (number + 1) / 3 - 0.08 ? "1" : "0";
    });
    loopProgress.style.transform = `scaleX(${(time / DURATION).toFixed(4)})`;
    dirty = true;
  }

  const timeline = gsap.timeline({ paused: true, repeat: -1, onUpdate: updateUI });
  timeline.set(
    progress,
    {
      reviewed: 0,
      organized: 0,
      reference: 0,
      incomeMinor: 0,
      line: 0,
      bar0: 0,
      bar1: 0,
      bar2: 0,
    },
    0,
  );
  timeline.set(archiveRows, { x: -26, y: 15, opacity: 0 }, 0);
  timeline.to(progress, { reference: 1, duration: 1.2, ease: "none" }, 0.65);
  timeline.to(progress, { reviewed: 1, duration: 0.5, ease: "power2.out" }, 2.1);
  timeline.to(progress, { reviewed: 2, duration: 0.5, ease: "power2.out" }, 2.95);
  timeline.to(progress, { reviewed: 3, duration: 0.5, ease: "power2.out" }, 3.8);

  states.forEach((state, index) => {
    const config = CONFIGURATIONS[index];
    if (!config) return;
    timeline.to(state, { ...config[1], duration: 1.7, ease: "power2.inOut" }, 5.8);
    timeline.to(state, { ...config[2], duration: 1.7, ease: "power2.inOut" }, 13);
    timeline.to(state, { ...config[0], duration: 1.8, ease: "power2.inOut" }, 22.2);
  });

  timeline.to(
    archiveRows,
    { x: 0, y: 0, opacity: 1, stagger: 0.55, duration: 0.8, ease: "power3.out" },
    7.8,
  );
  timeline.to(progress, { organized: 1, duration: 0.2, ease: "none" }, 8.45);
  timeline.to(progress, { organized: 2, duration: 0.2, ease: "none" }, 9);
  timeline.to(progress, { organized: 3, duration: 0.2, ease: "none" }, 9.55);
  if (miniFolder) {
    timeline.fromTo(
      miniFolder,
      { rotation: -4 },
      { rotation: 0, duration: 1, ease: "power3.out" },
      7.8,
    );
  }
  timeline.to(
    progress,
    { incomeMinor: JOURNEY_CUMULATIVE_MINOR[0], bar0: 1, duration: 0.8, ease: "power2.out" },
    15.2,
  );
  timeline.to(
    progress,
    { incomeMinor: JOURNEY_CUMULATIVE_MINOR[1], bar1: 1, duration: 0.8, ease: "power2.out" },
    16.2,
  );
  timeline.to(
    progress,
    { incomeMinor: JOURNEY_TOTAL_MINOR, bar2: 1, duration: 0.85, ease: "power2.out" },
    17.2,
  );
  timeline.to(progress, { line: 1, duration: 2.9, ease: "power2.inOut" }, 15.25);
  timeline.set(progress, { reviewed: 0, reference: 0 }, 21.9);

  function render(): void {
    if (disposed || !visible || document.hidden) return;
    const time = timeline.time();
    const angle = (time / DURATION) * Math.PI * 2;
    const quiet = motionReduced;

    world.rotation.set(pointerY, pointerX, 0);
    htmlWorld.rotation.copy(world.rotation);

    objects.forEach((object, index) => {
      const state = states[index];
      if (!state) return;
      const mobile = narrow.matches;
      const drift = quiet
        ? 0
        : Math.sin(angle + (index * Math.PI * 2) / 3) * 1.4 * (1 - state.emphasis);
      object.mesh.position.set(
        state.x * (mobile ? 0.13 : 1),
        state.y * (mobile ? 0.18 : 1) + drift,
        state.z * (mobile ? 0.14 : 1),
      );
      object.mesh.rotation.set(
        state.rx * (mobile ? 0.35 : 1),
        state.ry * (mobile ? 0.35 : 1),
        state.rz * (mobile ? 0.35 : 1),
      );
      object.html.position.copy(object.mesh.position);
      object.html.quaternion.copy(object.mesh.quaternion);
      object.html.translateZ(10.25);

      const opacity = mobile ? Math.max(0, Math.min(1, state.emphasis)) : 1;
      object.face.style.opacity = String(opacity);
      object.mesh.visible = opacity > 0.01;
      object.material.transparent = mobile;
      object.material.opacity = opacity;
    });

    if (graphicsActive && renderer) {
      renderer.render(webScene, camera);
    }
    htmlRenderer.render(htmlScene, camera);
    dirty = false;
    frameCount += 1;
  }

  function resize(): void {
    if (disposed) return;
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    if (!width || !height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(3200000 / (width * height)));
    if (width === lastWidth && height === lastHeight && dpr === lastDpr) return;
    lastWidth = width;
    lastHeight = height;
    lastDpr = dpr;
    camera.aspect = width / height;
    const faceWidth = Math.min(
      width * (narrow.matches ? 0.82 : 0.56),
      ((height - 44) * 400) / 520,
      356,
    );
    const cameraDistance =
      (400 * height) / (2 * faceWidth * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    camera.position.set(0, 4, cameraDistance + (narrow.matches ? 15.4 : 110));
    camera.lookAt(0, 4, 0);
    camera.updateProjectionMatrix();
    htmlRenderer.setSize(width, height);
    if (renderer) {
      renderer.setPixelRatio(dpr);
      renderer.setSize(width, height, false);
    }
    bounds = null;
    dirty = true;
    render();
  }

  function syncPlayback(): void {
    if (disposed) return;
    const canRun = visible && !document.hidden && !motionReduced;
    if (navigation) {
      if (canRun) navigation.resume();
      else navigation.pause();
    }
    if (canRun && !navigation) {
      timeline.play();
    } else {
      timeline.pause();
    }
    motionMode = motionReduced ? "reduced" : !visible || document.hidden ? "suspended" : "running";
    stage.dataset.motion = motionMode;
  }

  function inspect(index: 0 | 1 | 2): void {
    if (disposed || index === active) return;
    const previousPoses = states.map(({ x, y, z, rx, ry, rz, emphasis }) => ({
      x,
      y,
      z,
      rx,
      ry,
      rz,
      emphasis,
    }));
    const previousProgress: ProgressState = { ...progress };
    navigation?.kill();
    navigation = null;
    selectedOverride = index;
    setActive(index, true);
    timeline.pause();

    if (motionReduced) {
      timeline.time(HOLD_TIMES[index], false);
      selectedOverride = null;
      updateUI();
      setActive(index, true);
      dirty = true;
      render();
    } else {
      timeline.time(CHAPTER_START_TIMES[index], true);
      const chapterProgress: ProgressState = { ...progress };
      Object.assign(progress, previousProgress);
      for (const key of SELECTED_PROGRESS_KEYS[index]) {
        progress[key] = chapterProgress[key];
      }
      updateUI();
      Object.assign(progress, chapterProgress);
      states.forEach((state, card) => {
        const previousPose = previousPoses[card];
        if (previousPose) {
          Object.assign(state, previousPose);
        }
      });

      navigation = gsap.timeline({
        paused: true,
        onUpdate: () => {
          dirty = true;
        },
        onComplete: () => {
          selectedOverride = null;
          navigation = null;
          setActive(index, true);
          dirty = true;
          syncPlayback();
        },
      });
      states.forEach((state, card) => {
        const targetConfig = CONFIGURATIONS[card]?.[index];
        if (targetConfig) {
          navigation?.to(state, { ...targetConfig, duration: 0.8, ease: "power3.out" }, 0);
        }
      });
      dirty = true;
    }
    syncPlayback();
  }

  function getDebugState(): ThreeCardDebugState {
    return {
      time: timeline.time(),
      totalTime: timeline.totalTime(),
      duration: timeline.duration(),
      phase: active,
      reviewed: Number(reviewNumber.textContent ?? "0"),
      organized: Number(organizeNumber.textContent ?? "0"),
      incomeMinor: Math.round(progress.incomeMinor),
      totalMinor: JOURNEY_TOTAL_MINOR,
      renderer: rendererMode,
      frames: frameCount,
      dpr: renderer?.getPixelRatio() ?? 1,
      motion: motionMode,
      calls: renderer?.info.render.calls ?? 0,
      buffer: renderer
        ? { width: renderer.domElement.width, height: renderer.domElement.height }
        : null,
    };
  }

  function sample(time: number): ThreeCardDebugState {
    navigation?.kill();
    navigation = null;
    selectedOverride = null;
    timeline.time(time, false);
    updateUI();
    syncPlayback();
    render();
    return getDebugState();
  }

  function releasePointer(): void {
    targetX = 0;
    targetY = 0;
  }

  function preferencesChanged(): void {
    if (disposed) return;
    motionReduced = reduced.matches;
    releasePointer();
    pointerX = 0;
    pointerY = 0;
    if (motionReduced) {
      navigation?.kill();
      navigation = null;
      const index = selectedOverride ?? active;
      selectedOverride = null;
      timeline.pause(HOLD_TIMES[index], false);
    }
    callbacks.onPointerNoteChange(
      motionReduced
        ? "Choose a pillar to inspect at your pace"
        : finePointer.matches
          ? "Move your cursor to explore the depth"
          : "Tap a pillar to bring it into focus",
    );
    updateUI();
    syncPlayback();
    dirty = true;
    render();
    gsap.ticker.wake();
  }

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(stage);
  cleanups.push(() => resizeObserver.disconnect());

  const onWindowResize = () => resize();
  const onWindowScroll = () => {
    bounds = null;
  };
  window.addEventListener("resize", onWindowResize, { passive: true });
  window.addEventListener("scroll", onWindowScroll, { passive: true });
  cleanups.push(() => {
    window.removeEventListener("resize", onWindowResize);
    window.removeEventListener("scroll", onWindowScroll);
  });

  const onPointerEnter = () => {
    bounds = stage.getBoundingClientRect();
  };
  const onPointerMove = (event: PointerEvent) => {
    if (!finePointer.matches || motionReduced || event.pointerType === "touch") return;
    bounds ??= stage.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    targetX =
      Math.max(-0.5, Math.min(0.5, (event.clientX - bounds.left) / bounds.width - 0.5)) * 0.055;
    targetY =
      Math.max(-0.5, Math.min(0.5, (event.clientY - bounds.top) / bounds.height - 0.5)) * 0.035;
  };
  stage.addEventListener("pointerenter", onPointerEnter);
  stage.addEventListener("pointermove", onPointerMove, { passive: true });
  stage.addEventListener("pointerleave", releasePointer);
  stage.addEventListener("pointercancel", releasePointer);
  cleanups.push(() => {
    stage.removeEventListener("pointerenter", onPointerEnter);
    stage.removeEventListener("pointermove", onPointerMove);
    stage.removeEventListener("pointerleave", releasePointer);
    stage.removeEventListener("pointercancel", releasePointer);
  });

  const intersectionObserver = new IntersectionObserver((entries) => {
    visible = entries[0]?.isIntersecting ?? true;
    if (!visible) {
      targetX = 0;
      targetY = 0;
      pointerX = 0;
      pointerY = 0;
    }
    dirty = true;
    syncPlayback();
    if (visible) render();
  });
  intersectionObserver.observe(stage);
  cleanups.push(() => intersectionObserver.disconnect());

  const onVisibilityChange = () => {
    if (document.hidden) {
      releasePointer();
      pointerX = 0;
      pointerY = 0;
    }
    preferencesChanged();
  };
  document.addEventListener("visibilitychange", onVisibilityChange);
  reduced.addEventListener("change", preferencesChanged);
  finePointer.addEventListener("change", preferencesChanged);
  narrow.addEventListener("change", resize);
  cleanups.push(() => {
    document.removeEventListener("visibilitychange", onVisibilityChange);
    reduced.removeEventListener("change", preferencesChanged);
    finePointer.removeEventListener("change", preferencesChanged);
    narrow.removeEventListener("change", resize);
  });

  const tick = (time: number) => {
    if (disposed) return;
    if (motionReduced !== reduced.matches) {
      preferencesChanged();
    }
    const elapsed = Math.min(0.064, Math.max(0, time - lastTick));
    lastTick = time;
    if (visible && !document.hidden && !motionReduced) {
      const blend = 1 - Math.exp(-elapsed / 0.09);
      if (Math.abs(targetX - pointerX) + Math.abs(targetY - pointerY) > 0.00005) {
        pointerX += (targetX - pointerX) * blend;
        pointerY += (targetY - pointerY) * blend;
        dirty = true;
      }
    }
    if (dirty) render();
  };
  gsap.ticker.add(tick);
  cleanups.push(() => gsap.ticker.remove(tick));

  function dispose(): void {
    if (disposed) return;
    disposed = true;

    navigation?.kill();
    navigation = null;
    timeline.kill();

    for (let i = cleanups.length - 1; i >= 0; i -= 1) {
      cleanups[i]?.();
    }
    cleanups.length = 0;

    // Return React-owned card elements to their React container before tearing down CSS3DRenderer.
    cards.forEach((face) => {
      face.style.removeProperty("transform");
      face.style.removeProperty("opacity");
      face.style.removeProperty("position");
      face.style.removeProperty("pointer-events");
      face.inert = false;
      face.removeAttribute("aria-hidden");
      if (face.parentElement !== cardPool) {
        cardPool.appendChild(face);
      }
    });

    if (htmlRenderer.domElement.parentElement === stage) {
      htmlRenderer.domElement.remove();
    }

    geometry.dispose();
    for (const material of materials) {
      material.dispose();
    }
    materials.length = 0;

    if (renderer) {
      const canvas = renderer.domElement;
      renderer.dispose();
      if (canvas.parentElement === stage) {
        canvas.remove();
      }
      renderer = null;
    }

    delete stage.dataset.ready;
    delete stage.dataset.concept;
    delete stage.dataset.renderer;
    delete stage.dataset.motion;
  }

  timeline.time(0, false);
  resize();
  preferencesChanged();
  stage.dataset.ready = "true";

  return {
    inspect,
    sample,
    getDebugState,
    dispose,
  };
}
