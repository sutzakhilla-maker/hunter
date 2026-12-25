import type { CSSProperties } from "react";

const SRC = "/hunter-ui-assets/agent/hunter-body.png";
const HEM_START = 64; // rows above this (hood and face) never move
const HEIGHT = 220;
const STRIP = 4;
const strips = Array.from({ length: (HEIGHT - HEM_START) / STRIP }, (_, i) => HEM_START + i * STRIP);

/** The Hunter ghost: the figure stays still while a wave travels down its gown. */
export function HunterGhost({ className = "" }: { className?: string }) {
  const slice = (y: number, height: number) => (
    <svg x="0" y={y} width="132" height={height} viewBox={`0 ${y} 132 ${height}`}>
      <image href={SRC} width="132" height={HEIGHT} />
    </svg>
  );
  return (
    <svg className={"hunterGhost " + className} viewBox="-8 0 148 220" aria-hidden="true">
      {slice(0, HEM_START + 1)}
      {strips.map((y, i) => (
        // Sway grows toward the hem; the negative delay offsets each strip so the wave flows downward.
        <g key={y} className="gownStrip" style={{ "--sway": `${((i + 1) / strips.length) * 6}px`, animationDelay: `${(i * 0.09 - 4).toFixed(2)}s` } as CSSProperties}>
          {slice(y, STRIP + 1)}
        </g>
      ))}
    </svg>
  );
}
