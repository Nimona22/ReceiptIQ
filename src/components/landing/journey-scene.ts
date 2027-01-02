import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { gsap } from "gsap";
import {
  clampValue,
  dampValue,
  JOURNEY_BEAT_PROGRESS,
  JOURNEY_CHAPTERS,
  JOURNEY_CUMULATIVE_MINOR,
  JOURNEY_MOTION,
  JOURNEY_RECORDS,
  JOURNEY_TOTAL_MINOR,
  lerpValue,
  mapJourneyScrollProgress,
  phaseProgress,
  smootherstep,
  stepSpring,
  type JourneyRecord,
} from "./journey-data";
import { JourneyTextureFactory, resolveJourneyFonts } from "./journey-textures";

export type JourneyRendererMode = "idle" | "loading" | "webgl" | "unavailable";

export type JourneySceneCallbacks = {
  onReadyModeChange: (mode: "ready" | "fallback") => void;
  onRendererModeChange: (mode: JourneyRendererMode) => void;
  onActiveChapterChange: (index: 0 | 1 | 2) => void;
  onClosingSettledChange: (settled: boolean) => void;
  onReviewedChange: (reviewed: boolean) => void;
  onFanChange: (fan: boolean) => void;
  onSelectedRecordChange: (index: 0 | 1 | 2) => void;
};

export type JourneySceneElements = {
  root: HTMLElement;
  world: HTMLElement;
  progressLine: HTMLElement | null;
  copies: readonly HTMLElement[];
};

export type JourneyDebugState = {
  scrollProgress: number;
  targetProgress: number;
  progress: number;
  target: number;
  closing: number;
  stickyMode: "sticky" | "flow";
  chapter: number;
  totalMinor: number;
  reviewed: boolean;
  fan: boolean;
  selectedRecord: number;
  frames: number;
  paperIds: string[];
  coverAngle: number;
  stampVisible: boolean;
  stampOpacity: number;
  calls: number;
  triangles: number;
  renderer: JourneyRendererMode;
  reduced: boolean;
  visible: boolean;
  turn: number;
  turnVelocity: number;
  lenis: boolean;
  intro: number;
  paperBend: number[];
  paperPositions: number[][];
  camera: number[];
  lastDelta: number;
  averageDelta: number;
  size: { width: number; height: number };
  dpr: number;
  scrollRange: { start: number; end: number };
};

export type JourneyController = {
  goToChapter: (index: 0 | 1 | 2, immediate?: boolean) => void;
  triggerReview: () => void;
  toggleFan: () => void;
  selectRecord: (index: 0 | 1 | 2) => void;
  turnBy: (deltaRadians: number) => void;
  getDebugState: () => JourneyDebugState | null;
  dispose: () => void;
};

type CopyTrack = {
  element: HTMLElement;
  headingLines: HTMLElement[];
  opacity: number;
  offset: number;
  interactive: boolean | null;
};

type PaperSurface = {
  group: THREE.Group;
  face: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshPhysicalMaterial>;
  back: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  confirmedMap?: THREE.CanvasTexture;
};

type ChartBar = {
  group: THREE.Group;
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>;
  label: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshPhysicalMaterial>;
  material: THREE.MeshPhysicalMaterial;
  selection: number;
  height: number;
};

type Pose6 = readonly [number, number, number, number, number, number];
type Pose7 = readonly [number, number, number, number, number, number, number];
type Vec3Tuple = readonly [number, number, number];

type ChapterPose = {
  book: Pose6;
  cover: number;
  paper: readonly [Pose7, Pose7, Pose7];
  camera: Vec3Tuple;
  look: Vec3Tuple;
};

type DragState = {
  x: number;
  y: number;
  turn: number;
  id: number;
  lastX: number;
  lastAt: number;
  velocity: number;
};

const COLORS = {
  forest: 0x103d30,
  green: 0x194b3a,
  ivory: 0xfff9ed,
  paper: 0xfffdf7,
  coral: 0xff8068,
  sage: 0xc8ddd2,
} as const;

const POSES: readonly [ChapterPose, ChapterPose, ChapterPose] = [
  {
    book: [0.05, -0.38, -0.65, -0.27, -0.28, -0.13],
    cover: 0,
    paper: [
      [0.13, 0.46, 1.12, -0.035, -0.08, 0.075, 1],
      [-0.45, -0.15, -0.95, 0, -0.1, -0.12, 0.78],
      [0.55, -0.2, -1.05, 0, 0.1, 0.1, 0.78],
    ],
    camera: [3.8, 2.6, 10.6],
    look: [0, 0.03, 0],
  },
  {
    book: [0.95, -0.35, -0.2, -0.18, -0.16, -0.05],
    cover: -2.35,
    paper: [
      [-0.02, 0.59, 0.95, -0.015, -0.14, -0.16, 0.77],
      [0.7, 0.66, 0.68, -0.015, -0.05, 0.025, 0.73],
      [1.4, 0.64, 0.41, -0.015, 0.05, 0.19, 0.7],
    ],
    camera: [4.2, 4.1, 13.3],
    look: [-0.2, 0.05, 0.1],
  },
  {
    book: [1, -0.33, 0, -0.22, -0.16, -0.04],
    cover: -2.94,
    paper: [
      [1.1, -0.1, -0.32, -0.22, -0.16, -0.04, 0.53],
      [1.13, -0.1, -0.35, -0.22, -0.16, -0.04, 0.53],
      [1.15, -0.1, -0.38, -0.22, -0.16, -0.04, 0.53],
    ],
    camera: [4.6, 5.1, 15.6],
    look: [-0.3, -0.2, 0.1],
  },
];

function transformBetween(
  object: THREE.Object3D,
  a: Pose6 | Pose7,
  b: Pose6 | Pose7,
  t: number,
): void {
  object.position.set(lerpValue(a[0], b[0], t), lerpValue(a[1], b[1], t), lerpValue(a[2], b[2], t));
  object.rotation.set(lerpValue(a[3], b[3], t), lerpValue(a[4], b[4], t), lerpValue(a[5], b[5], t));
  if (a.length === 7 && b.length === 7) {
    object.scale.setScalar(lerpValue(a[6], b[6], t));
  }
}

function disposeObjectTree(root: THREE.Object3D): void {
  const disposedGeometries = new Set<THREE.BufferGeometry>();
  const disposedMaterials = new Set<THREE.Material>();

  root.traverse((node) => {
    if (node instanceof THREE.Mesh) {
      if (node.geometry && !disposedGeometries.has(node.geometry)) {
        disposedGeometries.add(node.geometry);
        node.geometry.dispose();
      }
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      for (const material of materials) {
        if (material && !disposedMaterials.has(material)) {
          disposedMaterials.add(material);
          material.dispose();
        }
      }
    }
  });
}

