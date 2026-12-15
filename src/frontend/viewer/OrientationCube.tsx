import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';

interface OrientationCubeProps {
  /** Ref populated by SchematicViewport so the cube mirrors camera orientation smoothly */
  cameraQuaternionRef: React.MutableRefObject<THREE.Quaternion>;
  /** Called with normalized direction vector (e.g. [1,0,0] for RIGHT, [1,1,1] for corner) */
  onAlignView: (dir: [number, number, number]) => void;
  isDark: boolean;
}

interface FaceDef {
  label: string;
  normal: [number, number, number];
  up: [number, number, number];
  right: [number, number, number];
}

const FACES: FaceDef[] = [
  { label: 'FRONT', normal: [0, 0, 1], up: [0, 1, 0], right: [1, 0, 0] },
  { label: 'BACK', normal: [0, 0, -1], up: [0, 1, 0], right: [-1, 0, 0] },
  { label: 'RIGHT', normal: [1, 0, 0], up: [0, 1, 0], right: [0, 0, -1] },
  { label: 'LEFT', normal: [-1, 0, 0], up: [0, 1, 0], right: [0, 0, 1] },
  { label: 'TOP', normal: [0, 1, 0], up: [0, 0, -1], right: [1, 0, 0] },
  { label: 'BOTTOM', normal: [0, -1, 0], up: [0, 0, 1], right: [1, 0, 0] },
];

/**
 * High-DPI antialiased 2D-projected interactive 3D orientation cube.
 * Avoids spinning up a second WebGL context while delivering razor-sharp FRONT/BACK/LEFT/RIGHT/TOP/BOTTOM labels
 * and clickable face, edge, and corner alignment zones.
 */
