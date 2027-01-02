import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import {
  Mesh,
  Plane,
  Program,
  Renderer,
  RenderTarget,
  Texture,
  Transform,
  Triangle,
  type OGLRenderingContext,
} from 'ogl';
import {
  ATMOSPHERE_FRAGMENT,
  FLOW_FRAGMENT,
  FULLSCREEN_VERTEX,
  GALLERY_PLANE_FRAGMENT,
  GALLERY_PLANE_VERTEX,
  resolveActTone,
} from './cinemaShaders';

export interface CinemaStageProps {
  ccdMode: boolean;
  flashlightOn?: boolean;
  activeAct: string;
  glitchPulse: number;
  scrollVelocityRef: React.MutableRefObject<number>;
  reducedMotion: boolean;
}

type Uniform<T> = { value: T };

interface GalleryPlaneRecord {
  readonly image: HTMLImageElement;
  readonly container: HTMLElement;
  readonly originalOpacityValue: string;
  readonly originalOpacityPriority: string;
  readonly aborter: AbortController;
  readonly pointerAborter: AbortController;
  readonly uniforms: {
    uTexture: Uniform<Texture | null>;
    uFlow: Uniform<Texture | null>;
    uRect: Uniform<number[]>;
    uClip: Uniform<number[]>;
    uViewport: Uniform<number[]>;
    uUvScale: Uniform<number[]>;
    uContain: Uniform<number>;
    uMouse: Uniform<number[]>;
    uHover: Uniform<number>;
    uVelocity: Uniform<number>;
    uDissolve: Uniform<number>;
    uCcd: Uniform<number>;
    uGlitch: Uniform<number>;
    uTime: Uniform<number>;
  };
  readonly mouseProxy: { x: number; y: number };
  readonly setMouseX: gsap.QuickToFunc;
  readonly setMouseY: gsap.QuickToFunc;
  source?: HTMLImageElement;
  fit: string;
  clipHost: HTMLElement | null;
  active: boolean;
  prepared: boolean;
  fullyInViewport: boolean;
  synced: boolean;
  revealed: boolean;
  disposed: boolean;
  mesh?: Mesh;
  program?: Program;
  geometry?: Plane;
  texture?: Texture;
  observer?: IntersectionObserver;
}

interface StageControlHandle {
  setCcdMode: (enabled: boolean) => void;
  setFlashlightOn: (enabled: boolean) => void;
  setActiveAct: (act: string) => void;
  triggerGlitch: () => void;
}

const MAX_PIXELS = 4_000_000;
const FLOW_SIZE = 128;
/** 经过 1 秒后剩余的流场比例：0.055^0.8 ≈ 0.098，配合 8-bit 半字节扣减约 0.8s 柔和回稳 */
const FLOW_LINGER = 0.055;
const FLOW_WARM_LINGER = 0.075;

function prefersSystemReducedMotion(): boolean {
  if (typeof window === 'undefined') return true;
  const choice = document.documentElement.dataset.motion;
  if (choice === 'reduced') return true;
  if (choice === 'full') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function isCoarsePointer(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(pointer: coarse)').matches;
}

function freeProgram(gl: OGLRenderingContext, program: Program): void {
  const cache = gl.renderer.state.uniformLocations;
  program.uniformLocations?.forEach((location) => cache.delete(location));
  if (program.vertexShader) gl.deleteShader(program.vertexShader);
  if (program.fragmentShader) gl.deleteShader(program.fragmentShader);
  program.remove();
}

function freeTarget(gl: OGLRenderingContext, target: RenderTarget): void {
  gl.deleteFramebuffer(target.buffer);
  target.textures.forEach((tex) => gl.deleteTexture(tex.texture));
  if (target.depthBuffer) gl.deleteRenderbuffer(target.depthBuffer);
}

function waitForImageLoaded(image: HTMLImageElement, signal: AbortSignal): Promise<boolean> {
  if (image.complete) return Promise.resolve(image.naturalWidth > 0);
  return new Promise((resolve) => {
    image.addEventListener('load', () => resolve(image.naturalWidth > 0), { once: true, signal });
    image.addEventListener('error', () => resolve(false), { once: true, signal });
    signal.addEventListener('abort', () => resolve(false), { once: true });
  });
}

function isImageReadable(image: HTMLImageElement): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    probeCanvas.width = 1;
    probeCanvas.height = 1;
    const ctx = probeCanvas.getContext('2d');
    if (!ctx) return false;
    ctx.drawImage(image, 0, 0, 1, 1);
    ctx.getImageData(0, 0, 1, 1);
    return true;
  } catch {
    return false;
  }
}

async function resolveTextureSource(
  image: HTMLImageElement,
  signal: AbortSignal,
): Promise<HTMLImageElement | null> {
  if (!(await waitForImageLoaded(image, signal))) return null;
  await image.decode().catch(() => {});
  if (signal.aborted) return null;
  if (isImageReadable(image)) return image;
  if (image.crossOrigin !== null || signal.aborted) return null;

  const copy = new Image();
  copy.crossOrigin = 'anonymous';
  copy.src = image.currentSrc || image.src;
  signal.addEventListener('abort', () => copy.removeAttribute('src'), { once: true });
  if (!(await waitForImageLoaded(copy, signal))) return null;
  await copy.decode().catch(() => {});
  if (signal.aborted) return null;
  return isImageReadable(copy) ? copy : null;
}

