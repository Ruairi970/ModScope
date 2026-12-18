function network(s) {
  modal(
    "Dependency and overlap map",
    row(
      input("lookup", "Highlight a mod"),
      select(
        "edge",
        [
          "Order & dependencies",
          "High findings",
          "Moderate findings",
          "All findings",
        ],
        0,
      ),
    ) +
      '<p>Scroll to zoom, drag to pan. Select a node to trace prerequisites and successors. Arrows point toward the later mod. Red nodes participate in cycles. Up to 2,000 links shown.</p><canvas width="860" height="470"></canvas>',
  );
  const canvas = $("canvas"),
    ctx = canvas.getContext("2d"),
    n = s.mods.length;
  let zoom = 1,
    tx = 12,
    ty = 15,
    drag,
    focus = -1;
  let positions = s.mods.map((m, i) => [(i % 4) * 210, Math.floor(i / 4) * 64]),
    next = positions.map(() => []),
    prev = positions.map(() => []);
  for (let { from, to } of s.order.edges) {
    next[from].push(to);
    prev[to].push(from);
  }
  function reach(a, k) {
    let result = new Set(a[k]);
    for (let i of result) for (let x of a[i]) result.add(x);
    return result;
  }
  let cycles = positions.map((_, i) => reach(next, i).has(i));
  function draw() {
    ctx.setTransform(zoom, 0, 0, zoom, tx, ty);
    ctx.fillStyle = "#0e151b";
    ctx.fillRect(-tx / zoom, -ty / zoom, 860 / zoom, 470 / zoom);
    let mode = +$("#edge").value,
      edges = s.order.edges;
    if (mode) {
      edges = [];
      for (let f of s.findings) {
        if (mode !== 3 && f.severity !== ["", "High", "Moderate"][mode])
          continue;
        for (let x of f.ids.slice(1)) edges.push({ from: f.ids[0], to: x });
        if (edges.length > 2000) break;
      }
    }
    let chain =
      focus < 0
        ? null
        : new Set([focus, ...reach(next, focus), ...reach(prev, focus)]);
    if (chain && mode)
      for (let { from, to } of edges)
        if (from === focus || to === focus) {
          chain.add(from);
          chain.add(to);
        }
    for (let { from, to } of edges.slice(0, 2000)) {
      let [x, y] = positions[from],
        [u, v] = positions[to];
      ctx.strokeStyle =
        chain && chain.has(from) && chain.has(to)
          ? "#71e7ce"
          : mode
            ? "#bc8756"
            : "#547b99";
      ctx.beginPath();
      ctx.moveTo(x + 172, y + 17);
      ctx.bezierCurveTo(x + 220, y + 60, u - 55, v + 60, u, v + 17);
      if (!mode) {
        ctx.lineTo(u - 9, v + 19);
        ctx.moveTo(u, v + 17);
        ctx.lineTo(u - 3, v + 26);
      }
      ctx.stroke();
    }
    positions.forEach(([x, y], i) => {
      ctx.fillStyle = cycles[i]
        ? "#822e41"
        : focus === i
          ? "#136f6b"
          : chain?.has(i)
            ? "#254957"
            : "#24303d";
      ctx.fillRect(x, y, 172, 34);
      ctx.fillStyle = "#eef6ff";
      ctx.font = "13px sans-serif";
      ctx.fillText(s.mods[i].name, x + 8, y + 22, 155);
    });
  }
  function point(e) {
    let r = canvas.getBoundingClientRect();
    return [
      ((e.clientX - r.left) * 860) / r.width,
      ((e.clientY - r.top) * 470) / r.height,
    ];
  }
  canvas.onwheel = (e) => {
    e.preventDefault();
    let [x, y] = point(e),
      z = Math.max(0.15, Math.min(4, zoom * Math.exp(-e.deltaY * 0.0015)));
    tx = x - ((x - tx) * z) / zoom;
    ty = y - ((y - ty) * z) / zoom;
    zoom = z;
    draw();
  };
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    drag = [...point(e), tx, ty];
  };
  canvas.onpointermove = (e) => {
    if (!drag) return;
    let [x, y] = point(e);
    tx = drag[2] + x - drag[0];
    ty = drag[3] + y - drag[1];
    draw();
  };
  canvas.onpointerup = (e) => {
    let [x, y] = point(e);
    if (drag && Math.hypot(x - drag[0], y - drag[1]) < 3)
      focus = positions.findIndex(
        ([a, b]) =>
          (x - tx) / zoom >= a &&
          (x - tx) / zoom < a + 172 &&
          (y - ty) / zoom >= b &&
          (y - ty) / zoom < b + 34,
      );
    drag = null;
    draw();
  };
  $("#lookup").oninput = (e) => {
    let t = e.target.value.toLowerCase();
    focus = t
      ? s.mods.findIndex((m) => m.alias.some((x) => x.includes(t)))
      : -1;
    if (focus >= 0) {
      tx = 340 - positions[focus][0] * zoom;
      ty = 220 - positions[focus][1] * zoom;
    }
    draw();
  };
  $("#edge").onchange = draw;
  draw();
}
