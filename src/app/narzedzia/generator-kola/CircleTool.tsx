"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { circle, countBlocks, sphereLayer } from "@/lib/tools/geometry";

const MAX = 128;

export default function CircleTool() {
  const [shape, setShape] = useState<"circle" | "sphere">("circle");
  const [size, setSize] = useState(21);
  const [filled, setFilled] = useState(false);
  const [thick, setThick] = useState(false);
  const [layer, setLayer] = useState(10);
  const canvas = useRef<HTMLCanvasElement>(null);
  const d = Math.min(Math.max(size || 1, 1), MAX);
  const layerAt = Math.min(layer, d - 1);

  const grid = useMemo(
    () => (shape === "circle" ? circle(d, filled, thick) : sphereLayer(d, layerAt, filled)),
    [shape, d, filled, thick, layerAt],
  );
  const total = useMemo(() => {
    if (shape === "circle") return countBlocks(grid);
    let n = 0;
    for (let i = 0; i < d; i++) n += countBlocks(sphereLayer(d, i, filled));
    return n;
  }, [shape, grid, d, filled]);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const cell = Math.max(4, Math.floor(640 / d));
    const dpr = window.devicePixelRatio || 1;
    c.width = d * cell * dpr;
    c.height = d * cell * dpr;
    c.style.aspectRatio = "1";
    const g = c.getContext("2d");
    if (!g) return;
    g.scale(dpr, dpr);
    g.fillStyle = "#11161d";
    g.fillRect(0, 0, d * cell, d * cell);
    const mid = Math.floor(d / 2);
    grid.forEach((row, y) =>
      row.forEach((on, x) => {
        if (on) {
          g.fillStyle = (x + y) % 2 ? "#5bc236" : "#4fae2e";
          g.fillRect(x * cell, y * cell, cell, cell);
        } else if (x === mid || y === mid) {
          g.fillStyle = "#1b2430";
          g.fillRect(x * cell, y * cell, cell, cell);
        }
      }),
    );
    if (cell >= 6) {
      g.strokeStyle = "rgba(0,0,0,0.35)";
      g.lineWidth = 1;
      for (let i = 0; i <= d; i++) {
        g.beginPath();
        g.moveTo(i * cell + 0.5, 0);
        g.lineTo(i * cell + 0.5, d * cell);
        g.moveTo(0, i * cell + 0.5);
        g.lineTo(d * cell, i * cell + 0.5);
        g.stroke();
      }
    }
  }, [grid, d]);

  return (
    <div className="stack tool">
      <div className="row" role="group" aria-label="Kształt" style={{ justifyContent: "flex-start" }}>
        <button type="button" className="option" aria-pressed={shape === "circle"} onClick={() => setShape("circle")}>
          Koło
        </button>
        <button type="button" className="option" aria-pressed={shape === "sphere"} onClick={() => setShape("sphere")}>
          Kula i kopuła
        </button>
      </div>
      <div className="card stack">
        <div className="tool-grid">
          <label className="stack-tight">
            Średnica w blokach (1–{MAX})
            <input type="number" min={1} max={MAX} value={size} onChange={(e) => setSize(Number(e.target.value))} />
          </label>
          {shape === "sphere" && (
            <label className="stack-tight">
              Warstwa {layerAt + 1} z {d} (od dołu)
              <input type="range" min={0} max={d - 1} value={layerAt} onChange={(e) => setLayer(Number(e.target.value))} />
            </label>
          )}
        </div>
        <div className="row" style={{ justifyContent: "flex-start" }}>
          <label className="choice">
            <input type="checkbox" checked={filled} onChange={(e) => setFilled(e.target.checked)} /> Wypełnione
          </label>
          {shape === "circle" && !filled && (
            <label className="choice">
              <input type="checkbox" checked={thick} onChange={(e) => setThick(e.target.checked)} /> Grubsza linia
            </label>
          )}
        </div>
      </div>
      <div className="card stack">
        <p className="row" style={{ margin: 0 }}>
          <span>
            {shape === "circle" ? "Bloków w kole" : "Bloków w całej kuli"}: <strong>{total}</strong>
            {shape === "sphere" && (
              <span className="muted"> · w tej warstwie: {countBlocks(grid)}</span>
            )}
          </span>
          <span className="muted small">{Math.ceil(total / 64)} stacków</span>
        </p>
        <canvas ref={canvas} className="tool-canvas" aria-label={`Schemat: ${d} na ${d} bloków`} />
        <p className="muted small" style={{ margin: 0 }}>
          Ciemniejszy krzyż to środek. {d % 2 === 0 ? "Przy parzystej średnicy środek wypada między blokami." : "Przy nieparzystej średnicy środek to jeden blok."}
          {shape === "sphere" && " Kopuła to górna połowa warstw."}
        </p>
      </div>
    </div>
  );
}
