'use client';

import { useEffect, useRef } from 'react';

/** The Blender model (3d/build_logo.py → 3d/export_glb.py) */
const MODEL_URL = '/media/3d/dibarista-logo.glb';
/** Flat copy of the same logo, shown until the model is ready (and if WebGL is missing) */
const FLAT_URL = '/media/dibarista-logo.svg';

/** How far the logo turns toward the mouse, and the idle sway on touch screens */
const MAX_TURN_Y = 22;
const MAX_TILT_X = 8;
const TOUCH_SWAY = 14;
/** Share of the canvas width the logo fills when facing front (room to turn without clipping) */
const FILL = 0.92;
/** Canvas height vs the logo's own height: room above and below for the near edge to grow */
const HEIGHT_ROOM = 1.8;
const FOV = 10;

const rad = (deg: number) => (deg * Math.PI) / 180;

/**
 * The brand logo as the real 3D model made in Blender, rendered with three.js on a transparent
 * canvas over the hero video. It turns toward the mouse (left/right and a little up/down) and
 * eases back when the mouse leaves; on touch screens it sways gently on its own.
 */
export function Logo3D() {
  const root = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const host = root.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;
    let disposed = false;
    let cleanup = () => {};

    (async () => {
      const THREE = await import('three');
      const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
      if (disposed) return;

      let renderer: InstanceType<typeof THREE.WebGLRenderer>;
      try {
        renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
      } catch {
        return; // no WebGL: the flat logo stays
      }
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.NoToneMapping; // same as Blender's "Standard" view
      renderer.setClearColor(0x000000, 0);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);

      // Lights tuned so a face looking at the viewer shows the brand colour itself.
      // three.js divides direct light by π (physically based), so those intensities carry π.
      scene.add(new THREE.AmbientLight(0xffffff, 0.25));
      const key = new THREE.DirectionalLight(0xffffff, 0.75 * Math.PI);
      key.position.set(-2, 1.5, 4);
      const fill = new THREE.DirectionalLight(0xffe8d2, 0.15 * Math.PI);
      fill.position.set(3, -0.5, 2);
      const rim = new THREE.DirectionalLight(0xf99d58, 0.9 * Math.PI);
      rim.position.set(0.5, 3, -2);
      scene.add(key, fill, rim);

      const gltf = await new GLTFLoader().loadAsync(MODEL_URL).catch(() => null);
      if (disposed || !gltf) {
        renderer.dispose();
        return;
      }
      const model = gltf.scene;
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      const centre = box.getCenter(new THREE.Vector3());
      model.position.sub(centre);
      const pivot = new THREE.Group();
      pivot.add(model);
      scene.add(pivot);

      const fit = () => {
        const w = host.clientWidth;
        const h = Math.round((w * size.y * HEIGHT_ROOM) / size.x);
        if (!w) return;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(w, h);
        camera.aspect = w / h;
        // distance at which the logo's width fills FILL of the canvas
        camera.position.set(0, 0, size.x / FILL / 2 / (Math.tan(rad(FOV / 2)) * camera.aspect) + size.z / 2);
        camera.lookAt(0, 0, 0);
        camera.updateProjectionMatrix();
        dirty = true;
      };

      // ---- motion: follow the mouse, sway on touch screens ----
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
      const touchOnly = window.matchMedia('(hover: none)');
      const target = { y: 0, x: 0 };
      const now = { y: 0, x: 0 };
      let dirty = true;

      const onMove = (e: PointerEvent) => {
        if (e.pointerType === 'touch') return;
        const r = host.getBoundingClientRect();
        const dx = (e.clientX - (r.left + r.width / 2)) / (window.innerWidth / 2);
        const dy = (e.clientY - (r.top + r.height / 2)) / (window.innerHeight / 2);
        target.y = Math.max(-1, Math.min(1, dx)) * rad(MAX_TURN_Y);
        target.x = Math.max(-1, Math.min(1, dy)) * rad(MAX_TILT_X);
      };
      const onLeave = () => {
        target.y = 0;
        target.x = 0;
      };
      window.addEventListener('pointermove', onMove, { passive: true });
      document.documentElement.addEventListener('mouseleave', onLeave);

      let visible = true;
      const io = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        if (visible) loop();
      });
      io.observe(host);
      const ro = new ResizeObserver(fit);
      ro.observe(host);
      fit();

      let raf = 0;
      let last = performance.now();
      const start = last;
      function loop() {
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame((t) => {
          const dt = Math.min(0.1, (t - last) / 1000);
          last = t;
          if (touchOnly.matches && !reduce.matches) {
            target.y = Math.sin(((t - start) / 6000) * Math.PI * 2) * rad(TOUCH_SWAY);
            target.x = 0;
          }
          const k = 1 - Math.exp(-dt * 5);
          const before = now.y + now.x;
          now.y += (target.y - now.y) * k;
          now.x += (target.x - now.x) * k;
          if (dirty || Math.abs(now.y + now.x - before) > 1e-5) {
            pivot.rotation.set(now.x, now.y, 0);
            renderer.render(scene, camera);
            dirty = false;
          }
          if (visible && !document.hidden) loop();
        });
      }
      const onVisibility = () => {
        if (!document.hidden && visible) {
          last = performance.now();
          loop();
        }
      };
      document.addEventListener('visibilitychange', onVisibility);

      renderer.render(scene, camera);
      host.dataset.ready = 'true';
      loop();

      cleanup = () => {
        cancelAnimationFrame(raf);
        window.removeEventListener('pointermove', onMove);
        document.documentElement.removeEventListener('mouseleave', onLeave);
        document.removeEventListener('visibilitychange', onVisibility);
        io.disconnect();
        ro.disconnect();
        model.traverse((o) => {
          const mesh = o as InstanceType<typeof THREE.Mesh>;
          if (mesh.isMesh) {
            mesh.geometry.dispose();
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            mats.forEach((m) => m.dispose());
          }
        });
        renderer.dispose();
      };
    })();

    return () => {
      disposed = true;
      cleanup();
    };
  }, []);

  return (
    <div className="logo3d" ref={root} data-intro>
      {/* eslint-disable-next-line @next/next/no-img-element -- tiny SVG placeholder, no optimisation needed */}
      <img className="logo3d-flat" src={FLAT_URL} alt="" aria-hidden="true" draggable={false} />
      <canvas className="logo3d-canvas" ref={canvasRef} aria-hidden="true" />
    </div>
  );
}
