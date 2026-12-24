"use client";

import { useEffect, useRef } from "react";
import { getSeason, SEASONS, type ParticleShape, type EffectConfig } from "@/lib/seasonal/season";
import { applySeasonalTheme } from "@/lib/seasonal/applyTheme";

// Mounted once, globally, in the root layout. Does two things on mount:
//  1. Applies the season's accent color + favicon (see applyTheme.ts).
//  2. If the season has a particle effect (snow at Christmas, falling
//     leaves at Halloween, ...), paints it on a fixed full-viewport canvas
//     that sits above the page but never intercepts clicks.
// Off entirely for reduced-motion users, and paused while the tab isn't
// visible so it doesn't burn CPU in a background tab all day.
export default function SeasonalEffects() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    applySeasonalTheme();

    const season = getSeason();
    const seasonEffect = SEASONS[season].effect;
    const canvas = canvasRef.current;
    if (!seasonEffect || !canvas) return;
    // Re-bound with a non-nullable type: TS can't carry the narrowing above
    // into the nested `frame`/closures below (it's a function declaration,
    // not an inline expression), so this keeps those reads from re-raising
    // "possibly null".
    const config: EffectConfig = seasonEffect;

    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    function resize() {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas!.width = width * dpr;
      canvas!.height = height * dpr;
      canvas!.style.width = `${width}px`;
      canvas!.style.height = `${height}px`;
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resize();
    window.addEventListener("resize", resize);

    const count = Math.max(8, Math.round(((width * height) / 10000) * config.density));
    const particles = Array.from({ length: count }, () => spawnParticle(config, width, height, true));

    let running = true;
    function handleVisibility() {
      running = document.visibilityState === "visible";
      if (running) lastTime = performance.now();
    }
    document.addEventListener("visibilitychange", handleVisibility);

    let lastTime = performance.now();
    let frameId: number;

    function frame(now: number) {
      frameId = requestAnimationFrame(frame);
      if (!running) return;
      const dt = Math.min((now - lastTime) / 16.6667, 3); // normalize to ~60fps steps, cap big jumps
      lastTime = now;

      ctx!.clearRect(0, 0, width, height);
      for (const p of particles) {
        p.wobblePhase += 0.01 * dt;
        p.x += Math.sin(p.wobblePhase) * 0.3 * dt;
        p.y += (config.direction === "down" ? 1 : -1) * p.speed * dt;
        p.rotation += p.rotationSpeed * dt;

        const offscreenDown = p.y - p.size > height;
        const offscreenUp = p.y + p.size < 0;
        if (config.direction === "down" && offscreenDown) {
          Object.assign(p, spawnParticle(config, width, height, false));
          p.y = -p.size;
        } else if (config.direction === "up" && offscreenUp) {
          Object.assign(p, spawnParticle(config, width, height, false));
          p.y = height + p.size;
        }

        drawParticle(ctx!, p);
      }
    }
    frameId = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(frameId);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        position: "fixed",
        inset: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none",
        zIndex: 40,
      }}
    />
  );
}

type Particle = {
  x: number;
  y: number;
  size: number;
  speed: number;
  rotation: number;
  rotationSpeed: number;
  wobblePhase: number;
  color: string;
  shape: ParticleShape;
  opacity: number;
};

function spawnParticle(config: EffectConfig, width: number, height: number, randomY: boolean): Particle {
  return {
    x: Math.random() * width,
    y: randomY ? Math.random() * height : 0,
    size: config.minSize + Math.random() * (config.maxSize - config.minSize),
    speed: config.minSpeed + Math.random() * (config.maxSpeed - config.minSpeed),
    rotation: Math.random() * Math.PI * 2,
    rotationSpeed: (Math.random() - 0.5) * 0.02,
    wobblePhase: Math.random() * Math.PI * 2,
    color: config.colors[Math.floor(Math.random() * config.colors.length)],
    shape: config.shapes[Math.floor(Math.random() * config.shapes.length)],
    opacity: 0.55 + Math.random() * 0.35,
  };
}

function drawParticle(ctx: CanvasRenderingContext2D, p: Particle) {
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.rotation);
  ctx.globalAlpha = p.opacity;
  ctx.fillStyle = p.color;
  ctx.strokeStyle = p.color;

  switch (p.shape) {
    case "snowflake": {
      ctx.lineWidth = Math.max(1, p.size / 6);
      for (let i = 0; i < 3; i++) {
        ctx.save();
        ctx.rotate((Math.PI / 3) * i);
        ctx.beginPath();
        ctx.moveTo(-p.size, 0);
        ctx.lineTo(p.size, 0);
        ctx.moveTo(-p.size * 0.5, -p.size * 0.3);
        ctx.lineTo(-p.size * 0.5, p.size * 0.3);
        ctx.moveTo(p.size * 0.5, -p.size * 0.3);
        ctx.lineTo(p.size * 0.5, p.size * 0.3);
        ctx.stroke();
        ctx.restore();
      }
      break;
    }
    case "leaf": {
      ctx.beginPath();
      ctx.moveTo(0, -p.size);
      ctx.bezierCurveTo(p.size * 0.9, -p.size * 0.4, p.size * 0.6, p.size * 0.7, 0, p.size);
      ctx.bezierCurveTo(-p.size * 0.6, p.size * 0.7, -p.size * 0.9, -p.size * 0.4, 0, -p.size);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(0, -p.size * 0.8);
      ctx.lineTo(0, p.size * 0.8);
      ctx.lineWidth = Math.max(0.5, p.size / 10);
      ctx.globalAlpha = p.opacity * 0.5;
      ctx.stroke();
      break;
    }
    case "bat": {
      const s = p.size;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(-s * 1.4, -s * 0.9, -s * 1.8, 0);
      ctx.quadraticCurveTo(-s * 1.1, -s * 0.2, 0, 0);
      ctx.quadraticCurveTo(s * 1.1, -s * 0.2, s * 1.8, 0);
      ctx.quadraticCurveTo(s * 1.4, -s * 0.9, 0, 0);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.35, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "heart": {
      const s = p.size * 0.6;
      ctx.beginPath();
      ctx.moveTo(0, s * 0.8);
      ctx.bezierCurveTo(-s * 1.4, -s * 0.4, -s * 0.4, -s * 1.3, 0, -s * 0.4);
      ctx.bezierCurveTo(s * 0.4, -s * 1.3, s * 1.4, -s * 0.4, 0, s * 0.8);
      ctx.fill();
      break;
    }
    case "petal": {
      ctx.beginPath();
      ctx.ellipse(0, 0, p.size * 0.5, p.size, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "bubble": {
      ctx.globalAlpha = p.opacity * 0.5;
      ctx.beginPath();
      ctx.arc(0, 0, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = p.opacity;
      ctx.beginPath();
      ctx.strokeStyle = "rgba(255,255,255,0.8)";
      ctx.lineWidth = 1;
      ctx.arc(-p.size * 0.3, -p.size * 0.3, p.size * 0.3, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
  }

  ctx.restore();
}
