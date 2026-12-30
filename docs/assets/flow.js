// The home page's backdrop: faint streamlines of a smooth, random 2-D flow,
// like a phase portrait, filling the area behind the hero. The text and the
// photo sit on the page's own colour with a feathered edge (extra.css), so
// the lines pass beneath them and never cross the text.
//
// The lines grow from their seeds once, over about three seconds, then stay
// still, so nothing keeps moving (WCAG 2.2.2 needs no pause button); with
// reduced motion they appear at once. Each frame draws only what has grown
// since the last. A new flow on every visit. Nothing is loaded or stored.
// Without JavaScript there is simply no backdrop.
(() => {
  const main = document.querySelector(".md-main");
  if (!main || !document.querySelector(".fc-intro")) return;

  const canvas = document.createElement("canvas");
  canvas.className = "fc-flow";
  canvas.setAttribute("aria-hidden", "true");
  main.prepend(canvas);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const DURATION = 2800; // ms for the lines to grow
  const STEP = 2; // integration step, CSS px
  const MAX_STEPS = 1500; // most steps each way from a seed
  const MIN_STEPS = 12; // shorter lines are dropped
  const SPREAD = 0.55; // strength of the sources and sinks against the swirl

  let width = 0;
  let height = 0;
  let lines = [];
  let frame = 0;
  let generation = 0; // which build is the latest

  // A smooth random field: a few long waves at random angles, longer waves
  // stronger. The flow is the curl of one such field (swirl) plus the
  // gradient of another (sources and sinks), so its streamlines spiral in and
  // out of fixed points, as in a phase portrait.
  function waves(scale) {
    return Array.from({ length: 6 }, (_, i) => {
      const angle = Math.random() * Math.PI;
      const k = (2 * Math.PI) / (260 + Math.random() * 640);
      return {
        kx: k * Math.cos(angle),
        ky: k * Math.sin(angle),
        phase: Math.random() * 2 * Math.PI,
        amplitude: scale / (1 + i * 0.6),
      };
    });
  }

  // Find the lines for the current size: true when done, false when a newer
  // build took over.
  async function build() {
    const swirl = waves(1);
    const spread = waves(SPREAD);
    const sep = Math.min(20, Math.max(13, width / 80)); // space between lines
    const near = sep * 0.55; // how close a line may come to another

    // The flow's direction at a point (unit length), or null where it's
    // still: the curl of the swirl plus the gradient of the spread, exactly,
    // from the waves' derivatives.
    const direction = (x, y) => {
      let u = 0;
      let v = 0;
      for (const w of swirl) {
        const c = w.amplitude * Math.cos(w.kx * x + w.ky * y + w.phase);
        u += c * w.ky;
        v -= c * w.kx;
      }
      for (const w of spread) {
        const c = w.amplitude * Math.cos(w.kx * x + w.ky * y + w.phase);
        u += c * w.kx;
        v += c * w.ky;
      }
      const speed = Math.hypot(u, v);
      return speed < 1e-9 ? null : [u / speed, v / speed];
    };

    // Points already placed, in cells one line-spacing wide, to keep lines
    // apart: from each other, and from their own earlier turns.
    const columns = Math.ceil(width / sep) + 1;
    const cell = (x, y) => Math.floor(y / sep) * columns + Math.floor(x / sep);
    const add = (grid, x, y, n) => {
      const key = cell(x, y);
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push([x, y, n]);
    };
    const clear = (grid, x, y, gap, n = Infinity, lag = 0) => {
      const cx = Math.floor(x / sep);
      const cy = Math.floor(y / sep);
      for (let i = cx - 1; i <= cx + 1; i++) {
        for (let j = cy - 1; j <= cy + 1; j++) {
          for (const [px, py, m] of grid.get(j * columns + i) || []) {
            if (n - m > lag && (px - x) ** 2 + (py - y) ** 2 < gap * gap) return false;
          }
        }
      }
      return true;
    };
    const placed = new Map();

    // Follow the flow from a seed one way (sign 1 or -1), by fourth-order
    // Runge-Kutta, until the line leaves the canvas, meets another line,
    // stalls, comes back round to its seed, or (spiralling into a point)
    // comes too close to its own earlier turns. `other` is the line's other
    // half, already traced from the same seed the other way.
    const trace = (x0, y0, sign, other = []) => {
      const points = [];
      const own = new Map();
      const lag = Math.ceil((near * 4) / STEP); // steps before a point counts as an earlier turn
      for (let i = 0; i < other.length; i += 2) add(own, other[i], other[i + 1], -(i / 2 + 1));
      const h = sign * STEP;
      let x = x0;
      let y = y0;
      for (let n = 0; n < MAX_STEPS; n++) {
        const k1 = direction(x, y);
        if (!k1) break;
        const k2 = direction(x + (h * k1[0]) / 2, y + (h * k1[1]) / 2);
        if (!k2) break;
        const k3 = direction(x + (h * k2[0]) / 2, y + (h * k2[1]) / 2);
        if (!k3) break;
        const k4 = direction(x + h * k3[0], y + h * k3[1]);
        if (!k4) break;
        x += (h * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0])) / 6;
        y += (h * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1])) / 6;
        if (x < 0 || y < 0 || x > width || y > height || !clear(placed, x, y, near)) break;
        if (n > 20 && (x - x0) ** 2 + (y - y0) ** 2 < (STEP * 2) ** 2) {
          points.closed = true;
          break;
        }
        if (!clear(own, x, y, near, n, lag)) break;
        add(own, x, y, n);
        points.push(x, y);
      }
      return points;
    };

    // Seeds on a jittered grid, in random order; a line starts from each seed
    // that is clear of the lines already placed.
    const seeds = [];
    for (let x = sep / 2; x < width; x += sep * 1.4) {
      for (let y = sep / 2; y < height; y += sep * 1.4) {
        seeds.push([x + (Math.random() - 0.5) * sep, y + (Math.random() - 0.5) * sep]);
      }
    }
    for (let i = seeds.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [seeds[i], seeds[j]] = [seeds[j], seeds[i]];
    }

    // The work comes in slices of a few milliseconds, so the page never stops
    // responding while it's done. A newer build (after a resize) stops this
    // one.
    const mine = ++generation;
    const found = [];
    let slice = performance.now();
    for (const [x, y] of seeds) {
      if (performance.now() - slice > 8) {
        await new Promise((resolve) => setTimeout(resolve));
        if (mine !== generation) return false;
        slice = performance.now();
      }
      if (!clear(placed, x, y, sep)) continue;
      const forward = trace(x, y, 1);
      const backward = forward.closed ? [] : trace(x, y, -1, forward);
      if ((forward.length + backward.length) / 2 < MIN_STEPS) continue;
      // The line runs from the far end of its backward half to the far end of
      // its forward half; it grows outwards from the seed.
      const points = new Float32Array(backward.length + 2 + forward.length);
      for (let i = 0; i < backward.length; i += 2) {
        points[backward.length - 2 - i] = backward[i];
        points[backward.length - 1 - i] = backward[i + 1];
      }
      points.set([x, y], backward.length);
      points.set(forward, backward.length + 2);
      for (let i = 0; i < points.length; i += 2) add(placed, points[i], points[i + 1], 0);
      const seed = backward.length / 2;
      found.push({
        points,
        seed,
        delay: Math.random() * 0.3, // share of the growth before it starts
        width: 0.75 + Math.random() * 0.5,
        accent: Math.random() < 0.08,
        from: seed, // the part drawn so far, by point
        to: seed,
      });
    }
    if (mine !== generation) return false;
    lines = found;
    return true;
  }

  function colours() {
    const styles = getComputedStyle(document.body);
    return {
      main: styles.getPropertyValue("--md-typeset-a-color").trim() || "#2f5d46",
      accent: styles.getPropertyValue("--md-accent-fg-color").trim() || "#8a5524",
    };
  }

  // Stroke points a to b of a line.
  function stroke(line, a, b, colour) {
    ctx.strokeStyle = colour;
    ctx.lineWidth = line.width;
    ctx.beginPath();
    ctx.moveTo(line.points[a * 2], line.points[a * 2 + 1]);
    for (let i = a + 1; i <= b; i++) ctx.lineTo(line.points[i * 2], line.points[i * 2 + 1]);
    ctx.stroke();
  }

  // Draw what each line has grown by since the last frame, up to `progress`
  // (0 to 1) of its length. The lines are opaque and never cross, so pieces
  // drawn in different frames join seamlessly; the canvas's opacity (in
  // extra.css) makes them faint.
  function grow(progress, palette) {
    for (const line of lines) {
      const t = Math.min(1, Math.max(0, (progress - line.delay) / (1 - line.delay)));
      if (t <= 0) continue;
      const grown = 1 - (1 - t) ** 3; // ease out
      const last = line.points.length / 2 - 1;
      const from = Math.floor(line.seed - grown * line.seed);
      const to = Math.ceil(line.seed + grown * (last - line.seed));
      const colour = line.accent ? palette.accent : palette.main;
      if (from < line.from) stroke(line, from, line.from, colour);
      if (to > line.to) stroke(line, line.to, to, colour);
      line.from = Math.min(from, line.from);
      line.to = Math.max(to, line.to);
    }
  }

  // Draw every line in full, from scratch.
  function drawAll() {
    cancelAnimationFrame(frame);
    clearCanvas();
    for (const line of lines) {
      line.from = line.seed;
      line.to = line.seed;
    }
    grow(1, colours());
  }

  function clearCanvas() {
    const ratio = window.devicePixelRatio || 1;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
  }

  // Take the area's size, for the lines to fill.
  function measure() {
    const rect = main.getBoundingClientRect();
    width = rect.width;
    height = rect.height;
  }

  // Size the canvas to match (which also clears it).
  function resize() {
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }

  function animate() {
    if (reduce.matches) {
      drawAll();
      return;
    }
    clearCanvas();
    const palette = colours();
    const start = performance.now();
    const tick = (now) => {
      const progress = Math.min(1, (now - start) / DURATION);
      grow(progress, palette);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  }

  // Start once the fonts have loaded, so the page's size is final.
  document.fonts.ready.then(async () => {
    measure();
    if (!(await build())) return;
    resize();
    animate();

    // A new size (rotating a phone, resizing a window) gets a new flow, drawn
    // at once rather than grown again.
    let timer = 0;
    let last = `${width}x${height}`;
    new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const rect = main.getBoundingClientRect();
        if (`${rect.width}x${rect.height}` === last) return;
        cancelAnimationFrame(frame);
        measure();
        last = `${width}x${height}`;
        if (!(await build())) return;
        resize();
        drawAll();
      }, 150);
    }).observe(main);

    // Switching between light and dark mode recolours the lines.
    new MutationObserver(drawAll).observe(document.body, {
      attributes: true,
      attributeFilter: ["data-md-color-scheme"],
    });
  });
})();
