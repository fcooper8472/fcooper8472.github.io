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
  const GRID = 6; // spacing of the points the flow is worked out at, CSS px
  const PAD = 2; // grid points beyond each edge, for steps that look past it
  const SLICE = 8; // ms of work at a time while finding the lines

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
  // build took over. The work comes in slices of a few milliseconds, each a
  // task of its own, so the page never stops responding while it's done.
  async function build() {
    const mine = ++generation;
    let slice = 0;
    const due = () => performance.now() - slice > SLICE;
    const pause = async () => {
      await new Promise((resolve) => setTimeout(resolve));
      slice = performance.now();
      return mine === generation;
    };
    if (!(await pause())) return false;

    const swirl = waves(1);
    const spread = waves(SPREAD);
    const sep = Math.min(20, Math.max(13, width / 80)); // space between lines
    const near = sep * 0.55; // how close a line may come to another

    // The flow (u, v) at the points of a fine grid: the curl of the swirl
    // plus the gradient of the spread, exactly, from the waves' derivatives.
    // Each wave's cosine splits into a part along x and a part along y,
    // cos(a + b) = cos a cos b - sin a sin b, so the cosines are needed only
    // once per column and once per row.
    const gw = Math.ceil(width / GRID) + 2 * PAD;
    const gh = Math.ceil(height / GRID) + 2 * PAD;
    const fu = new Float32Array(gw * gh);
    const fv = new Float32Array(gw * gh);
    const cx = new Float64Array(gw);
    const sx = new Float64Array(gw);
    const cy = new Float64Array(gh);
    const sy = new Float64Array(gh);
    for (const [list, curl] of [[swirl, true], [spread, false]]) {
      for (const w of list) {
        for (let i = 0; i < gw; i++) {
          cx[i] = Math.cos(w.kx * (i - PAD) * GRID);
          sx[i] = Math.sin(w.kx * (i - PAD) * GRID);
        }
        for (let j = 0; j < gh; j++) {
          cy[j] = w.amplitude * Math.cos(w.ky * (j - PAD) * GRID + w.phase);
          sy[j] = w.amplitude * Math.sin(w.ky * (j - PAD) * GRID + w.phase);
        }
        // The swirl turns the wave's slope a quarter turn; the spread
        // follows it.
        const au = curl ? w.ky : w.kx;
        const av = curl ? -w.kx : w.ky;
        for (let j = 0; j < gh; j++) {
          const row = j * gw;
          for (let i = 0; i < gw; i++) {
            const c = cx[i] * cy[j] - sx[i] * sy[j];
            fu[row + i] += c * au;
            fv[row + i] += c * av;
          }
        }
        if (due() && !(await pause())) return false;
      }
    }

    // The flow's direction at a point, unit length, into du and dv,
    // interpolated between the grid's points; false where it's still.
    let du = 0;
    let dv = 0;
    const direction = (x, y) => {
      const gx = Math.min(gw - 1.001, Math.max(0, x / GRID + PAD));
      const gy = Math.min(gh - 1.001, Math.max(0, y / GRID + PAD));
      const i = gx | 0;
      const j = gy | 0;
      const tx = gx - i;
      const ty = gy - j;
      const k = j * gw + i;
      const u = (fu[k] * (1 - tx) + fu[k + 1] * tx) * (1 - ty) + (fu[k + gw] * (1 - tx) + fu[k + gw + 1] * tx) * ty;
      const v = (fv[k] * (1 - tx) + fv[k + 1] * tx) * (1 - ty) + (fv[k + gw] * (1 - tx) + fv[k + gw + 1] * tx) * ty;
      const speed = Math.sqrt(u * u + v * v);
      if (speed < 1e-9) return false;
      du = u / speed;
      dv = v / speed;
      return true;
    };

    // Points already placed, in cells one line-spacing wide, to keep lines
    // apart: from each other (placed, as x, y pairs), and from their own
    // earlier turns (own, as x, y, step triples, for the line being traced;
    // a cell whose stamp isn't the current trace's counts as empty).
    const columns = Math.ceil(width / sep) + 1;
    const rows = Math.ceil(height / sep) + 1;
    const cell = (x, y) => Math.floor(y / sep) * columns + Math.floor(x / sep);
    const placed = Array.from({ length: columns * rows }, () => []);
    const own = Array.from({ length: columns * rows }, () => []);
    const stamp = new Int32Array(columns * rows);
    let current = 0;
    const addOwn = (x, y, n) => {
      const key = cell(x, y);
      if (stamp[key] !== current) {
        stamp[key] = current;
        own[key].length = 0;
      }
      own[key].push(x, y, n);
    };
    const clearOfPlaced = (x, y, gap) => {
      const ci = Math.floor(x / sep);
      const cj = Math.floor(y / sep);
      for (let j = Math.max(0, cj - 1); j <= Math.min(rows - 1, cj + 1); j++) {
        for (let i = Math.max(0, ci - 1); i <= Math.min(columns - 1, ci + 1); i++) {
          const points = placed[j * columns + i];
          for (let p = 0; p < points.length; p += 2) {
            const dx = points[p] - x;
            const dy = points[p + 1] - y;
            if (dx * dx + dy * dy < gap * gap) return false;
          }
        }
      }
      return true;
    };
    // Whether a point is clear of the line's own points from more than
    // `lag` steps before step n.
    const clearOfOwn = (x, y, n, lag) => {
      const ci = Math.floor(x / sep);
      const cj = Math.floor(y / sep);
      for (let j = Math.max(0, cj - 1); j <= Math.min(rows - 1, cj + 1); j++) {
        for (let i = Math.max(0, ci - 1); i <= Math.min(columns - 1, ci + 1); i++) {
          const key = j * columns + i;
          if (stamp[key] !== current) continue;
          const points = own[key];
          for (let p = 0; p < points.length; p += 3) {
            const dx = points[p] - x;
            const dy = points[p + 1] - y;
            if (n - points[p + 2] > lag && dx * dx + dy * dy < near * near) return false;
          }
        }
      }
      return true;
    };

    // Follow the flow from a seed one way (sign 1 or -1), by fourth-order
    // Runge-Kutta, until the line leaves the canvas, meets another line,
    // stalls, comes back round to its seed, or (spiralling into a point)
    // comes too close to its own earlier turns. `other` is the line's other
    // half, already traced from the same seed the other way.
    const lag = Math.ceil((near * 4) / STEP); // steps before a point counts as an earlier turn
    const trace = (x0, y0, sign, other = []) => {
      const points = [];
      current++;
      for (let i = 0; i < other.length; i += 2) addOwn(other[i], other[i + 1], -(i / 2 + 1));
      const h = sign * STEP;
      let x = x0;
      let y = y0;
      for (let n = 0; n < MAX_STEPS; n++) {
        if (!direction(x, y)) break;
        const u1 = du;
        const v1 = dv;
        if (!direction(x + (h * u1) / 2, y + (h * v1) / 2)) break;
        const u2 = du;
        const v2 = dv;
        if (!direction(x + (h * u2) / 2, y + (h * v2) / 2)) break;
        const u3 = du;
        const v3 = dv;
        if (!direction(x + h * u3, y + h * v3)) break;
        x += (h * (u1 + 2 * u2 + 2 * u3 + du)) / 6;
        y += (h * (v1 + 2 * v2 + 2 * v3 + dv)) / 6;
        if (x < 0 || y < 0 || x > width || y > height || !clearOfPlaced(x, y, near)) break;
        if (n > 20 && (x - x0) ** 2 + (y - y0) ** 2 < (STEP * 2) ** 2) {
          points.closed = true;
          break;
        }
        if (!clearOfOwn(x, y, n, lag)) break;
        addOwn(x, y, n);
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

    const found = [];
    for (const [x, y] of seeds) {
      if (due() && !(await pause())) return false;
      if (!clearOfPlaced(x, y, sep)) continue;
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
      for (let i = 0; i < points.length; i += 2) placed[cell(points[i], points[i + 1])].push(points[i], points[i + 1]);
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

  // Canvas pixels per CSS pixel: the screen's, up to 2. Sharper makes no
  // visible difference to lines this faint, and would give a 3x phone more
  // than twice the pixels to draw and keep.
  function ratio() {
    return Math.min(2, window.devicePixelRatio || 1);
  }

  function clearCanvas() {
    ctx.setTransform(ratio(), 0, 0, ratio(), 0, 0);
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
    canvas.width = Math.round(width * ratio());
    canvas.height = Math.round(height * ratio());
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