function measureHeaderHeight(): number {
  const header = document.querySelector<HTMLElement>(".landing-header");
  if (header) {
    const height = header.getBoundingClientRect().height;
    if (height > 0) return height;
  }
  return window.matchMedia("(max-width: 760px)").matches ? 64 : 76;
}

export function mountJourneyScene(
  elements: JourneySceneElements,
  callbacks: JourneySceneCallbacks,
  initialChapter: 0 | 1 | 2 = 0,
): JourneyController {
  const { root, world, progressLine, copies: copyElements } = elements;

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const mobileQuery = window.matchMedia("(max-width: 860px)");
  const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");

  const copies: CopyTrack[] = copyElements.map((element) => ({
    element,
    headingLines: Array.from(element.querySelectorAll<HTMLElement>("[data-text-line]")),
    opacity: -1,
    offset: -100,
    interactive: null,
  }));

  const cameraTarget = new THREE.Vector3();
  const cameraPosition = new THREE.Vector3();
  const cameraPaths: readonly [THREE.CubicBezierCurve3, THREE.CubicBezierCurve3] = [
    new THREE.CubicBezierCurve3(
      new THREE.Vector3(...POSES[0].camera),
      new THREE.Vector3(...POSES[0].camera).add(new THREE.Vector3(0.12, 0.5, -0.15)),
      new THREE.Vector3(...POSES[1].camera).add(new THREE.Vector3(-0.35, 0.25, -0.1)),
      new THREE.Vector3(...POSES[1].camera),
    ),
    new THREE.CubicBezierCurve3(
      new THREE.Vector3(...POSES[1].camera),
      new THREE.Vector3(...POSES[1].camera).add(new THREE.Vector3(0.12, 0.5, -0.15)),
      new THREE.Vector3(...POSES[2].camera).add(new THREE.Vector3(-0.35, 0.25, -0.1)),
      new THREE.Vector3(...POSES[2].camera),
    ),
  ];

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const ownedAnimations = new Set<gsap.core.Animation>();
  const cleanups: Array<() => void> = [];

  let disposed = false;
  let ready = false;
  let rendererMode: JourneyRendererMode = "loading";
  let renderer: THREE.WebGLRenderer | null = null;
  let scene: THREE.Scene | null = null;
  let camera: THREE.PerspectiveCamera | null = null;
  let assembly: THREE.Group | null = null;
  let book: THREE.Group | null = null;
  let frontHinge: THREE.Group | null = null;
  let papers: PaperSurface[] = [];
  let chart: THREE.Group | null = null;
  let bars: ChartBar[] = [];
  let stamp: THREE.Group | null = null;
  let stampMark: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshPhysicalMaterial> | null = null;
  let textureFactory: JourneyTextureFactory | null = null;
  let environmentTarget: THREE.WebGLRenderTarget | null = null;

  let lastTime = 0;
  let elapsed = 0;
  let scrollProgress: number = JOURNEY_BEAT_PROGRESS[initialChapter];
  let targetProgress: number = JOURNEY_BEAT_PROGRESS[initialChapter];
  let story: number = initialChapter;
  let closing = 0;
  let closingSettled: boolean | null = null;
  let stickyMode: "sticky" | "flow" = "flow";
  let scrollStart = 0;
  let scrollEnd = 1;
  let active: 0 | 1 | 2 = initialChapter;
  let activeInitialized = false;
  let selectedRecord: 0 | 1 | 2 = 0;
  let fan = false;
  let reviewed = false;
  let reviewInkBaked = false;
  let inViewport = true;
  let dirty = true;
  let renderCount = 0;
  let previousWidth = 0;
  let previousHeight = 0;
  let targetTurn = 0;
  let turn = 0;
  let targetTilt = 0;
  let tilt = 0;
  let turnVelocity = 0;
  let tiltVelocity = 0;
  let targetParallax = 0;
  let parallax = 0;
  let parallaxVelocity = 0;
  let drag: DragState | null = null;
  let dragMoved = false;
  let knownReduced = reduced.matches;
  let contextLost = false;
  let frameDelta = 0;
  let lastDelta = 0;
  let reviewTimeline: gsap.core.Timeline | null = null;
  let fanTween: gsap.core.Tween | null = null;
  let introTween: gsap.core.Tween | null = null;
  let activePointerId: number | null = null;

  const actions = {
    stamp: 0,
    mark: 0,
    fan: 0,
    press: 0,
    intro: reduced.matches ? 1 : 0,
  };

  function trackAnimation<T extends gsap.core.Animation>(animation: T): T {
    ownedAnimations.add(animation);
    const existingComplete = animation.eventCallback("onComplete");
    animation.eventCallback("onComplete", () => {
      ownedAnimations.delete(animation);
      if (typeof existingComplete === "function") {
        existingComplete();
      }
    });
    return animation;
  }

  function killOwnedAnimation(animation: gsap.core.Animation | null): void {
    if (!animation) return;
    ownedAnimations.delete(animation);
    animation.kill();
  }

  function setRendererMode(mode: JourneyRendererMode): void {
    if (rendererMode === mode) return;
    rendererMode = mode;
    world.dataset.renderer = mode;
    callbacks.onRendererModeChange(mode);
  }

  function setActiveChapter(index: 0 | 1 | 2): void {
    if (activeInitialized && index === active) return;
    activeInitialized = true;
    active = index;
    const chapter = JOURNEY_CHAPTERS[index];
    root.dataset.chapter = chapter.id;
    callbacks.onActiveChapterChange(index);
  }

  function flatPlane(
    texture: THREE.CanvasTexture,
    width: number,
    height: number,
    properties: THREE.MeshPhysicalMaterialParameters = {},
  ): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshPhysicalMaterial> {
    return new THREE.Mesh(
      new THREE.PlaneGeometry(width, height),
      new THREE.MeshPhysicalMaterial({
        map: texture,
        roughness: 0.84,
        side: THREE.DoubleSide,
        ...properties,
      }),
    );
  }

  function roundedBox<TMaterial extends THREE.Material>(
    width: number,
    height: number,
    depth: number,
    material: TMaterial,
    radius = 0.06,
  ): THREE.Mesh<THREE.BufferGeometry, TMaterial> {
    const mesh = new THREE.Mesh(new RoundedBoxGeometry(width, height, depth, 4, radius), material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  function buildPaper(
    record: JourneyRecord,
    grain: THREE.CanvasTexture,
    factory: JourneyTextureFactory,
  ): PaperSurface {
    const group = new THREE.Group();
    const geometry = new THREE.PlaneGeometry(2.15, 3.5, 32, 64);
    const positions = geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < positions.count; i += 1) {
      const x = positions.getX(i);
      const y = positions.getY(i);
      const lower = Math.max(0, -y - 0.65);
      const edge = Math.pow(Math.abs(x) / 1.075, 4);
      let z = lower * lower * 0.15 + edge * 0.035 + Math.sin(y * 2.2) * 0.018;
      if (x > 0.72 && y > 1.38) {
        z += (x - 0.72) * (y - 1.38) * 2;
      }
      positions.setZ(i, z);
      if (y < -1.74) {
        positions.setY(i, y + (i % 2) * 0.035);
      }
    }
    geometry.computeVertexNormals();

    const bent = geometry.clone();
    const settled = geometry.clone();
    const bentPos = bent.attributes.position as THREE.BufferAttribute;
    const settledPos = settled.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < positions.count; i += 1) {
      const x = positions.getX(i);
      const y = positions.getY(i);
      const length = (y + 1.75) / 3.5;
      bentPos.setZ(i, positions.getZ(i) + Math.sin(length * Math.PI) * (0.24 + x * 0.11));
      settledPos.setZ(i, positions.getZ(i) * 0.12);
    }
    bent.computeVertexNormals();
    settled.computeVertexNormals();
    geometry.morphAttributes.position = [bentPos.clone(), settledPos.clone()];
    geometry.morphAttributes.normal = [
      (bent.attributes.normal as THREE.BufferAttribute).clone(),
      (settled.attributes.normal as THREE.BufferAttribute).clone(),
    ];
    bent.dispose();
    settled.dispose();

    const material = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: factory.createReceiptTexture(record, false),
      roughness: 0.86,
      metalness: 0,
      side: THREE.FrontSide,
      bumpMap: grain,
      bumpScale: 0.004,
      sheen: 0.22,
      sheenRoughness: 0.85,
    });
    const face = new THREE.Mesh(geometry, material);
    face.castShadow = true;
    face.receiveShadow = true;
    group.add(face);

    const back = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({
        color: COLORS.ivory,
        roughness: 0.9,
        side: THREE.BackSide,
        bumpMap: grain,
        bumpScale: 0.004,
      }),
    );
    back.position.z = -0.008;
    group.add(back);

    const foldGeometry = new THREE.BufferGeometry();
    foldGeometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute([0.73, 1.75, 0.055, 1.075, 1.39, 0.04, 0.96, 1.66, 0.19], 3),
    );
    foldGeometry.computeVertexNormals();
    const fold = new THREE.Mesh(
      foldGeometry,
      new THREE.MeshPhysicalMaterial({
        color: COLORS.coral,
        roughness: 0.66,
        side: THREE.DoubleSide,
      }),
    );
    fold.castShadow = true;
    group.add(fold);

    return { group, face, back };
  }

  function buildObjects(activeRenderer: THREE.WebGLRenderer, factory: JourneyTextureFactory): void {
    if (!assembly) return;
    const grain = factory.createGrainTexture();
    const coverMaterial = new THREE.MeshPhysicalMaterial({
      color: COLORS.green,
      roughness: 0.54,
      metalness: 0.035,
      bumpMap: grain,
      bumpScale: 0.018,
      clearcoat: 0.18,
      clearcoatRoughness: 0.62,
      sheen: 0.2,
      sheenColor: new THREE.Color(0x729b7b),
      sheenRoughness: 0.85,
    });
    const pageMaterial = new THREE.MeshStandardMaterial({ color: 0xf2ead6, roughness: 0.9 });

    book = new THREE.Group();
    assembly.add(book);

    const backCover = roundedBox(4.65, 3.45, 0.12, coverMaterial, 0.08);
    backCover.position.z = -0.22;
    book.add(backCover);

    const pageBlock = roundedBox(4.4, 3.22, 0.26, pageMaterial, 0.05);
    pageBlock.position.z = -0.01;
    book.add(pageBlock);

    for (let i = 0; i < 10; i += 1) {
      const edge = new THREE.Mesh(
        new THREE.BoxGeometry(4.32, 0.013, 0.008),
        new THREE.MeshStandardMaterial({
          color: i % 2 ? 0xd2cbb7 : 0xfff9ed,
          roughness: 1,
        }),
      );
      edge.position.set(0.015, -1.615, -0.12 + i * 0.025);
      book.add(edge);
    }

    const pageFace = flatPlane(factory.createLedgerTexture(), 4.32, 3.18, {
      roughness: 0.92,
      bumpMap: grain,
      bumpScale: 0.003,
    });
    pageFace.position.z = 0.127;
    book.add(pageFace);

    frontHinge = new THREE.Group();
    frontHinge.position.set(-2.31, 0, 0.2);
    book.add(frontHinge);

    const front = roundedBox(4.65, 3.45, 0.12, coverMaterial, 0.08);
    front.position.x = 2.31;
    frontHinge.add(front);

    const coverPrint = flatPlane(factory.createCoverTexture(), 4.59, 3.39, {
      roughness: 0.54,
      bumpMap: grain,
      bumpScale: 0.018,
      clearcoat: 0.18,
      clearcoatRoughness: 0.62,
      sheen: 0.2,
    });
    coverPrint.position.set(2.31, 0, 0.061);
    frontHinge.add(coverPrint);

    const inside = flatPlane(factory.createInsideCoverTexture(), 4.55, 3.35);
    inside.position.set(2.31, 0, -0.065);
    inside.rotation.y = Math.PI;
    frontHinge.add(inside);

    const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 3.26, 20), coverMaterial);
    spine.position.set(-2.24, 0, -0.02);
    book.add(spine);

    const bindingMaterial = new THREE.MeshPhysicalMaterial({
      color: 0xc9b88f,
      roughness: 0.4,
      metalness: 0.65,
    });
    for (const y of [-1.12, 1.12]) {
      const band = new THREE.Mesh(
        new THREE.CylinderGeometry(0.139, 0.139, 0.075, 24),
        bindingMaterial,
      );
      band.position.set(-2.24, y, -0.02);
      band.castShadow = true;
      book.add(band);
    }

    for (let i = 0; i < 3; i += 1) {
      const tabColor = i === 0 ? COLORS.coral : i === 1 ? 0xb5c9a7 : 0xe8e4ce;
      const tab = roundedBox(
        0.51,
        0.26,
        0.035,
        new THREE.MeshStandardMaterial({ color: tabColor, roughness: 0.8 }),
        0.035,
      );
      tab.position.set(-1.12 + i * 1.08, 1.72, -0.15);
      book.add(tab);
    }

    const markShape = new THREE.Shape();
    markShape.moveTo(0, 0);
    markShape.lineTo(0, 0.5);
    markShape.lineTo(0.28, 0.5);
    markShape.bezierCurveTo(0.55, 0.5, 0.57, 0.17, 0.33, 0.15);
    markShape.lineTo(0.52, -0.02);
    markShape.lineTo(0.3, -0.02);
    markShape.lineTo(0.15, 0.15);
    markShape.lineTo(0.15, 0);
    markShape.closePath();
    const hole = new THREE.Path();
    hole.moveTo(0.15, 0.28);
    hole.lineTo(0.28, 0.28);
    hole.bezierCurveTo(0.4, 0.28, 0.4, 0.39, 0.28, 0.39);
    hole.lineTo(0.15, 0.39);
    hole.closePath();
    markShape.holes.push(hole);

    const mark = new THREE.Mesh(
      new THREE.ExtrudeGeometry(markShape, {
        depth: 0.012,
        bevelEnabled: true,
        bevelSize: 0.005,
        bevelThickness: 0.004,
        bevelSegments: 2,
        steps: 1,
      }),
      new THREE.MeshStandardMaterial({ color: 0xcbd8b9, roughness: 0.43, metalness: 0.18 }),
    );
    mark.position.set(2.06, 0.68, 0.068);
    frontHinge.add(mark);

    papers = JOURNEY_RECORDS.map((record) => {
      const item = buildPaper(record, grain, factory);
      assembly?.add(item.group);
      return item;
    });

    const heroPaper = papers[0];
    if (heroPaper) {
      heroPaper.confirmedMap = factory.createReceiptTexture(JOURNEY_RECORDS[0], true);
      activeRenderer.initTexture(heroPaper.confirmedMap);

      stampMark = flatPlane(factory.createStampMarkTexture(), 1.86, 0.55, {
        transparent: true,
        depthWrite: false,
      });
      stampMark.position.set(0, -0.21, 0.06);
      stampMark.material.opacity = 0;
      heroPaper.group.add(stampMark);

      stamp = new THREE.Group();
      heroPaper.group.add(stamp);
      const stampBase = roundedBox(
        1.94,
        0.65,
        0.14,
        new THREE.MeshStandardMaterial({ color: 0x0d3528, roughness: 0.57, metalness: 0.08 }),
        0.06,
      );
      stamp.add(stampBase);
      const stampTop = roundedBox(
        1.78,
        0.5,
        0.1,
        new THREE.MeshStandardMaterial({ color: COLORS.coral, roughness: 0.49 }),
        0.055,
      );
      stampTop.position.z = 0.12;
      stamp.add(stampTop);
      const handle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.26, 0.59, 24),
        new THREE.MeshPhysicalMaterial({ color: 0x153e2e, roughness: 0.4, clearcoat: 0.25 }),
      );
      handle.rotation.x = Math.PI / 2;
      handle.position.z = 0.43;
      stamp.add(handle);
      stamp.visible = false;
    }

    chart = new THREE.Group();
    chart.position.set(0.06, -0.13, 0.15);
    book.add(chart);

    bars = JOURNEY_CUMULATIVE_MINOR.map((amount, index) => {
      const group = new THREE.Group();
      group.position.set(-1.25 + index * 1.2, -0.23, 0);
      chart?.add(group);
      const barColor = index === 2 ? COLORS.coral : index === 0 ? 0xb9ceb0 : 0xd0debf;
      const material = new THREE.MeshPhysicalMaterial({
        color: barColor,
        roughness: 0.49,
        metalness: 0.015,
        clearcoat: 0.15,
        clearcoatRoughness: 0.6,
      });
      const mesh = roundedBox(0.62, 0.83, 1, material, 0.035);
      mesh.userData.recordIndex = index;
      group.add(mesh);

      const label = flatPlane(
        factory.createBarLabelTexture((amount / 100).toLocaleString("en-US"), "ETB", true),
        0.62,
        0.31,
      );
      group.add(label);

      return {
        group,
        mesh,
        label,
        material,
        selection: 0,
        height: 0.5 + (amount / JOURNEY_TOTAL_MINOR) * 1.25,
      };
    });
  }

  function refreshEnvironment(): void {
    if (!renderer || !scene) return;
    const pmrem = new THREE.PMREMGenerator(renderer);
    const environment = new RoomEnvironment();
    const previous = environmentTarget;
    environmentTarget = pmrem.fromScene(environment, 0.04);
    scene.environment = environmentTarget.texture;
    scene.environmentIntensity = 0.4;
    environment.dispose();
    pmrem.dispose();
    previous?.dispose();
  }

  function measureLayout(): void {
    const headerHeight = measureHeaderHeight();
    root.style.setProperty("--journey-header-height", `${headerHeight}px`);
    const usableHeight = window.innerHeight - headerHeight;
    const canStick = !reduced.matches && !mobileQuery.matches && usableHeight >= 600;
    const nextMode: "sticky" | "flow" = canStick ? "sticky" : "flow";
    if (stickyMode !== nextMode || root.dataset.stickyMode !== nextMode) {
      stickyMode = nextMode;
      root.dataset.stickyMode = nextMode;
    }

    const rect = root.getBoundingClientRect();
    const rootTop = rect.top + window.scrollY;
    const rootBottom = rect.bottom + window.scrollY;
    scrollStart = Math.max(0, Math.round(rootTop - headerHeight));
    scrollEnd = Math.max(scrollStart + 1, Math.round(rootBottom - window.innerHeight));
  }

  function readScroll(): void {
    if (stickyMode !== "sticky") {
      dirty = true;
      return;
    }
    const span = Math.max(1, scrollEnd - scrollStart);
    targetProgress = clampValue((window.scrollY - scrollStart) / span, 0, 1);
    if (reduced.matches) {
      scrollProgress = targetProgress;
    }
    dirty = true;
  }

  function updateScene(delta: number): void {
    if (!ready || !book || !frontHinge || !assembly || !camera || !chart) return;

    scrollProgress = reduced.matches
      ? targetProgress
      : dampValue(scrollProgress, targetProgress, JOURNEY_MOTION.scrollDamping, delta);
    if (Math.abs(targetProgress - scrollProgress) < 0.0001) {
      scrollProgress = targetProgress;
    }

    const choreography = mapJourneyScrollProgress(scrollProgress);
    story = choreography.story;
    closing = stickyMode === "sticky" ? choreography.closing : 1;

    const isClosingSettled = stickyMode !== "sticky" || closing >= 0.2;
    if (closingSettled !== isClosingSettled) {
      closingSettled = isClosingSettled;
      callbacks.onClosingSettledChange(isClosingSettled);
    }

    if (reduced.matches) {
      turn = targetTurn;
      tilt = targetTilt;
      parallax = 0;
      turnVelocity = 0;
      tiltVelocity = 0;
      parallaxVelocity = 0;
    } else {
      [turn, turnVelocity] = stepSpring(turn, turnVelocity, targetTurn, delta);
      [tilt, tiltVelocity] = stepSpring(tilt, tiltVelocity, targetTilt, delta);
      [parallax, parallaxVelocity] = stepSpring(parallax, parallaxVelocity, targetParallax, delta);
    }

    const segmentIndex = Math.min(1, Math.floor(story)) as 0 | 1;
    const local = story - segmentIndex;
    const t = phaseProgress(local, 0.08, 0.92);
    const a = POSES[segmentIndex];
    const b = POSES[segmentIndex + 1] ?? POSES[2];

    transformBetween(book, a.book, b.book, t);

    const coverProgress = phaseProgress(
      local,
      segmentIndex === 0 ? 0.18 : 0.12,
      segmentIndex === 0 ? 0.85 : 0.76,
    );
    const archiveWeight = 1 - Math.min(1, Math.abs(story - 1));
    frontHinge.rotation.y =
      lerpValue(a.cover, b.cover, coverProgress) - actions.fan * 0.25 * archiveWeight;

    const arrival = 1 - smootherstep(actions.intro);
    book.position.y -= arrival * 0.25;
    book.rotation.z -= arrival * 0.035;

    papers.forEach((item, number) => {
      const aPaper = a.paper[number];
      const bPaper = b.paper[number];
      if (!aPaper || !bPaper) return;

      const travel = phaseProgress(local, 0.12 + number * 0.06, 0.76 + number * 0.06);
      const arc = Math.sin(Math.PI * travel);
      transformBetween(item.group, aPaper, bPaper, travel);

      item.group.position.y += arc * (0.22 + number * 0.06);
      item.group.position.z += arc * 0.35;
      item.group.rotation.z += arc * (number - 1) * 0.045;
      item.group.position.x += (number - 1) * actions.fan * 0.35 * archiveWeight;
      item.group.position.y += actions.fan * (0.2 + number * 0.08) * archiveWeight;
      item.group.rotation.z += (number - 1) * actions.fan * 0.09 * archiveWeight;

      if (!reduced.matches) {
        item.group.position.y +=
          Math.sin(elapsed * 0.65 + number * 1.2) * 0.018 * (1 - Math.min(story, 1));
        item.group.rotation.x += Math.sin(elapsed * 0.55) * 0.008 * (1 - Math.min(story, 1));
      }

      item.group.position.y += arrival * (0.3 + number * 0.06);
      item.group.rotation.z += arrival * 0.045;
      if (number === 0) {
        item.group.position.z -= actions.press * 0.035;
      }

      const breath = reduced.matches
        ? 0
        : (Math.sin(elapsed * 0.65 + number * 0.7) + 1) * 0.025 * (1 - Math.min(story, 1));

      const bendInfluence = Math.min(
        0.9,
        arc * 0.65 + breath + (number === 0 ? actions.press * 0.12 : 0),
      );
      const settleInfluence = phaseProgress(story, 1.18, 1.88);
      for (const surface of [item.face, item.back]) {
        if (surface.morphTargetInfluences) {
          surface.morphTargetInfluences[0] = bendInfluence;
          surface.morphTargetInfluences[1] = settleInfluence;
        }
      }
    });

    assembly.rotation.set(tilt, turn + parallax, 0);

    if (stamp) {
      stamp.position.set((1 - actions.stamp) * 0.18, -0.2, 0.17 + (1 - actions.stamp) * 1.7);
      stamp.rotation.set((1 - actions.stamp) * 0.1, 0, -0.06 + (1 - actions.stamp) * 0.08);
    }

    if (stampMark) {
      stampMark.material.opacity = actions.mark;
    }

    const heroPaper = papers[0];
    if (actions.mark === 1 && !reviewInkBaked && heroPaper?.confirmedMap && stampMark) {
      heroPaper.face.material.map = heroPaper.confirmedMap;
      heroPaper.face.material.needsUpdate = true;
      stampMark.visible = false;
      reviewInkBaked = true;
    }

    const chartProgress = phaseProgress(story, 1.4, 1.94);
    chart.visible = chartProgress > 0.001;
    bars.forEach((bar, number) => {
      const grow = smootherstep(chartProgress * 1.4 - number * 0.16);
      const height = Math.max(0.005, bar.height * grow);
      bar.mesh.scale.z = height;
      bar.mesh.position.z = height / 2;
      bar.label.position.set(0, 0, height + 0.007);
      bar.label.visible = grow > 0.2;
      const chosen = number === selectedRecord;
      bar.selection = reduced.matches
        ? Number(chosen)
        : dampValue(bar.selection, Number(chosen), 10, delta);
      bar.group.position.z = bar.selection * 0.06;
      bar.material.emissive.set(0x264425);
      bar.material.emissiveIntensity = bar.selection * 0.11;
    });

    cameraPaths[segmentIndex].getPoint(t, cameraPosition);
    const factor =
      stickyMode === "sticky"
        ? clampValue(Math.max(1.12, 1.02 / camera.aspect), 1.05, 1.38)
        : clampValue(1.06 / camera.aspect, 0.88, 1.32);
    camera.position.copy(cameraPosition).multiplyScalar(factor * (1 + arrival * 0.035));
    cameraTarget.set(
      lerpValue(a.look[0], b.look[0], t),
      lerpValue(a.look[1], b.look[1], t),
      lerpValue(a.look[2], b.look[2], t),
    );
    camera.lookAt(cameraTarget);

    if (progressLine) {
      progressLine.style.transform = `scaleX(${scrollProgress})`;
    }

    setActiveChapter(choreography.chapter);

    if (root.dataset.journeyReady !== "true") return;

    copies.forEach((copy, index) => {
      if (stickyMode !== "sticky" || reduced.matches) {
        const isCurrent = index === active;
        const opacity = isCurrent ? 1 : 0;
        if (copy.opacity !== opacity) {
          copy.element.style.opacity = String(opacity);
          copy.element.style.visibility = isCurrent ? "visible" : "hidden";
          copy.element.style.removeProperty("transform");
          copy.headingLines.forEach((line) => line.style.removeProperty("transform"));
          copy.opacity = opacity;
          copy.offset = 0;
        }
        if (copy.interactive !== isCurrent) {
          copy.element.inert = !isCurrent;
          copy.interactive = isCurrent;
        }
        return;
      }

      const opacity = 1 - phaseProgress(Math.abs(story - index), 0.14, 0.46);
      // One reversible pose from the existing story, settled throughout each
      // chapter's hold. Only the masked heading moves; supporting copy stays put.
      const offset = Math.sign(index - story) * (1 - opacity) * 115;
      if (Math.abs(copy.opacity - opacity) > 0.001) {
        copy.element.style.opacity = String(opacity);
        copy.element.style.visibility = opacity > 0.001 ? "visible" : "hidden";
        copy.opacity = opacity;
      }
      if (copy.offset !== offset) {
        copy.headingLines.forEach((line) => {
          line.style.transform = `translateY(${offset}%)`;
        });
        copy.offset = offset;
      }
      const interactive = index === active && opacity > 0.5;
      if (copy.interactive !== interactive) {
        copy.element.inert = !interactive;
        copy.interactive = interactive;
      }
    });
  }

  function resize(): void {
    if (!renderer || !camera) return;
    measureLayout();

    for (const copy of copies) {
      copy.offset = -100;
      copy.opacity = -1;
    }

    const width = world.clientWidth;
    const height = world.clientHeight;
    readScroll();
    if (!width || !height || (width === previousWidth && height === previousHeight)) return;
    previousWidth = width;
    previousHeight = height;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(2700000 / (width * height))),
    );
    renderer.setSize(width, height, false);
    readScroll();
    dirty = true;
  }

  function syncMotionPreference(): void {
    if (knownReduced === reduced.matches) return;
    knownReduced = reduced.matches;
    measureLayout();
    scrollProgress = targetProgress;
    targetTilt = 0;
    tilt = 0;
    targetParallax = 0;
    parallax = 0;
    turnVelocity = 0;
    tiltVelocity = 0;
    parallaxVelocity = 0;
    if (reduced.matches) {
      killOwnedAnimation(reviewTimeline);
      killOwnedAnimation(fanTween);
      killOwnedAnimation(introTween);
      reviewTimeline = null;
      fanTween = null;
      introTween = null;
      actions.intro = 1;
      actions.press = 0;
      actions.fan = Number(fan);
      actions.mark = Number(reviewed);
      if (stamp) stamp.visible = false;
    }
    dirty = true;
  }

  function goToChapter(index: 0 | 1 | 2, immediate = false): void {
    measureLayout();
    const beatProgress = JOURNEY_BEAT_PROGRESS[index];

    if (stickyMode === "sticky") {
      const span = Math.max(1, scrollEnd - scrollStart);
      const targetTop = Math.round(scrollStart + span * beatProgress);
      window.scrollTo({
        top: targetTop,
        behavior: immediate || reduced.matches ? "instant" : "smooth",
      });
      if (immediate || reduced.matches) {
        scrollProgress = beatProgress;
        targetProgress = beatProgress;
        setActiveChapter(index);
        dirty = true;
      }
      return;
    }

    targetProgress = beatProgress;
    if (immediate || reduced.matches) {
      scrollProgress = beatProgress;
    }
    setActiveChapter(index);
    dirty = true;
  }

  function selectRecord(index: 0 | 1 | 2): void {
    const clamped = clampValue(index, 0, 2) as 0 | 1 | 2;
    selectedRecord = clamped;
    callbacks.onSelectedRecordChange(clamped);
    dirty = true;
  }

  function triggerReview(): void {
    if (!ready || reviewed) return;
    reviewed = true;
    callbacks.onReviewedChange(true);
    if (reduced.matches) {
      actions.mark = 1;
      dirty = true;
      return;
    }
    if (stamp) {
      stamp.visible = true;
    }
    killOwnedAnimation(reviewTimeline);
    reviewTimeline = trackAnimation(
      gsap.timeline({
        onUpdate: () => {
          dirty = true;
        },
        onComplete: () => {
          if (stamp) stamp.visible = false;
          reviewTimeline = null;
          dirty = true;
        },
      }),
    );
    reviewTimeline.to(actions, { stamp: 0.92, duration: 0.65, ease: "power3.inOut" });
    reviewTimeline.to(actions, { stamp: 1, press: 1, duration: 0.15, ease: "power3.out" });
    reviewTimeline.to(actions, { mark: 1, duration: 0.15 }, "<");
    reviewTimeline.to(actions, { press: 0, duration: 0.15, ease: "power3.out" });
    reviewTimeline.to(actions, { stamp: 0, duration: 0.7, ease: "power3.inOut" });
  }

  function toggleFan(): void {
    if (!ready) return;
    fan = !fan;
    callbacks.onFanChange(fan);
    if (reduced.matches) {
      actions.fan = Number(fan);
      dirty = true;
      return;
    }
    killOwnedAnimation(fanTween);
    fanTween = trackAnimation(
      gsap.to(actions, {
        fan: Number(fan),
        duration: 0.7,
        ease: "power3.out",
        overwrite: true,
        onUpdate: () => {
          dirty = true;
        },
        onComplete: () => {
          fanTween = null;
        },
      }),
    );
  }

  function turnBy(deltaRadians: number): void {
    if (!ready) return;
    targetTurn = clampValue(targetTurn + deltaRadians, -0.65, 0.65);
    if (reduced.matches) {
      turn = targetTurn;
    }
    dirty = true;
  }

  function attachCanvasInteractions(canvas: HTMLCanvasElement): void {
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      drag = {
        x: event.clientX,
        y: event.clientY,
        turn: targetTurn,
        id: event.pointerId,
        lastX: event.clientX,
        lastAt: event.timeStamp,
        velocity: 0,
      };
      targetTilt = 0;
      targetParallax = 0;
      dragMoved = false;
    };

    const onPointerMove = (event: PointerEvent) => {
      if (drag) {
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        if (event.pointerType === "touch" && !dragMoved && Math.abs(dy) > Math.abs(dx)) {
          return;
        }
        if (Math.abs(dx) > 7) {
          dragMoved = true;
          if (!canvas.hasPointerCapture(event.pointerId)) {
            canvas.setPointerCapture(event.pointerId);
            activePointerId = event.pointerId;
          }
        }
        if (dragMoved) {
          const milliseconds = event.timeStamp - drag.lastAt;
          if (milliseconds > 0) {
            drag.velocity = clampValue((event.clientX - drag.lastX) / milliseconds, -1, 1);
          }
          drag.lastX = event.clientX;
          drag.lastAt = event.timeStamp;
          targetTurn = clampValue(drag.turn + dx * 0.0035, -0.65, 0.65);
          if (reduced.matches) {
            turn = targetTurn;
          }
          dirty = true;
        }
      } else if (finePointer.matches && !reduced.matches) {
        const bounds = world.getBoundingClientRect();
        if (bounds.width > 0 && bounds.height > 0) {
          targetTilt =
            clampValue((event.clientY - bounds.top) / bounds.height - 0.5, -0.5, 0.5) * 0.06;
          targetParallax =
            clampValue((event.clientX - bounds.left) / bounds.width - 0.5, -0.5, 0.5) * 0.06;
        }
      }
    };

    const onPointerUp = (event: PointerEvent) => {
      if (drag && dragMoved && !reduced.matches && event.timeStamp - drag.lastAt < 100) {
        targetTurn = clampValue(targetTurn + drag.velocity * 0.06, -0.65, 0.65);
      }
      if (drag && !dragMoved && active === 2 && camera) {
        const rect = canvas.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          pointer.set(
            ((event.clientX - rect.left) / rect.width) * 2 - 1,
            -((event.clientY - rect.top) / rect.height) * 2 + 1,
          );
          raycaster.setFromCamera(pointer, camera);
          const hits = raycaster.intersectObjects(bars.map((bar) => bar.mesh));
          const hitIndex = hits[0]?.object.userData.recordIndex;
          if (
            typeof hitIndex === "number" &&
            (hitIndex === 0 || hitIndex === 1 || hitIndex === 2)
          ) {
            selectRecord(hitIndex);
          }
        }
      }
      if (canvas.hasPointerCapture(event.pointerId)) {
        canvas.releasePointerCapture(event.pointerId);
      }
      if (activePointerId === event.pointerId) {
        activePointerId = null;
      }
      drag = null;
    };

    const onPointerCancel = (event: PointerEvent) => {
      if (canvas.hasPointerCapture(event.pointerId)) {
        canvas.releasePointerCapture(event.pointerId);
      }
      if (activePointerId === event.pointerId) {
        activePointerId = null;
      }
      drag = null;
      targetTilt = 0;
      targetParallax = 0;
      dirty = true;
    };

    const onPointerLeave = () => {
      if (!drag) {
        targetTilt = 0;
        targetParallax = 0;
        dirty = true;
      }
    };

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerCancel);
    canvas.addEventListener("pointerleave", onPointerLeave);

    cleanups.push(() => {
      if (activePointerId !== null && canvas.hasPointerCapture(activePointerId)) {
        canvas.releasePointerCapture(activePointerId);
      }
      activePointerId = null;
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerCancel);
      canvas.removeEventListener("pointerleave", onPointerLeave);
    });
  }

  function enterFallbackMode(): void {
    setRendererMode("unavailable");
    root.dataset.journeyReady = "fallback";
    callbacks.onReadyModeChange("fallback");
    for (const copy of copies) {
      copy.element.style.removeProperty("opacity");
      copy.element.style.removeProperty("visibility");
      copy.element.style.removeProperty("transform");
      copy.headingLines.forEach((line) => line.style.removeProperty("transform"));
      copy.element.inert = false;
    }
  }

  function getDebugState(): JourneyDebugState | null {
    if (!ready || !renderer || !camera || !frontHinge || !stamp || !stampMark) {
      return null;
    }
    return {
      scrollProgress,
      targetProgress,
      progress: story,
      target: mapJourneyScrollProgress(targetProgress).story,
      closing,
      stickyMode,
      chapter: active,
      totalMinor: JOURNEY_TOTAL_MINOR,
      reviewed,
      fan,
      selectedRecord,
      frames: renderCount,
      paperIds: papers.map((item) => item.group.uuid),
      coverAngle: frontHinge.rotation.y,
      stampVisible: stamp.visible,
      stampOpacity: stampMark.material.opacity,
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      renderer: rendererMode,
      reduced: reduced.matches,
      visible: inViewport,
      turn,
      turnVelocity,
      lenis: false,
      intro: actions.intro,
      paperBend: papers.map((item) => item.face.morphTargetInfluences?.[0] ?? 0),
      paperPositions: papers.map((item) => item.group.position.toArray()),
      camera: camera.position.toArray(),
      lastDelta,
      averageDelta: frameDelta,
      size: { width: world.clientWidth, height: world.clientHeight },
      dpr: renderer.getPixelRatio(),
      scrollRange: { start: scrollStart, end: scrollEnd },
    };
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    ready = false;

    for (const anim of Array.from(ownedAnimations)) {
      anim.kill();
    }
    ownedAnimations.clear();
    reviewTimeline = null;
    fanTween = null;
    introTween = null;

    for (let i = cleanups.length - 1; i >= 0; i -= 1) {
      cleanups[i]?.();
    }
    cleanups.length = 0;

    environmentTarget?.dispose();
    environmentTarget = null;

    if (scene) {
      disposeObjectTree(scene);
      scene.environment = null;
      scene = null;
    }

    textureFactory?.dispose();
    textureFactory = null;

    if (renderer) {
      const canvas = renderer.domElement;
      renderer.dispose();
      if (canvas.parentElement === world) {
        canvas.remove();
      }
      renderer = null;
    }

    delete root.dataset.journeyReady;
    delete root.dataset.chapter;
    delete root.dataset.stickyMode;
    delete world.dataset.renderer;
    root.style.removeProperty("--journey-header-height");
    if (progressLine) {
      progressLine.style.removeProperty("transform");
    }
    for (const copy of copies) {
      copy.element.style.removeProperty("opacity");
      copy.element.style.removeProperty("visibility");
      copy.element.style.removeProperty("transform");
      copy.headingLines.forEach((line) => line.style.removeProperty("transform"));
      copy.element.inert = false;
    }
  }

  async function init(): Promise<void> {
    if (typeof document !== "undefined" && document.fonts?.ready) {
      await document.fonts.ready;
    }
    if (disposed) return;

    let createdRenderer: THREE.WebGLRenderer;
    try {
      createdRenderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "default",
      });
    } catch {
      if (!disposed) {
        enterFallbackMode();
      }
      return;
    }

    if (disposed) {
      createdRenderer.dispose();
      return;
    }

    renderer = createdRenderer;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1;
    renderer.setClearColor(COLORS.forest, 0);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.VSMShadowMap;
    renderer.domElement.setAttribute("aria-hidden", "true");

    world.querySelectorAll("canvas").forEach((stale) => stale.remove());
    world.prepend(renderer.domElement);
    setRendererMode("webgl");

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(33, 1, 0.1, 100);
    refreshEnvironment();

    scene.add(new THREE.HemisphereLight(COLORS.ivory, COLORS.forest, 0.5));
    const key = new THREE.DirectionalLight(0xfff3dd, 1.8);
    key.position.set(-3, 7, 6);
    key.castShadow = true;
    key.shadow.mapSize.set(mobileQuery.matches ? 1024 : 2048, mobileQuery.matches ? 1024 : 2048);
    Object.assign(key.shadow.camera, {
      left: -8,
      right: 8,
      top: 8,
      bottom: -8,
      near: 0.1,
      far: 25,
    });
    key.shadow.normalBias = 0.025;
    key.shadow.bias = -0.0003;
    key.shadow.radius = 12;
    key.shadow.blurSamples = 8;
    scene.add(key);

    const fill = new THREE.DirectionalLight(COLORS.sage, 0.45);
    fill.position.set(5, 1, -2);
    scene.add(fill);

    const rim = new THREE.DirectionalLight(COLORS.ivory, 0.65);
    rim.position.set(-4, 2, -5);
    scene.add(rim);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(70, 70),
      new THREE.ShadowMaterial({ opacity: 0.12 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -2.3;
    ground.receiveShadow = true;
    scene.add(ground);

    assembly = new THREE.Group();
    scene.add(assembly);

    const fonts = resolveJourneyFonts(root);
    textureFactory = new JourneyTextureFactory(renderer.capabilities.getMaxAnisotropy(), fonts);
    buildObjects(renderer, textureFactory);

    ready = true;
    resize();
    readScroll();
    updateScene(0.016);

    await renderer.compileAsync(scene, camera);
    if (disposed || !renderer || !scene || !camera) return;

    renderer.render(scene, camera);
    renderCount += 1;

    attachCanvasInteractions(renderer.domElement);

    if (!reduced.matches) {
      introTween = trackAnimation(
        gsap.to(actions, {
          intro: 1,
          duration: JOURNEY_MOTION.navigation,
          ease: "power3.out",
          onUpdate: () => {
            dirty = true;
          },
          onComplete: () => {
            introTween = null;
          },
        }),
      );
    }

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(world);
    cleanups.push(() => resizeObserver.disconnect());

    const visibilityObserver = new IntersectionObserver(
      (entries) => {
        inViewport = entries[0]?.isIntersecting ?? true;
        if (!inViewport) {
          drag = null;
          targetTilt = 0;
          targetParallax = 0;
        } else {
          lastTime = 0;
          dirty = true;
        }
      },
      { threshold: 0 },
    );
    visibilityObserver.observe(root);
    cleanups.push(() => visibilityObserver.disconnect());

    const onWindowResize = () => {
      resize();
      readScroll();
    };
    window.addEventListener("resize", onWindowResize, { passive: true });
    window.addEventListener("scroll", readScroll, { passive: true });
    reduced.addEventListener("change", syncMotionPreference);
    mobileQuery.addEventListener("change", onWindowResize);
    cleanups.push(() => {
      window.removeEventListener("resize", onWindowResize);
      window.removeEventListener("scroll", readScroll);
      reduced.removeEventListener("change", syncMotionPreference);
      mobileQuery.removeEventListener("change", onWindowResize);
    });

    const onVisibilityChange = () => {
      lastTime = 0;
      dirty = true;
      if (document.hidden) {
        drag = null;
        for (const anim of ownedAnimations) {
          anim.pause();
        }
      } else {
        for (const anim of ownedAnimations) {
          anim.resume();
        }
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    cleanups.push(() => document.removeEventListener("visibilitychange", onVisibilityChange));

    const canvas = renderer.domElement;
    const onContextLost = (event: Event) => {
      event.preventDefault();
      contextLost = true;
      setRendererMode("unavailable");
    };
    const onContextRestored = () => {
      refreshEnvironment();
      contextLost = false;
      lastTime = 0;
      setRendererMode("webgl");
      dirty = true;
    };
    canvas.addEventListener("webglcontextlost", onContextLost);
    canvas.addEventListener("webglcontextrestored", onContextRestored);
    cleanups.push(() => {
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
    });

    const tick = (time: number) => {
      if (disposed || document.hidden) return;
      syncMotionPreference();
      const delta = lastTime ? Math.min(0.05, time - lastTime) : 0.016;
      lastTime = time;

      if (!inViewport) return;

      const settling =
        Math.abs(scrollProgress - targetProgress) > 0.0001 ||
        Math.abs(turn - targetTurn) > 0.0001 ||
        Math.abs(tilt - targetTilt) > 0.0001 ||
        Math.abs(parallax - targetParallax) > 0.0001 ||
        Math.abs(turnVelocity) > 0.001 ||
        Math.abs(tiltVelocity) > 0.001 ||
        Math.abs(parallaxVelocity) > 0.001 ||
        bars.some(
          (bar, index) => Math.abs(bar.selection - Number(index === selectedRecord)) > 0.001,
        );

      const ambient = !reduced.matches && story < 1;
      if (!dirty && !settling && !ambient) return;

      if (contextLost || rendererMode !== "webgl") {
        if (dirty || settling) {
          updateScene(delta);
          dirty = false;
        }
        return;
      }

      if (!reduced.matches) {
        elapsed += delta;
      }
      lastDelta = delta * 1000;
      frameDelta = dampValue(frameDelta || lastDelta, lastDelta, 3, delta);
      updateScene(delta);
      if (renderer && scene && camera) {
        renderer.render(scene, camera);
        renderCount += 1;
      }
      dirty = false;
    };

    gsap.ticker.add(tick);
    cleanups.push(() => gsap.ticker.remove(tick));

    root.dataset.journeyReady = "true";
    callbacks.onReadyModeChange("ready");
    resize();
    updateScene(0.016);
    dirty = true;
  }

  void init().catch(() => {
    if (!disposed) {
      enterFallbackMode();
    }
  });

  return {
    goToChapter,
    triggerReview,
    toggleFan,
    selectRecord,
    turnBy,
    getDebugState,
    dispose,
  };
}
