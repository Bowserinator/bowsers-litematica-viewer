import React, { useId, useMemo } from 'react';

interface SunPreviewProps {
  /** Compass heading of the sun in degrees (0-360). */
  heading: number;
  /** Height of the sun above the horizon in degrees (0-90). */
  elevation: number;
  sunColor: string;
}

const VIEW_W = 320;
const VIEW_H = 196;
const CX = VIEW_W / 2;
const CY = 120;
const SCALE = 88;

const VIEW_YAW = (25 * Math.PI) / 180;
const VIEW_PITCH = (40 * Math.PI) / 180;

const PILLAR_HALF = 0.1;
const PILLAR_HEIGHT = 0.7;

type Vec2 = [number, number];

function project(x: number, y: number, z: number): Vec2 {
  const rx = x * Math.cos(VIEW_YAW) - z * Math.sin(VIEW_YAW);
  const rz = x * Math.sin(VIEW_YAW) + z * Math.cos(VIEW_YAW);
  return [CX + SCALE * rx, CY + SCALE * (rz * Math.sin(VIEW_PITCH) - y * Math.cos(VIEW_PITCH))];
}

function toPoints(pts: Vec2[]): string {
  return pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
}

function convexHull(points: Vec2[]): Vec2[] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Vec2, a: Vec2, b: Vec2) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Vec2[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: Vec2[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

function shade(lit: number): string {
  const g = Math.round(70 + 170 * Math.max(0, Math.min(1, lit)));
  return `rgb(${g}, ${g}, ${g})`;
}

const CARDINALS: Array<{ label: string; dir: Vec2 }> = [
  { label: 'N', dir: [0, -1] },
  { label: 'E', dir: [1, 0] },
  { label: 'S', dir: [0, 1] },
  { label: 'W', dir: [-1, 0] },
];

export const SunPreview: React.FC<SunPreviewProps> = ({ heading, elevation, sunColor }) => {
  const clipId = `sun-floor-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const scene = useMemo(() => {
    const az = (heading * Math.PI) / 180;
    const el = (Math.max(1, elevation) * Math.PI) / 180;
    const sun: [number, number, number] = [
      Math.cos(el) * Math.cos(az),
      Math.sin(el),
      Math.cos(el) * Math.sin(az),
    ];

    const floorRing: Vec2[] = Array.from({ length: 72 }, (_, i) => {
      const a = (i / 72) * Math.PI * 2;
      return project(Math.cos(a), 0, Math.sin(a));
    });

    const ticks = Array.from({ length: 12 }, (_, i) => {
      const a = (i / 12) * Math.PI * 2;
      const inner = i % 3 === 0 ? 0.88 : 0.94;
      return {
        from: project(Math.cos(a) * inner, 0, Math.sin(a) * inner),
        to: project(Math.cos(a), 0, Math.sin(a)),
      };
    });

    const roseKites = CARDINALS.map(({ label, dir }) => {
      const a = Math.atan2(dir[1], dir[0]);
      const at = (angle: number, r: number) =>
        project(Math.cos(angle) * r, 0, Math.sin(angle) * r);
      return {
        label,
        points: [at(a, 0.74), at(a - Math.PI / 4, 0.17), at(0, 0), at(a + Math.PI / 4, 0.17)],
        labelAt: project(dir[0] * 1.2, 0, dir[1] * 1.2),
      };
    });

    const w = PILLAR_HALF;
    const h = PILLAR_HEIGHT;
    const reach = h / Math.tan(el);
    const shadowDx = -Math.cos(az) * reach;
    const shadowDz = -Math.sin(az) * reach;
    const baseCorners: Vec2[] = [
      [-w, -w],
      [w, -w],
      [w, w],
      [-w, w],
    ];
    const shadowGround = convexHull([
      ...baseCorners,
      ...baseCorners.map(([x, z]): Vec2 => [x + shadowDx, z + shadowDz]),
    ]);
    const shadowPoints = shadowGround.map(([x, z]) => project(x, 0, z));

    const faces: Array<{ normal: [number, number, number]; corners: Array<[number, number, number]> }> =
      [
        { normal: [0, 0, 1], corners: [[-w, 0, w], [w, 0, w], [w, h, w], [-w, h, w]] },
        { normal: [0, 0, -1], corners: [[w, 0, -w], [-w, 0, -w], [-w, h, -w], [w, h, -w]] },
        { normal: [1, 0, 0], corners: [[w, 0, w], [w, 0, -w], [w, h, -w], [w, h, w]] },
        { normal: [-1, 0, 0], corners: [[-w, 0, -w], [-w, 0, w], [-w, h, w], [-w, h, -w]] },
      ];
    const sideFaces = faces
      .filter((f) => f.normal[0] * Math.sin(VIEW_YAW) + f.normal[2] * Math.cos(VIEW_YAW) > 0.01)
      .map((f) => ({
        points: f.corners.map(([x, y, z]) => project(x, y, z)),
        fill: shade(0.18 + f.normal[0] * sun[0] + f.normal[2] * sun[2]),
      }));
    const top = {
      points: [
        project(-w, h, -w),
        project(w, h, -w),
        project(w, h, w),
        project(-w, h, w),
      ],
      fill: shade(0.18 + sun[1]),
    };

    const sunDist = 1.3;
    const sunPos = project(sun[0] * sunDist, sun[1] * sunDist, sun[2] * sunDist);
    const pillarTop = project(0, h, 0);
    const headingEdge = project(Math.cos(az), 0, Math.sin(az));
    const center = project(0, 0, 0);
    const sunGround = project(sun[0] * sunDist, 0, sun[2] * sunDist);

    return {
      floorRing,
      ticks,
      roseKites,
      shadowPoints,
      sideFaces,
      top,
      sunPos,
      sunGround,
      pillarTop,
      headingEdge,
      center,
    };
  }, [heading, elevation]);

  return (
    <svg
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      role="img"
      aria-label={`Sun preview: heading ${heading} degrees, elevation ${elevation} degrees`}
      className="block h-auto w-full max-w-[320px] border border-[var(--border-subtle)] bg-[var(--bg-input)]"
    >
      <defs>
        <clipPath id={clipId}>
          <polygon points={toPoints(scene.floorRing)} />
        </clipPath>
      </defs>

      <polygon
        points={toPoints(scene.floorRing)}
        style={{ fill: 'var(--bg-hover)', stroke: 'var(--border-strong)' }}
        strokeWidth={1.25}
      />
      {scene.ticks.map((t, i) => (
        <line
          key={i}
          x1={t.from[0]}
          y1={t.from[1]}
          x2={t.to[0]}
          y2={t.to[1]}
          style={{ stroke: 'var(--border-strong)' }}
          strokeWidth={1}
        />
      ))}

      {scene.roseKites.map((k) => (
        <polygon
          key={k.label}
          points={toPoints(k.points)}
          style={{ fill: k.label === 'N' ? 'var(--accent)' : 'var(--text-muted)' }}
          opacity={k.label === 'N' ? 0.95 : 0.7}
        />
      ))}

      <g clipPath={`url(#${clipId})`}>
        <polygon points={toPoints(scene.shadowPoints)} fill="#000" opacity={0.55} />
      </g>

      <line
        x1={scene.center[0]}
        y1={scene.center[1]}
        x2={scene.headingEdge[0]}
        y2={scene.headingEdge[1]}
        stroke={sunColor}
        strokeWidth={1.5}
        strokeDasharray="3 3"
        opacity={0.9}
      />
      <circle cx={scene.headingEdge[0]} cy={scene.headingEdge[1]} r={3} fill={sunColor} />

      {scene.sideFaces.map((f, i) => (
        <polygon
          key={i}
          points={toPoints(f.points)}
          fill={f.fill}
          stroke="rgba(0,0,0,0.45)"
          strokeWidth={0.75}
          strokeLinejoin="round"
        />
      ))}
      <polygon
        points={toPoints(scene.top.points)}
        fill={scene.top.fill}
        stroke="rgba(0,0,0,0.45)"
        strokeWidth={0.75}
        strokeLinejoin="round"
      />

      {scene.roseKites.map((k) => (
        <text
          key={k.label}
          x={k.labelAt[0]}
          y={k.labelAt[1]}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={11}
          fontWeight={k.label === 'N' ? 700 : 500}
          style={{ fill: k.label === 'N' ? 'var(--accent)' : 'var(--text-secondary)' }}
        >
          {k.label}
        </text>
      ))}

      <line
        x1={scene.sunGround[0]}
        y1={scene.sunGround[1]}
        x2={scene.sunPos[0]}
        y2={scene.sunPos[1]}
        style={{ stroke: 'var(--text-muted)' }}
        strokeWidth={0.75}
        strokeDasharray="2 3"
      />
      <line
        x1={scene.pillarTop[0]}
        y1={scene.pillarTop[1]}
        x2={scene.sunPos[0]}
        y2={scene.sunPos[1]}
        stroke={sunColor}
        strokeWidth={1}
        opacity={0.7}
      />
      <circle cx={scene.sunPos[0]} cy={scene.sunPos[1]} r={9} fill={sunColor} opacity={0.25} />
      <circle
        cx={scene.sunPos[0]}
        cy={scene.sunPos[1]}
        r={5.5}
        fill={sunColor}
        stroke="rgba(0,0,0,0.5)"
        strokeWidth={1}
      />
    </svg>
  );
};