export const OrientationCube: React.FC<OrientationCubeProps> = ({
  cameraQuaternionRef,
  onAlignView,
  isDark,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hoveredDirRef = useRef<[number, number, number] | null>(null);
  const lastQuatStrRef = useRef('');

  const SIZE = 104;
  const HALF = SIZE / 2;
  const SCALE = 31;

  const projectPoint = (
    p: [number, number, number],
    invQuat: THREE.Quaternion,
  ): [number, number, number] => {
    const v = new THREE.Vector3(p[0], p[1], p[2]).applyQuaternion(invQuat);
    return [HALF + v.x * SCALE, HALF - v.y * SCALE, v.z];
  };

  const hitTest = (clientX: number, clientY: number): [number, number, number] | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;

    const invQuat = cameraQuaternionRef.current.clone().invert();

    // Check visible faces from front to back
    const ranked = FACES.map((f) => {
      const n = new THREE.Vector3(...f.normal).applyQuaternion(invQuat);
      return { f, nz: n.z };
    })
      .filter((item) => item.nz > 0.05)
      .sort((a, b) => b.nz - a.nz);

    for (const { f } of ranked) {
      const r = f.right;
      const u = f.up;
      const n = f.normal;
      const corners: Array<[number, number, number]> = [
        [n[0] - r[0] - u[0], n[1] - r[1] - u[1], n[2] - r[2] - u[2]],
        [n[0] + r[0] - u[0], n[1] + r[1] - u[1], n[2] + r[2] - u[2]],
        [n[0] + r[0] + u[0], n[1] + r[1] + u[1], n[2] + r[2] + u[2]],
        [n[0] - r[0] + u[0], n[1] - r[1] + u[1], n[2] - r[2] + u[2]],
      ];
      const poly = corners.map((c) => projectPoint(c, invQuat));

      // Point-in-convex-quad test + local (lu, lv) in [-1, 1]
      const ax = poly[0][0];
      const ay = poly[0][1];
      const bx = poly[1][0] - ax;
      const by = poly[1][1] - ay;
      const dx = poly[3][0] - ax;
      const dy = poly[3][1] - ay;
      const det = bx * dy - by * dx;
      if (Math.abs(det) < 1e-4) continue;
      const px = mx - ax;
      const py = my - ay;
      const su = (px * dy - py * dx) / det;
      const sv = (bx * py - by * px) / det;
      if (su >= 0 && su <= 1 && sv >= 0 && sv <= 1) {
        // Quantize to face center (0), edge (±1), or corner (±1, ±1)
        const qU = su < 0.24 ? -1 : su > 0.76 ? 1 : 0;
        const qV = sv < 0.24 ? -1 : sv > 0.76 ? 1 : 0;
        const dir: [number, number, number] = [
          n[0] + qU * r[0] + qV * u[0],
          n[1] + qU * r[1] + qV * u[1],
          n[2] + qU * r[2] + qV * u[2],
        ];
        return dir;
      }
    }
    return null;
  };

  useEffect(() => {
    let animId = 0;
    const draw = (force = false) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const q = cameraQuaternionRef.current;
      const hov = hoveredDirRef.current;
      const sig = `${q.x.toFixed(3)},${q.y.toFixed(3)},${q.z.toFixed(3)},${q.w.toFixed(3)}|${hov ? hov.join(',') : ''}|${isDark}`;
      if (!force && sig === lastQuatStrRef.current) return;
      lastQuatStrRef.current = sig;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== SIZE * dpr || canvas.height !== SIZE * dpr) {
        canvas.width = SIZE * dpr;
        canvas.height = SIZE * dpr;
      }

      const ctx = canvas.getContext('2d')!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, SIZE, SIZE);

      const invQuat = q.clone().invert();
      const visibleFaces = FACES.map((f) => {
        const n = new THREE.Vector3(...f.normal).applyQuaternion(invQuat);
        return { f, nz: n.z };
      })
        .filter((item) => item.nz > -0.02)
        .sort((a, b) => a.nz - b.nz);

      for (const { f, nz } of visibleFaces) {
        const r = f.right;
        const u = f.up;
        const n = f.normal;
        const corners: Array<[number, number, number]> = [
          [n[0] - r[0] - u[0], n[1] - r[1] - u[1], n[2] - r[2] - u[2]],
          [n[0] + r[0] - u[0], n[1] + r[1] - u[1], n[2] + r[2] - u[2]],
          [n[0] + r[0] + u[0], n[1] + r[1] + u[1], n[2] + r[2] + u[2]],
          [n[0] - r[0] + u[0], n[1] - r[1] + u[1], n[2] - r[2] + u[2]],
        ];
        const poly = corners.map((c) => projectPoint(c, invQuat));

        const shade = Math.max(0.25, Math.min(1, 0.55 + nz * 0.45));
        const isExactHover =
          hov !== null &&
          hov[0] === n[0] &&
          hov[1] === n[1] &&
          hov[2] === n[2];

        const baseLum = isDark
          ? Math.round(36 + shade * 30)
          : Math.round(212 + shade * 38);

        ctx.beginPath();
        ctx.moveTo(poly[0][0], poly[0][1]);
        ctx.lineTo(poly[1][0], poly[1][1]);
        ctx.lineTo(poly[2][0], poly[2][1]);
        ctx.lineTo(poly[3][0], poly[3][1]);
        ctx.closePath();

        ctx.fillStyle = isExactHover
          ? isDark
            ? '#4cc2ff'
            : '#0067c0'
          : `rgb(${baseLum}, ${baseLum}, ${baseLum})`;
        ctx.fill();

        ctx.strokeStyle = isDark ? '#5c5c5c' : '#8a8a8a';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Draw crisp perspective-aligned face label
        if (nz > 0.14) {
          const center = projectPoint(n, invQuat);
          const pRight = projectPoint([n[0] + r[0], n[1] + r[1], n[2] + r[2]], invQuat);
          const pUp = projectPoint([n[0] + u[0], n[1] + u[1], n[2] + u[2]], invQuat);
          const ux = (pRight[0] - center[0]) / SCALE;
          const uy = (pRight[1] - center[1]) / SCALE;
          const vx = (center[0] - pUp[0]) / SCALE;
          const vy = (center[1] - pUp[1]) / SCALE;

          ctx.save();
          ctx.translate(center[0], center[1]);
          ctx.transform(ux, uy, vx, vy, 0, 0);
          ctx.font = '600 11px "IBM Plex Sans", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = isExactHover
            ? isDark
              ? '#111111'
              : '#ffffff'
            : isDark
              ? '#f0f0f0'
              : '#141414';
          ctx.fillText(f.label, 0, 0.5);
          ctx.restore();
        }
      }

      // Highlight hovered edge/corner target dot
      if (hov) {
        const isEdgeOrCorner = Math.abs(hov[0]) + Math.abs(hov[1]) + Math.abs(hov[2]) > 1;
        if (isEdgeOrCorner) {
          const hp = projectPoint(hov, invQuat);
          ctx.fillStyle = isDark ? '#4cc2ff' : '#0067c0';
          ctx.fillRect(hp[0] - 4, hp[1] - 4, 8, 8);
        }
      }
    };

    draw(true);
    const loop = () => {
      draw(false);
      animId = window.setTimeout(loop, 50);
    };
    animId = window.setTimeout(loop, 50);
    return () => window.clearTimeout(animId);
  }, [cameraQuaternionRef, isDark]);

  return (
    <button
      type="button"
      aria-label="Orientation cube — click face, edge, or corner to align camera"
      title="Click any face, edge, or corner to align view"
      onMouseMove={(e) => {
        hoveredDirRef.current = hitTest(e.clientX, e.clientY);
      }}
      onMouseLeave={() => {
        hoveredDirRef.current = null;
      }}
      onPointerUp={(e) => {
        if (e.pointerType === 'touch') hoveredDirRef.current = null;
      }}
      onClick={(e) => {
        const dir = hitTest(e.clientX, e.clientY);
        if (dir) onAlignView(dir);
      }}
      className="block p-0 border border-[var(--border-subtle)] bg-[var(--bg-surface)] cursor-pointer select-none touch-none"
      style={{ width: SIZE, height: SIZE }}
    >
      <canvas
        ref={canvasRef}
        style={{ width: SIZE, height: SIZE, display: 'block' }}
      />
    </button>
  );
};
