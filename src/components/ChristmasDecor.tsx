// Christmas decorations (lib/christmas.ts). Only drawn, never in the way: they
// let clicks through, and without animations they keep still.

/** A string of lights hanging under the top bar. Two glow layers take turns,
 *  so the bulbs twinkle with only an opacity change. */
export function ChristmasLights() {
  return (
    <div className="xmas-lights" aria-hidden>
      <span className="xmas-glow xmas-glow-a" />
      <span className="xmas-glow xmas-glow-b" />
    </div>
  );
}

// Square flakes like blocks: left (%), size (px), seconds to fall, start offset
// (share of the fall already done when the page opens) and sideways drift (px).
const FLAKES = Array.from({ length: 40 }, (_, i) => ({
  left: (i * 37 + 11) % 100,
  size: 4 + ((i * 5) % 4) * 1.75,
  seconds: 11 + ((i * 7) % 9),
  start: ((i * 13) % 40) / 40,
  drift: ((i % 5) - 2) * 14,
}));

/** Block snow falling over the home page hero. */
export function Snow() {
  return (
    <div className="snow" aria-hidden>
      {FLAKES.map((f, i) => (
        <span
          key={i}
          className="flake"
          style={{
            left: `${f.left}%`,
            width: f.size,
            height: f.size,
            animationDuration: `${f.seconds}s`,
            animationDelay: `${(-f.start * f.seconds).toFixed(2)}s`,
            ["--drift" as string]: `${f.drift}px`,
            ["--y" as string]: `${Math.round(f.start * 640)}px`,
            opacity: f.size > 6 ? 0.8 : 0.55,
          }}
        />
      ))}
    </div>
  );
}