function findOverflowClipAncestor(element: HTMLElement): HTMLElement | null {
  let current: HTMLElement | null = element.parentElement;
  while (current && current !== document.body && current !== document.documentElement) {
    const style = getComputedStyle(current);
    const ox = style.overflowX;
    const oy = style.overflowY;
    if (
      ox === 'hidden' ||
      ox === 'clip' ||
      ox === 'scroll' ||
      ox === 'auto' ||
      oy === 'hidden' ||
      oy === 'clip' ||
      oy === 'scroll' ||
      oy === 'auto'
    ) {
      return current;
    }
    current = current.parentElement;
  }
  return null;
}

function restoreImageDom(record: GalleryPlaneRecord): void {
  record.image.removeAttribute('data-gl-synced');
  if (record.originalOpacityValue) {
    record.image.style.setProperty(
      'opacity',
      record.originalOpacityValue,
      record.originalOpacityPriority,
    );
  } else {
    record.image.style.removeProperty('opacity');
  }
  record.synced = false;
}

function clearAllSyncedMarkers(): void {
  if (typeof document === 'undefined') return;
  const nodes = document.querySelectorAll<HTMLImageElement>('img[data-gl-synced="true"]');
  nodes.forEach((img) => {
    img.removeAttribute('data-gl-synced');
    if (img.style.opacity === '0') {
      img.style.removeProperty('opacity');
    }
  });
}

