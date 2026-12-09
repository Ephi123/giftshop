// A short burst of confetti, hearts and petals drawn on a temporary full-screen
// canvas. No library; removes itself when done. Skipped for reduced motion.

const palette = ["#c27a62", "#e9b69b", "#f2d7a7", "#738171", "#a9b8a2", "#ffffff", "#d9a3b4"];

type Shape = "heart" | "petal" | "ribbon" | "dot";
type Particle = {
  x: number; y: number; vx: number; vy: number; size: number; rotation: number; spin: number;
  color: string; shape: Shape; life: number; wobble: number;
};

function drawHeart(context: CanvasRenderingContext2D, size: number) {
  const s = size / 2;
  context.beginPath();
  context.moveTo(0, s * 0.6);
  context.bezierCurveTo(-s * 1.2, -s * 0.2, -s * 0.6, -s * 1.1, 0, -s * 0.45);
  context.bezierCurveTo(s * 0.6, -s * 1.1, s * 1.2, -s * 0.2, 0, s * 0.6);
  context.fill();
}

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

export function celebrate(options: { x?: number; y?: number; count?: number; heartsOnly?: boolean; spread?: number } = {}) {
  if (typeof window === "undefined" || prefersReducedMotion()) return;
  const canvas = document.createElement("canvas");
  canvas.className = "celebrate-canvas";
  canvas.setAttribute("aria-hidden", "true");
  document.body.appendChild(canvas);
  const context = canvas.getContext("2d");
  if (!context) {
    canvas.remove();
    return;
  }
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const width = window.innerWidth;
  const height = window.innerHeight;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  context.scale(ratio, ratio);

  const originX = options.x ?? width / 2;
  const originY = options.y ?? height * 0.45;
  const count = options.count ?? Math.min(140, Math.round(width / 4));
  const spread = options.spread ?? 1;
  const shapes: Shape[] = options.heartsOnly ? ["heart"] : ["heart", "petal", "ribbon", "ribbon", "dot"];
  const particles: Particle[] = Array.from({ length: count }, () => {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.1 * spread;
    const speed = options.heartsOnly ? 2 + Math.random() * 4 : 6 + Math.random() * 9;
    return {
      x: originX + (Math.random() - 0.5) * 30,
      y: originY,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: 6 + Math.random() * 9,
      rotation: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 0.3,
      color: palette[Math.floor(Math.random() * palette.length)],
      shape: shapes[Math.floor(Math.random() * shapes.length)],
      life: 1,
      wobble: Math.random() * Math.PI * 2,
    };
  });

  const started = performance.now();
  const duration = options.heartsOnly ? 3600 : 3200;
  const step = (now: number) => {
    const elapsed = now - started;
    context.clearRect(0, 0, width, height);
    for (const particle of particles) {
      const gravity = options.heartsOnly ? -0.035 : 0.16;
      particle.vy += gravity;
      particle.vx *= 0.985;
      particle.vy *= 0.985;
      particle.wobble += 0.08;
      particle.x += particle.vx + Math.sin(particle.wobble) * (particle.shape === "petal" ? 0.9 : 0.3);
      particle.y += particle.vy;
      particle.rotation += particle.spin;
      particle.life = Math.max(0, 1 - elapsed / duration);
      context.save();
      context.globalAlpha = Math.min(1, particle.life * 1.6);
      context.translate(particle.x, particle.y);
      context.rotate(particle.rotation);
      context.fillStyle = particle.color;
      if (particle.shape === "heart") drawHeart(context, particle.size * 1.2);
      else if (particle.shape === "petal") {
        context.beginPath();
        context.ellipse(0, 0, particle.size * 0.45, particle.size * 0.8, 0, 0, Math.PI * 2);
        context.fill();
      } else if (particle.shape === "ribbon") context.fillRect(-particle.size / 2, -particle.size / 5, particle.size, particle.size / 2.5);
      else {
        context.beginPath();
        context.arc(0, 0, particle.size / 3, 0, Math.PI * 2);
        context.fill();
      }
      context.restore();
    }
    if (elapsed < duration) requestAnimationFrame(step);
    else canvas.remove();
  };
  requestAnimationFrame(step);
}