export function CinemaStageCanvas({
  ccdMode,
  flashlightOn = true,
  activeAct,
  glitchPulse,
  scrollVelocityRef,
  reducedMotion,
}: CinemaStageProps): React.ReactElement | null {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageControlRef = useRef<StageControlHandle | null>(null);
  const scrollVelocityRefLatest = useRef(scrollVelocityRef);
  scrollVelocityRefLatest.current = scrollVelocityRef;

  const initialCcdRef = useRef(ccdMode);
  const initialFlashlightRef = useRef(flashlightOn);
  const initialActRef = useRef(activeAct);
  const lastGlitchPulseRef = useRef(glitchPulse);

  const [systemReduced, setSystemReduced] = useState<boolean>(() => prefersSystemReducedMotion());
  const [webglUnavailable, setWebglUnavailable] = useState<boolean>(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setSystemReduced(prefersSystemReducedMotion());
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const effectiveReduced = reducedMotion || systemReduced;

  // 若进入降级态，确保任何 DOM 图片均立即恢复可见
  useEffect(() => {
    if (effectiveReduced || webglUnavailable) {
      clearAllSyncedMarkers();
    }
  }, [effectiveReduced, webglUnavailable]);

  // 同步外部状态到正在运行的 GL Uniform（绝不重建上下文）
  useEffect(() => {
    initialCcdRef.current = ccdMode;
    stageControlRef.current?.setCcdMode(ccdMode);
  }, [ccdMode]);

  useEffect(() => {
    initialFlashlightRef.current = flashlightOn;
    stageControlRef.current?.setFlashlightOn(flashlightOn);
  }, [flashlightOn]);

  useEffect(() => {
    initialActRef.current = activeAct;
    stageControlRef.current?.setActiveAct(activeAct);
  }, [activeAct]);

  useEffect(() => {
    if (glitchPulse > lastGlitchPulseRef.current) {
      stageControlRef.current?.triggerGlitch();
    }
    lastGlitchPulseRef.current = glitchPulse;
  }, [glitchPulse]);

  useEffect(() => {
    if (effectiveReduced || webglUnavailable) {
      stageControlRef.current = null;
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;

    const contextAttributes = {
      alpha: true,
      premultipliedAlpha: false,
      antialias: false,
      depth: false,
    };

    const probe =
      canvas.getContext('webgl2', contextAttributes) ??
      canvas.getContext('webgl', contextAttributes);
    if (!probe) {
      clearAllSyncedMarkers();
      setWebglUnavailable(true);
      return;
    }

    const webglVersion =
      typeof WebGL2RenderingContext !== 'undefined' && probe instanceof WebGL2RenderingContext
        ? 2
        : 1;

    const createRenderer = () =>
      new Renderer({
        canvas,
        webgl: webglVersion,
        ...contextAttributes,
        autoClear: true,
      });

    let renderer: Renderer | null = null;
    try {
      renderer = createRenderer();
    } catch {
      clearAllSyncedMarkers();
      setWebglUnavailable(true);
      return;
    }

    let width = 1;
    let height = 1;
    let dpr = 1;
    let lost = false;
    let broken = false;
    let ticking = false;
    let unmounted = false;
    let lastTime = 0;

    // 跨上下文丢失保持的全局电影 Uniform 对象
    const initTone = resolveActTone(initialActRef.current);
    const sharedCcd: Uniform<number> = { value: initialCcdRef.current ? 1 : 0 };
    const sharedFlashlight: Uniform<number> = { value: initialFlashlightRef.current ? 1 : 0 };
    const sharedGlitch: Uniform<number> = { value: 0 };
    const sharedActTone = {
      rain: initTone.rain,
      redGlow: initTone.redGlow,
      vignette: initTone.vignette,
    };
    const pointerProxy = { x: 0.44, y: 0.54, active: 0 };
    const pointerXTo = gsap.quickTo(pointerProxy, 'x', { duration: 0.28, ease: 'power3.out' });
    const pointerYTo = gsap.quickTo(pointerProxy, 'y', { duration: 0.28, ease: 'power3.out' });

    const pen = {
      x: 0.44,
      y: 0.54,
      lastX: 0.44,
      lastY: 0.54,
      active: false,
      vx: 0,
      vy: 0,
    };
    let smoothedScrollVelocity = 0;
    let glitchTimeline: gsap.core.Timeline | null = null;

    // GL 对象句柄（上下文丢失重建时重分配）
    let scene = new Transform();
    let flowRead: RenderTarget | null = null;
    let flowWrite: RenderTarget | null = null;
    let flowGeometry: Triangle | null = null;
    let flowProgram: Program | null = null;
    let flowMesh: Mesh | null = null;
    let atmosphereGeometry: Triangle | null = null;
    let atmosphereProgram: Program | null = null;
    let atmosphereMesh: Mesh | null = null;

    const flowUniforms = {
      uFlow: { value: null as Texture | null },
      uKeep: { value: 1 },
      uWarmKeep: { value: 1 },
      uDrain: { value: [1 / 255, 1 / 255, 0.5 / 255] },
      uFalloff: { value: 0.145 },
      uAspect: { value: 1 },
      uPointer: { value: [0.44, 0.54] },
      uVelocity: { value: [0, 0] },
      uStamp: { value: 0 },
    };

    const atmosphereUniforms = {
      uFlow: { value: null as Texture | null },
      uTime: { value: 0 },
      uResolution: { value: [1, 1] },
      uPointer: { value: [0.44, 0.54] },
      uPointerActive: { value: 0 },
      uFlashlight: sharedFlashlight,
      uCcd: sharedCcd,
      uGlitch: sharedGlitch,
      uActTone: { value: [initTone.rain, initTone.redGlow, initTone.vignette] },
      uScrollVel: { value: 0 },
    };

    const planes = new Map<HTMLImageElement, GalleryPlaneRecord>();

    const resize = (force = false) => {
      if (!renderer || lost || broken) return;
      const nextWidth = Math.max(1, canvas.clientWidth || window.innerWidth);
      const nextHeight = Math.max(1, canvas.clientHeight || window.innerHeight);
      const maxDpr = isCoarsePointer() ? 1.5 : 2;
      const nextDpr = Math.min(
        window.devicePixelRatio || 1,
        maxDpr,
        Math.sqrt(MAX_PIXELS / Math.max(1, nextWidth * nextHeight)),
      );
      if (!force && nextWidth === width && nextHeight === height && nextDpr === dpr) return;

      width = nextWidth;
      height = nextHeight;
      dpr = nextDpr;
      renderer.dpr = dpr;
      renderer.setSize(width, height);
      // 保持样式跟随视口，避免 setSize 写入固定像素阻断自适应
      canvas.style.width = '100%';
      canvas.style.height = '100%';

      atmosphereUniforms.uResolution.value[0] = width;
      atmosphereUniforms.uResolution.value[1] = height;
      flowUniforms.uAspect.value = width / Math.max(1, height);
    };

    const buildCorePasses = (gl: OGLRenderingContext) => {
      scene = new Transform();

      const targetOptions = {
        width: FLOW_SIZE,
        height: FLOW_SIZE,
        depth: false,
        minFilter: gl.LINEAR,
        magFilter: gl.LINEAR,
        wrapS: gl.CLAMP_TO_EDGE,
        wrapT: gl.CLAMP_TO_EDGE,
      };
      flowRead = new RenderTarget(gl, targetOptions);
      flowWrite = new RenderTarget(gl, targetOptions);

      // 流场初始化为静止态：速度零点存为 0.5，湿度与余晖为 0
      for (const target of [flowRead, flowWrite]) {
        gl.renderer.bindFramebuffer(target);
        gl.clearColor(0.5, 0.5, 0.0, 0.0);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      gl.renderer.bindFramebuffer();
      gl.clearColor(0, 0, 0, 0);

      flowUniforms.uFlow.value = flowRead.texture;
      flowGeometry = new Triangle(gl);
      flowProgram = new Program(gl, {
        vertex: FULLSCREEN_VERTEX,
        fragment: FLOW_FRAGMENT,
        uniforms: flowUniforms,
        transparent: false,
        cullFace: false,
        depthTest: false,
        depthWrite: false,
      });
      if (!gl.getProgramParameter(flowProgram.program, gl.LINK_STATUS) && !gl.isContextLost()) {
        throw new Error('CinemaStage flow shader link failed');
      }
      flowMesh = new Mesh(gl, { geometry: flowGeometry, program: flowProgram });

      atmosphereUniforms.uFlow.value = flowRead.texture;
      atmosphereGeometry = new Triangle(gl);
      atmosphereProgram = new Program(gl, {
        vertex: FULLSCREEN_VERTEX,
        fragment: ATMOSPHERE_FRAGMENT,
        uniforms: atmosphereUniforms,
        // 禁混合直接写直通道 RGBA，避免非预乘画布二次预乘导致手电光晕变暗
        transparent: false,
        cullFace: false,
        depthTest: false,
        depthWrite: false,
      });
      if (
        !gl.getProgramParameter(atmosphereProgram.program, gl.LINK_STATUS) &&
        !gl.isContextLost()
      ) {
        throw new Error('CinemaStage atmosphere shader link failed');
      }
      atmosphereMesh = new Mesh(gl, { geometry: atmosphereGeometry, program: atmosphereProgram });
      atmosphereMesh.renderOrder = 0;
      atmosphereMesh.setParent(scene);
    };

    const disposeCorePasses = (gl: OGLRenderingContext | null, contextLost: boolean) => {
      atmosphereMesh?.setParent(null);
      if (!contextLost && gl && !gl.isContextLost()) {
        if (flowProgram) freeProgram(gl, flowProgram);
        flowGeometry?.remove();
        if (atmosphereProgram) freeProgram(gl, atmosphereProgram);
        atmosphereGeometry?.remove();
        if (flowRead) freeTarget(gl, flowRead);
        if (flowWrite) freeTarget(gl, flowWrite);
      }
      flowMesh = null;
      flowProgram = null;
      flowGeometry = null;
      flowRead = null;
      flowWrite = null;
      atmosphereMesh = null;
      atmosphereProgram = null;
      atmosphereGeometry = null;
      flowUniforms.uFlow.value = null;
      atmosphereUniforms.uFlow.value = null;
    };

    const disposePlaneGl = (
      record: GalleryPlaneRecord,
      gl: OGLRenderingContext | null,
      contextLost: boolean,
    ) => {
      record.mesh?.setParent(null);
      if (!contextLost && gl && !gl.isContextLost()) {
        if (record.program) freeProgram(gl, record.program);
        record.geometry?.remove();
        if (record.texture) gl.deleteTexture(record.texture.texture);
      }
      record.mesh = undefined;
      record.program = undefined;
      record.geometry = undefined;
      record.texture = undefined;
      record.uniforms.uTexture.value = null;
      record.uniforms.uFlow.value = null;
      record.prepared = false;
      restoreImageDom(record);
    };

    const buildPlaneGl = (record: GalleryPlaneRecord, gl: OGLRenderingContext) => {
      if (!record.source || record.disposed || lost || broken) return;
      try {
        // 四角严格贴合矩形相框（滚动效果转由片元 UV 视差承担），1x1 双三角即达像素级精度
        const geometry = new Plane(gl, { widthSegments: 1, heightSegments: 1 });
        const texture = new Texture(gl, {
          image: record.source,
          generateMipmaps: false,
          minFilter: gl.LINEAR,
          magFilter: gl.LINEAR,
        });
        record.uniforms.uTexture.value = texture;
        record.uniforms.uFlow.value = flowRead?.texture ?? null;

        const program = new Program(gl, {
          vertex: GALLERY_PLANE_VERTEX,
          fragment: GALLERY_PLANE_FRAGMENT,
          uniforms: record.uniforms,
          transparent: true,
          cullFace: false,
          depthTest: false,
          depthWrite: false,
        });
        program.setBlendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        if (!gl.getProgramParameter(program.program, gl.LINK_STATUS) && !gl.isContextLost()) {
          throw new Error('Gallery plane shader link failed');
        }

        const mesh = new Mesh(gl, { geometry, program });
        mesh.visible = false;
        mesh.renderOrder = 10;
        mesh.setParent(scene);

        record.geometry = geometry;
        record.texture = texture;
        record.program = program;
        record.mesh = mesh;
      } catch {
        disposePlaneGl(record, gl, false);
      }
    };

    const triggerReveal = (record: GalleryPlaneRecord) => {
      if (record.revealed || record.disposed) return;
      record.revealed = true;
      if (record.uniforms.uDissolve.value < 0.28) {
        record.uniforms.uDissolve.value = 0.28;
      }
      gsap.to(record.uniforms.uDissolve, {
        value: 1,
        duration: 0.65,
        ease: 'power3.out',
        overwrite: 'auto',
      });
    };

    const attachGalleryPlane = (container: HTMLElement, image: HTMLImageElement) => {
      if (planes.has(image) || unmounted || broken) return;

      const mouseProxy = { x: 0.5, y: 0.5 };
      const setMouseX = gsap.quickTo(mouseProxy, 'x', { duration: 0.28, ease: 'power3.out' });
      const setMouseY = gsap.quickTo(mouseProxy, 'y', { duration: 0.28, ease: 'power3.out' });

      const record: GalleryPlaneRecord = {
        image,
        container,
        originalOpacityValue: image.style.getPropertyValue('opacity'),
        originalOpacityPriority: image.style.getPropertyPriority('opacity'),
        aborter: new AbortController(),
        pointerAborter: new AbortController(),
        uniforms: {
          uTexture: { value: null },
          uFlow: { value: null },
          uRect: { value: [0, 0, 1, 1] },
          uClip: { value: [0, 0, 99999, 99999] },
          uViewport: { value: [width, height] },
          uUvScale: { value: [1, 1] },
          uContain: { value: 0 },
          uMouse: { value: [0.5, 0.5] },
          uHover: { value: 0 },
          uVelocity: { value: 0 },
          uDissolve: { value: 0.28 },
          uCcd: sharedCcd,
          uGlitch: sharedGlitch,
          uTime: { value: 0 },
        },
        mouseProxy,
        setMouseX,
        setMouseY,
        fit: getComputedStyle(image).objectFit || 'cover',
        clipHost: findOverflowClipAncestor(image),
        active: false,
        prepared: false,
        fullyInViewport: false,
        synced: false,
        revealed: false,
        disposed: false,
      };

      planes.set(image, record);

      // 悬停（仅鼠标）与键盘聚焦交互绑定
      const interactionHost = container.closest<HTMLElement>('button, a[href]') ?? container;
      const pOpts = { signal: record.pointerAborter.signal };

      const updateLocalMouse = (event: PointerEvent) => {
        const box = image.getBoundingClientRect();
        if (box.width <= 0 || box.height <= 0) return;
        const nx = gsap.utils.clamp(0, 1, (event.clientX - box.left) / box.width);
        const ny = gsap.utils.clamp(0, 1, 1 - (event.clientY - box.top) / box.height);
        setMouseX(nx);
        setMouseY(ny);
      };

      interactionHost.addEventListener(
        'pointerenter',
        (event) => {
          if (event.pointerType !== 'mouse') return;
          updateLocalMouse(event);
          gsap.to(record.uniforms.uHover, {
            value: 1,
            duration: 0.42,
            ease: 'power3.out',
            overwrite: 'auto',
          });
        },
        pOpts,
      );

      interactionHost.addEventListener(
        'pointermove',
        (event) => {
          if (event.pointerType !== 'mouse') return;
          updateLocalMouse(event);
        },
        pOpts,
      );

      interactionHost.addEventListener(
        'pointerleave',
        (event) => {
          if (event.pointerType !== 'mouse') return;
          gsap.to(record.uniforms.uHover, {
            value: 0,
            duration: 0.55,
            ease: 'power3.out',
            overwrite: 'auto',
          });
        },
        pOpts,
      );

      interactionHost.addEventListener(
        'focus',
        () => {
          setMouseX(0.5);
          setMouseY(0.5);
          gsap.to(record.uniforms.uHover, {
            value: 0.72,
            duration: 0.35,
            ease: 'power3.out',
            overwrite: 'auto',
          });
        },
        pOpts,
      );

      interactionHost.addEventListener(
        'blur',
        () => {
          gsap.to(record.uniforms.uHover, {
            value: 0,
            duration: 0.4,
            ease: 'power3.out',
            overwrite: 'auto',
          });
        },
        pOpts,
      );

      // 异步校验纹理可读性，安全通过后再挂载 WebGL 图面
      resolveTextureSource(image, record.aborter.signal)
        .then((readableSource) => {
          if (record.disposed || unmounted || broken) return;
          if (!readableSource) {
            removeGalleryPlane(image);
            return;
          }
          record.source = readableSource;
          record.fit = getComputedStyle(image).objectFit || 'cover';
          record.clipHost = findOverflowClipAncestor(image);

          if (!lost && renderer) {
            buildPlaneGl(record, renderer.gl);
          }

          record.observer = new IntersectionObserver(
            (entries) => {
              const entry = entries[entries.length - 1];
              record.active = entry?.isIntersecting ?? false;
            },
            { rootMargin: '25% 0px 25% 0px' },
          );
          record.observer.observe(image);
        })
        .catch(() => {
          removeGalleryPlane(image);
        });
    };

    const removeGalleryPlane = (image: HTMLImageElement) => {
      const record = planes.get(image);
      if (!record) return;
      planes.delete(image);
      record.disposed = true;
      record.aborter.abort();
      record.pointerAborter.abort();
      record.observer?.disconnect();
      gsap.killTweensOf([record.uniforms.uHover, record.uniforms.uDissolve, record.mouseProxy]);
      disposePlaneGl(record, renderer?.gl ?? null, lost);
    };

    const scanGalleryPlanes = () => {
      if (unmounted || broken) return;
      const found = new Set<HTMLImageElement>();
      const containers = document.querySelectorAll<HTMLElement>('[data-gl-plane="gallery"]');
      containers.forEach((container) => {
        const img =
          container instanceof HTMLImageElement
            ? container
            : container.querySelector<HTMLImageElement>('img');
        if (!img) return;
        found.add(img);
        if (!planes.has(img)) {
          attachGalleryPlane(container, img);
        }
      });

      planes.forEach((_, image) => {
        if (!found.has(image) || !image.isConnected) {
          removeGalleryPlane(image);
        }
      });
    };

    // 防抖扫描 DOM 动态挂载的画廊节点
    let scanTimer: number | null = null;
    const scheduleScan = () => {
      if (scanTimer !== null || unmounted || broken) return;
      scanTimer = window.setTimeout(() => {
        scanTimer = null;
        scanGalleryPlanes();
      }, 80);
    };

    const mutationObserver = new MutationObserver(scheduleScan);

    const updateGalleryPlanes = (time: number, normalizedScrollVel: number) => {
      planes.forEach((record) => {
        if (!record.mesh || !record.source) {
          if (record.synced) restoreImageDom(record);
          return;
        }
        if (!record.image.isConnected) {
          record.mesh.visible = false;
          record.prepared = false;
          record.fullyInViewport = false;
          if (record.synced) restoreImageDom(record);
          return;
        }

        const box = record.image.getBoundingClientRect();
        const inRange =
          record.active || (box.bottom > -height * 0.25 && box.top < height * 1.25);
        record.prepared = inRange && box.width > 1 && box.height > 1;

        const visible = record.prepared && getComputedStyle(record.image).visibility === 'visible';
        if (!visible) {
          record.mesh.visible = false;
          record.fullyInViewport = false;
          if (record.synced) restoreImageDom(record);
          return;
        }

        // 与自身矩形、容器矩形、overflow 裁剪祖先及视口取严格交集，绝不越界或盖住上方标题
        let clipLeft = Math.max(0, box.left);
        let clipTop = Math.max(0, box.top);
        let clipRight = Math.min(width, box.right);
        let clipBottom = Math.min(height, box.bottom);

        if (record.container !== record.image && record.container.isConnected) {
          const containerBox = record.container.getBoundingClientRect();
          clipLeft = Math.max(clipLeft, containerBox.left);
          clipTop = Math.max(clipTop, containerBox.top);
          clipRight = Math.min(clipRight, containerBox.right);
          clipBottom = Math.min(clipBottom, containerBox.bottom);
        }

        if (record.clipHost && record.clipHost.isConnected) {
          const clipBox = record.clipHost.getBoundingClientRect();
          clipLeft = Math.max(clipLeft, clipBox.left);
          clipTop = Math.max(clipTop, clipBox.top);
          clipRight = Math.min(clipRight, clipBox.right);
          clipBottom = Math.min(clipBottom, clipBox.bottom);
        }

        if (clipRight <= clipLeft || clipBottom <= clipTop) {
          record.mesh.visible = false;
          record.fullyInViewport = false;
          if (record.synced) restoreImageDom(record);
          return;
        }

        record.mesh.visible = true;
        record.fullyInViewport =
          box.left >= -2 &&
          box.top >= -2 &&
          box.right <= width + 2 &&
          box.bottom <= height + 2;

        // 任何边缘未完整落入视口（如整页/长元素截图或半出屏）时，保留原生 <img> 兜底可见，避免视口外截断发黑
        if (!record.fullyInViewport && record.synced) {
          restoreImageDom(record);
        }

        // 只要进入视口即启动暗房显影（避免刚露边时停留未显影态）
        if (!record.revealed && box.top < height && box.bottom > 0) {
          triggerReveal(record);
        }

        const rect = record.uniforms.uRect.value;
        rect[0] = box.left;
        rect[1] = box.top;
        rect[2] = box.width;
        rect[3] = box.height;

        const clip = record.uniforms.uClip.value;
        clip[0] = clipLeft;
        clip[1] = clipTop;
        clip[2] = clipRight;
        clip[3] = clipBottom;

        record.uniforms.uViewport.value[0] = width;
        record.uniforms.uViewport.value[1] = height;
        record.uniforms.uVelocity.value = normalizedScrollVel;
        record.uniforms.uTime.value = time;
        record.uniforms.uFlow.value = flowRead?.texture ?? null;
        record.uniforms.uMouse.value[0] = record.mouseProxy.x;
        record.uniforms.uMouse.value[1] = record.mouseProxy.y;

        const naturalAspect =
          record.source.naturalWidth / Math.max(1, record.source.naturalHeight);
        const ratio = box.width / Math.max(1, box.height) / Math.max(0.001, naturalAspect);
        const uvScale = record.uniforms.uUvScale.value;
        if (record.fit === 'cover') {
          uvScale[0] = ratio > 1 ? 1 : ratio;
          uvScale[1] = ratio > 1 ? 1 / ratio : 1;
        } else if (record.fit === 'contain') {
          uvScale[0] = ratio > 1 ? ratio : 1;
          uvScale[1] = ratio > 1 ? 1 : 1 / ratio;
        } else {
          uvScale[0] = 1;
          uvScale[1] = 1;
        }
        record.uniforms.uContain.value = record.fit === 'contain' ? 1 : 0;
      });
    };

    const markSyncedAfterRender = () => {
      planes.forEach((record) => {
        if (
          !record.synced &&
          record.mesh &&
          record.prepared &&
          record.mesh.visible &&
          record.fullyInViewport
        ) {
          record.synced = true;
          record.image.setAttribute('data-gl-synced', 'true');
          record.image.style.setProperty('opacity', '0');
        }
      });
    };

    const tick = (time: number) => {
      if (!renderer || lost || broken || document.hidden || !flowRead || !flowWrite || !flowMesh) {
        return;
      }

      try {
        // 防视口/滚动条静默变化导致 uViewport / uClip 过期
        const liveW = Math.max(1, canvas.clientWidth || window.innerWidth);
        const liveH = Math.max(1, canvas.clientHeight || window.innerHeight);
        if (liveW !== width || liveH !== height) {
          resize();
        }
        const dt = Math.min(0.1, lastTime > 0 ? Math.max(0.001, time - lastTime) : 1 / 60);
        lastTime = time;

        // 1. 驱动 8-bit Ping-Pong 液态雨窗流场
        const vx = (pen.x - pen.lastX) / Math.max(dt, 1 / 240) / 5.5;
        const vy = (pen.y - pen.lastY) / Math.max(dt, 1 / 240) / 5.5;
        pen.vx += (vx - pen.vx) * 0.48;
        pen.vy += (vy - pen.vy) * 0.48;
        pen.lastX = pen.x;
        pen.lastY = pen.y;

        const moving = pen.active && Math.hypot(vx, vy) > 0.0018;
        flowUniforms.uKeep.value = Math.pow(FLOW_LINGER, dt);
        flowUniforms.uWarmKeep.value = Math.pow(FLOW_WARM_LINGER, dt);
        flowUniforms.uAspect.value = width / Math.max(1, height);
        flowUniforms.uPointer.value[0] = pen.x;
        flowUniforms.uPointer.value[1] = pen.y;
        flowUniforms.uVelocity.value[0] = pen.vx;
        flowUniforms.uVelocity.value[1] = pen.vy;
        flowUniforms.uStamp.value = moving ? 1 : 0;
        flowUniforms.uFlow.value = flowRead.texture;

        renderer.render({ scene: flowMesh, target: flowWrite, clear: false, sort: false });
        const swap = flowRead;
        flowRead = flowWrite;
        flowWrite = swap;

        // 2. 平滑滚动速度并归一化至 [-1, 1]（停滚时快速归零，杜绝残留视差）
        const rawVelocity = scrollVelocityRefLatest.current.current;
        smoothedScrollVelocity +=
          (rawVelocity - smoothedScrollVelocity) * Math.min(1, dt * 14);
        if (Math.abs(rawVelocity) < 0.02 && Math.abs(smoothedScrollVelocity) < 0.06) {
          smoothedScrollVelocity = 0;
        }
        const normalizedScrollVel = gsap.utils.clamp(-1, 1, smoothedScrollVelocity / 32);

        // 3. 更新层 A 电影光学舞台 Uniform
        atmosphereUniforms.uFlow.value = flowRead.texture;
        atmosphereUniforms.uTime.value = time;
        atmosphereUniforms.uPointer.value[0] = pointerProxy.x;
        atmosphereUniforms.uPointer.value[1] = pointerProxy.y;
        atmosphereUniforms.uPointerActive.value = pointerProxy.active;
        atmosphereUniforms.uActTone.value[0] = sharedActTone.rain;
        atmosphereUniforms.uActTone.value[1] = sharedActTone.redGlow;
        atmosphereUniforms.uActTone.value[2] = sharedActTone.vignette;
        atmosphereUniforms.uScrollVel.value = normalizedScrollVel;

        // 4. 在 Lenis 更新滚动后的帧尾同步 getBoundingClientRect() 并渲染单画布
        updateGalleryPlanes(time, normalizedScrollVel);
        renderer.render({ scene, clear: true, sort: true });
        markSyncedAfterRender();
      } catch (err) {
        broken = true;
        stopTicker();
        planes.forEach((record) => disposePlaneGl(record, renderer?.gl ?? null, false));
        disposeCorePasses(renderer?.gl ?? null, false);
        clearAllSyncedMarkers();
        console.error('[CinemaStageCanvas] WebGL frame error, falling back to DOM:', err);
        setWebglUnavailable(true);
      }
    };

    const startTicker = () => {
      if (ticking || lost || broken || unmounted || document.hidden) return;
      ticking = true;
      lastTime = 0;
      // 非置顶注册：保证在 prioritized Lenis.raf 更新滚动位置之后再读取 getBoundingClientRect()
      gsap.ticker.add(tick, false, false);
    };

    const stopTicker = () => {
      if (!ticking) return;
      ticking = false;
      gsap.ticker.remove(tick);
    };

    // 初始化核心 Pass
    try {
      resize(true);
      buildCorePasses(renderer.gl);
    } catch {
      disposeCorePasses(renderer.gl, false);
      clearAllSyncedMarkers();
      setWebglUnavailable(true);
      return;
    }

    // 暴露平滑 Uniform 控制句柄给外部 React props
    stageControlRef.current = {
      setCcdMode(enabled) {
        gsap.to(sharedCcd, {
          value: enabled ? 1 : 0,
          duration: 0.32,
          ease: 'power2.out',
          overwrite: 'auto',
        });
      },
      setFlashlightOn(enabled) {
        gsap.to(sharedFlashlight, {
          value: enabled ? 1 : 0,
          duration: 0.14,
          ease: 'power2.out',
          overwrite: 'auto',
        });
      },
      setActiveAct(act) {
        const tone = resolveActTone(act);
        gsap.to(sharedActTone, {
          rain: tone.rain,
          redGlow: tone.redGlow,
          vignette: tone.vignette,
          duration: 0.85,
          ease: 'power2.out',
          overwrite: 'auto',
        });
      },
      triggerGlitch() {
        glitchTimeline?.kill();
        glitchTimeline = gsap
          .timeline()
          .to(sharedGlitch, { value: 1, duration: 0.045, ease: 'power4.out' })
          .to(sharedGlitch, { value: 0.68, duration: 0.035, ease: 'none' })
          .to(sharedGlitch, { value: 0.92, duration: 0.03, ease: 'power2.out' })
          .to(sharedGlitch, { value: 0, duration: 0.11, ease: 'expo.out' });
      },
    };

    // 鼠标手电与液态雨窗流场监听（仅桌面 mouse，忽略触摸/触控笔）
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      const nx = gsap.utils.clamp(0, 1, event.clientX / Math.max(1, window.innerWidth));
      const ny = gsap.utils.clamp(0, 1, 1 - event.clientY / Math.max(1, window.innerHeight));

      if (!pen.active) {
        pen.lastX = nx;
        pen.lastY = ny;
        pen.active = true;
        gsap.to(pointerProxy, {
          active: 1,
          duration: 0.45,
          ease: 'power2.out',
          overwrite: 'auto',
        });
      }
      pen.x = nx;
      pen.y = ny;
      pointerXTo(nx);
      pointerYTo(ny);
    };

    const onPointerDeactivate = () => {
      pen.active = false;
      gsap.to(pointerProxy, {
        active: 0.25,
        duration: 0.8,
        ease: 'power2.out',
        overwrite: 'auto',
      });
    };

    const onResize = () => resize();
    let ratioQuery: MediaQueryList | undefined;
    const onRatioChange = () => {
      ratioQuery?.removeEventListener('change', onRatioChange);
      ratioQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      ratioQuery.addEventListener('change', onRatioChange);
      resize();
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        stopTicker();
      } else {
        startTicker();
      }
    };

    const onContextLost = (event: Event) => {
      event.preventDefault();
      lost = true;
      stopTicker();
      planes.forEach((record) => disposePlaneGl(record, renderer?.gl ?? null, true));
      disposeCorePasses(renderer?.gl ?? null, true);
      clearAllSyncedMarkers();
    };

    const onContextRestored = () => {
      if (broken || unmounted) return;
      lost = false;
      try {
        renderer = createRenderer();
        resize(true);
        buildCorePasses(renderer.gl);
        planes.forEach((record) => {
          if (record.source) {
            buildPlaneGl(record, renderer!.gl);
          }
        });
        startTicker();
      } catch {
        broken = true;
        clearAllSyncedMarkers();
        setWebglUnavailable(true);
      }
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('pointerleave', onPointerDeactivate, { passive: true });
    window.addEventListener('blur', onPointerDeactivate);
    window.addEventListener('resize', onResize, { passive: true });
    onRatioChange();
    document.addEventListener('visibilitychange', onVisibilityChange);
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    scanGalleryPlanes();
    mutationObserver.observe(document.body, { childList: true, subtree: true });
    startTicker();

    return () => {
      unmounted = true;
      stageControlRef.current = null;
      stopTicker();
      if (scanTimer !== null) {
        window.clearTimeout(scanTimer);
        scanTimer = null;
      }
      mutationObserver.disconnect();
      glitchTimeline?.kill();
      gsap.killTweensOf([sharedCcd, sharedFlashlight, sharedGlitch, sharedActTone, pointerProxy]);

      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerleave', onPointerDeactivate);
      window.removeEventListener('blur', onPointerDeactivate);
      window.removeEventListener('resize', onResize);
      ratioQuery?.removeEventListener('change', onRatioChange);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);

      const activeImages = [...planes.keys()];
      activeImages.forEach((img) => removeGalleryPlane(img));
      planes.clear();

      disposeCorePasses(renderer?.gl ?? null, lost);
      clearAllSyncedMarkers();

      if (renderer && !lost && !renderer.gl.isContextLost()) {
        renderer.gl.getExtension('WEBGL_lose_context')?.loseContext();
      }
      renderer = null;
    };
  }, [effectiveReduced, webglUnavailable]);

  if (effectiveReduced || webglUnavailable) {
    return null;
  }

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-webgl-stage="cinema"
      className="pointer-events-none fixed inset-0 z-20 h-full w-full"
    />
  );
}
