(function () {
  const state = {
    raf: 0,
    data: null,
    bounds: null,
    expression: "",
    type: "",
    mode: "",
    complete: false,
    resetOverlay: null,
    resetRequested: false
  };
  const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const plotPadding = 40;

  function getCanvasSize(canvas) {
    const parentWidth = canvas.parentElement && canvas.parentElement.clientWidth;
    return {
      width: Math.max((parentWidth || window.innerWidth || 320) - 28, 200),
      height: 250,
      ratio: window.devicePixelRatio || 1
    };
  }

  function getBounds() {
    return {
      minX: plotMinX,
      maxX: plotMaxX,
      minY: plotMinY,
      maxY: plotMaxY
    };
  }

  function boundsEqual(a, b) {
    if (!a || !b) return false;
    const toleranceX = Math.max(Math.abs(a.maxX - a.minX) * 0.01, 1e-8);
    const toleranceY = Math.max(Math.abs(a.maxY - a.minY) * 0.01, 1e-8);
    return Math.abs(a.minX - b.minX) <= toleranceX &&
      Math.abs(a.maxX - b.maxX) <= toleranceX &&
      Math.abs(a.minY - b.minY) <= toleranceY &&
      Math.abs(a.maxY - b.maxY) <= toleranceY;
  }

  function sampleFunction(expression, minX, maxX) {
    const points = [];
    for (let index = 0; index <= 400; index++) {
      const x = minX + (maxX - minX) * index / 400;
      try {
        const y = safeMathEval(expression, { x });
        points.push({ x, y: Number.isFinite(y) ? y : null });
      } catch (error) {
        points.push({ x, y: null });
        if (index === 0) {
          setDebugInfo("Error en x=" + x + ": " + (error.message || error));
        }
      }
    }
    return points;
  }

  function fitFunctionY(points) {
    const values = points.filter(point => point.y !== null).map(point => point.y).sort((a, b) => a - b);
    if (!values.length) return;
    const low = Math.floor(values.length * 0.02);
    const high = Math.ceil(values.length * 0.98);
    let minY = values[low];
    let maxY = values[high - 1];
    const range = maxY - minY || 1;
    minY -= range * 0.12;
    maxY += range * 0.12;
    plotMinY = minY;
    plotMaxY = maxY;
  }

  function sampleEquation(expression, preserveView) {
    const sides = expression.split("=");
    if (sides.length !== 2) return null;
    const wrapNegative = value => /^-\d+(\.\d+)?$/.test(value) ? "(" + value + ")" : value;
    const leftExpression = wrapNegative(sides[0].trim());
    const rightExpression = wrapNegative(sides[1].trim());
    const left = [];
    const right = [];
    for (let index = 0; index <= 400; index++) {
      const x = parseFloat((plotMinX + (plotMaxX - plotMinX) * index / 400).toPrecision(10));
      try {
        const leftY = safeMathEval(leftExpression, { x });
        const rightY = safeMathEval(rightExpression, { x });
        left.push({ x, y: Number.isFinite(leftY) ? leftY : null });
        right.push({ x, y: Number.isFinite(rightY) ? rightY : null });
      } catch (error) {
        left.push({ x, y: null });
        right.push({ x, y: null });
        if (index === 0) {
          setDebugInfo("Error eq x=" + x + ": " + (error.message || error));
        }
      }
    }
    if (!preserveView) {
      const values = left.concat(right).filter(point => point.y !== null).map(point => point.y);
      if (values.length) {
        let minY;
        let maxY;
        if (values.length > 10) {
          values.sort((a, b) => a - b);
          minY = values[Math.floor(values.length * 0.05)];
          maxY = values[Math.ceil(values.length * 0.95) - 1];
        } else {
          minY = Math.min(...values);
          maxY = Math.max(...values);
        }
        const range = maxY - minY || 1;
        plotMinY = minY - range * 0.1;
        plotMaxY = maxY + range * 0.1;
      }
    }
    let intersection = null;
    for (let index = 0; index < 400; index++) {
      const a = left[index];
      const b = left[index + 1];
      const c = right[index];
      const d = right[index + 1];
      if (a.y === null || b.y === null || c.y === null || d.y === null) continue;
      const denominator = b.y - a.y - (d.y - c.y);
      if ((a.y - c.y) * (b.y - d.y) <= 0 && Math.abs(denominator) >= 1e-12) {
        const progress = (c.y - a.y) / denominator;
        intersection = {
          index: index + 1,
          x: a.x + progress * (b.x - a.x),
          y: a.y + progress * (b.y - a.y)
        };
        break;
      }
    }
    return { series: [left, right], intersection, labels: sides.map(side => side.trim()) };
  }

  function niceStep(range, targetCount) {
    const raw = Math.max(Math.abs(range) / targetCount, Number.MIN_VALUE);
    const magnitude = Math.pow(10, Math.floor(Math.log10(raw)));
    const normalized = raw / magnitude;
    return (normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10) * magnitude;
  }

  function formatTick(value) {
    return parseFloat(value.toPrecision(3)).toString();
  }

  function drawBase(ctx, width, height, bounds) {
    const left = plotPadding;
    const right = width - plotPadding;
    const top = plotPadding;
    const bottom = height - plotPadding;
    const plotWidth = right - left;
    const plotHeight = bottom - top;
    const mapX = x => left + (x - bounds.minX) / (bounds.maxX - bounds.minX) * plotWidth;
    const mapY = y => bottom - (y - bounds.minY) / (bounds.maxY - bounds.minY) * plotHeight;
    const xStep = niceStep(bounds.maxX - bounds.minX, Math.max(2, Math.floor(plotWidth / 54)));
    const yStep = niceStep(bounds.maxY - bounds.minY, Math.max(2, Math.floor(plotHeight / 34)));
    const xAxis = bounds.minY <= 0 && bounds.maxY >= 0 ? mapY(0) : bottom;
    const yAxis = bounds.minX <= 0 && bounds.maxX >= 0 ? mapX(0) : left;

    ctx.fillStyle = "#050812";
    ctx.fillRect(0, 0, width, height);
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(148,163,199,0.09)";
    const xMinor = xStep / 2;
    const yMinor = yStep / 2;
    for (let x = Math.ceil(bounds.minX / xMinor) * xMinor; x <= bounds.maxX; x += xMinor) {
      const px = mapX(x);
      ctx.beginPath();
      ctx.moveTo(px, top);
      ctx.lineTo(px, bottom);
      ctx.stroke();
    }
    for (let y = Math.ceil(bounds.minY / yMinor) * yMinor; y <= bounds.maxY; y += yMinor) {
      const py = mapY(y);
      ctx.beginPath();
      ctx.moveTo(left, py);
      ctx.lineTo(right, py);
      ctx.stroke();
    }
    ctx.strokeStyle = "rgba(148,163,199,0.17)";
    for (let x = Math.ceil(bounds.minX / xStep) * xStep; x <= bounds.maxX; x += xStep) {
      const px = mapX(x);
      ctx.beginPath();
      ctx.moveTo(px, top);
      ctx.lineTo(px, bottom);
      ctx.stroke();
    }
    for (let y = Math.ceil(bounds.minY / yStep) * yStep; y <= bounds.maxY; y += yStep) {
      const py = mapY(y);
      ctx.beginPath();
      ctx.moveTo(left, py);
      ctx.lineTo(right, py);
      ctx.stroke();
    }
    ctx.strokeStyle = "rgba(148,163,199,0.55)";
    ctx.lineWidth = 1.25;
    if (bounds.minY <= 0 && bounds.maxY >= 0) {
      ctx.beginPath();
      ctx.moveTo(left, xAxis);
      ctx.lineTo(right, xAxis);
      ctx.stroke();
    }
    if (bounds.minX <= 0 && bounds.maxX >= 0) {
      ctx.beginPath();
      ctx.moveTo(yAxis, top);
      ctx.lineTo(yAxis, bottom);
      ctx.stroke();
    }

    ctx.fillStyle = "#94A3C7";
    ctx.font = "10px 'JetBrains Mono', monospace";
    ctx.textBaseline = "top";
    ctx.textAlign = "center";
    for (let x = Math.ceil(bounds.minX / xStep) * xStep; x <= bounds.maxX; x += xStep) {
      if (Math.abs(x) < xStep * 0.001) continue;
      const px = mapX(x);
      if (px > left + 18 && px < right - 18) {
        ctx.fillText(formatTick(x), px, Math.min(xAxis + 5, bottom - 12));
      }
    }
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let y = Math.ceil(bounds.minY / yStep) * yStep; y <= bounds.maxY; y += yStep) {
      if (Math.abs(y) < yStep * 0.001) continue;
      const py = mapY(y);
      if (py > top + 7 && py < bottom - 7) {
        ctx.fillText(formatTick(y), Math.max(yAxis - 7, left + 30), py);
      }
    }
    if (bounds.minX <= 0 && bounds.maxX >= 0 && bounds.minY <= 0 && bounds.maxY >= 0) {
      ctx.textAlign = "right";
      ctx.textBaseline = "top";
      ctx.fillText("0", yAxis - 5, xAxis + 5);
    }
    ctx.fillStyle = "#94A3C7";
    ctx.font = "bold 11px 'JetBrains Mono', monospace";
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "right";
    ctx.fillText("x", right - 1, Math.max(top + 12, xAxis - 8));
    ctx.textAlign = "left";
    ctx.fillText("y", Math.min(right - 10, yAxis + 9), top + 12);
    return { mapX, mapY, left, right, top, bottom, xAxis };
  }

  function drawSegments(ctx, points, progress, bounds, mapping, color, fill, glow) {
    const endIndex = Math.min(points.length - 1, Math.floor((points.length - 1) * progress));
    let segment = [];
    const segments = [];
    for (let index = 0; index <= endIndex; index++) {
      const point = points[index];
      if (!point || point.y === null) {
        if (segment.length) segments.push(segment);
        segment = [];
        continue;
      }
      segment.push(point);
    }
    if (segment.length) segments.push(segment);

    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (fill && bounds.minY <= 0 && bounds.maxY >= 0) {
      ctx.fillStyle = "rgba(34,211,238,0.12)";
      for (const current of segments) {
        if (current.length < 2) continue;
        ctx.beginPath();
        ctx.moveTo(mapping.mapX(current[0].x), mapping.xAxis);
        for (const point of current) ctx.lineTo(mapping.mapX(point.x), mapping.mapY(point.y));
        ctx.lineTo(mapping.mapX(current[current.length - 1].x), mapping.xAxis);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.shadowColor = color;
    ctx.shadowBlur = glow ? 5 : 0;
    for (const current of segments) {
      ctx.beginPath();
      current.forEach((point, index) => {
        const x = mapping.mapX(point.x);
        const y = mapping.mapY(point.y);
        index ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      });
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
    return { endIndex };
  }

  function drawFunctionMarkers(ctx, points, endIndex, bounds, mapping) {
    const markers = [];
    let interceptIndex = -1;
    for (let index = 0; index <= endIndex; index++) {
      const point = points[index];
      if (!point || point.y === null) continue;
      if (Math.abs(point.x) < Math.abs(points[interceptIndex] ? points[interceptIndex].x : Infinity)) {
        interceptIndex = index;
      }
      const previous = index > 0 ? points[index - 1] : null;
      if (previous && previous.y !== null && point.y !== 0 && previous.y * point.y < 0) {
        const visibleRange = Math.max(bounds.maxY - bounds.minY, 1);
        if (Math.abs(previous.y) + Math.abs(point.y) < visibleRange * 2) {
          const fraction = -previous.y / (point.y - previous.y);
          markers.push({
            x: previous.x + fraction * (point.x - previous.x),
            y: 0,
            color: "#FB923C"
          });
        }
      } else if (point.y === 0) {
        const next = points[index + 1];
        const hasNonzeroNeighbor = (previous && previous.y !== null && previous.y !== 0) ||
          (next && next.y !== null && next.y !== 0);
        if (hasNonzeroNeighbor) markers.push({ x: point.x, y: 0, color: "#FB923C" });
      }
    }
    if (interceptIndex >= 0 && bounds.minX <= 0 && bounds.maxX >= 0) {
      const intercept = points[interceptIndex];
      if (Math.abs(intercept.x) < (bounds.maxX - bounds.minX) / 400 * 1.1) {
        markers.push({ x: 0, y: intercept.y, color: "#22D3EE" });
      }
    }
    for (const marker of markers) {
      ctx.fillStyle = marker.color;
      ctx.beginPath();
      ctx.arc(mapping.mapX(marker.x), mapping.mapY(marker.y), 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function interpolatePoints(from, to, progress) {
    if (!from || from.length !== to.length) return to;
    return to.map((point, index) => {
      const previous = from[index];
      if (!previous || !point || previous.y === null || point.y === null) {
        return progress < 1 ? previous || point : point;
      }
      return {
        x: previous.x + (point.x - previous.x) * progress,
        y: previous.y + (point.y - previous.y) * progress
      };
    });
  }

  function interpolateData(from, to, progress) {
    if (Array.isArray(to)) return interpolatePoints(from, to, progress);
    return {
      series: to.series.map((series, index) => interpolatePoints(from.series[index], series, progress)),
      intersection: progress < 1 ? from.intersection : to.intersection,
      labels: to.labels
    };
  }

  function interpolateBounds(from, to, progress) {
    const result = {};
    for (const key of ["minX", "maxX", "minY", "maxY"]) {
      result[key] = from[key] + (to[key] - from[key]) * progress;
    }
    return result;
  }

  function drawFrame(canvas, data, bounds, progress, type, glow, tip) {
    const size = getCanvasSize(canvas);
    canvas.style.display = "block";
    canvas.style.width = size.width + "px";
    canvas.style.height = size.height + "px";
    if (canvas.width !== Math.round(size.width * size.ratio) ||
        canvas.height !== Math.round(size.height * size.ratio)) {
      canvas.width = Math.round(size.width * size.ratio);
      canvas.height = Math.round(size.height * size.ratio);
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(size.ratio, 0, 0, size.ratio, 0, 0);
    ctx.clearRect(0, 0, size.width, size.height);
    const mapping = drawBase(ctx, size.width, size.height, bounds);
    let lastPoint = null;
    if (type === "function") {
      const drawn = drawSegments(ctx, data, progress, bounds, mapping, "#22D3EE", true, glow);
      drawFunctionMarkers(ctx, data, drawn.endIndex, bounds, mapping);
      const current = data[drawn.endIndex];
      lastPoint = current && current.y !== null ? current : null;
    } else {
      const first = drawSegments(ctx, data.series[0], progress, bounds, mapping, "#22D3EE", false, glow);
      const second = drawSegments(ctx, data.series[1], progress, bounds, mapping, "#FB923C", false, glow);
      const labelY = 18;
      ctx.font = "9px 'JetBrains Mono', monospace";
      ctx.textAlign = "left";
      ctx.fillStyle = "#22D3EE";
      ctx.fillRect(plotPadding, labelY - 7, 11, 2);
      ctx.fillStyle = "#94A3C7";
      ctx.fillText(data.labels[0], plotPadding + 15, labelY - 3);
      ctx.fillStyle = "#FB923C";
      ctx.fillRect(plotPadding + 145, labelY - 7, 11, 2);
      ctx.fillStyle = "#94A3C7";
      ctx.fillText(data.labels[1], plotPadding + 160, labelY - 3);
      if (data.intersection && data.intersection.index <= Math.floor(400 * progress)) {
        const point = data.intersection;
        const x = mapping.mapX(point.x);
        const y = mapping.mapY(point.y);
        ctx.fillStyle = "#22D3EE";
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = "bold 10px 'JetBrains Mono', monospace";
        ctx.textAlign = "left";
        ctx.fillText("(" + point.x.toFixed(2) + ", " + point.y.toFixed(2) + ")", x + 8, y - 7);
      }
      const currentIndex = Math.max(first.endIndex, second.endIndex);
      lastPoint = data.series[0][currentIndex];
    }
    if (tip > 0 && lastPoint && lastPoint.y !== null) {
      const x = mapping.mapX(lastPoint.x);
      const y = mapping.mapY(lastPoint.y);
      ctx.save();
      ctx.globalAlpha = tip;
      ctx.shadowColor = "#22D3EE";
      ctx.shadowBlur = 8 * tip;
      ctx.fillStyle = "#22D3EE";
      ctx.beginPath();
      ctx.arc(x, y, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function cancelAnimation() {
    if (state.raf) cancelAnimationFrame(state.raf);
    state.raf = 0;
  }

  function removeResetOverlay(entry) {
    const current = state.resetOverlay;
    if (!current || (entry && entry !== current)) return;
    if (current.animation) current.animation.cancel();
    current.overlay.remove();
    if (current.changedPosition) current.parent.style.position = current.previousPosition;
    state.resetOverlay = null;
  }

  function createResetOverlay(canvas) {
    removeResetOverlay();
    const parent = canvas.parentElement;
    const parentStyle = getComputedStyle(parent);
    const previousPosition = parent.style.position;
    const changedPosition = parentStyle.position === "static";
    if (changedPosition) parent.style.position = "relative";
    const parentRect = parent.getBoundingClientRect();
    const canvasRect = canvas.getBoundingClientRect();
    const overlay = document.createElement("canvas");
    overlay.width = canvas.width;
    overlay.height = canvas.height;
    overlay.getContext("2d").drawImage(canvas, 0, 0);
    overlay.style.cssText =
      "position:absolute;left:" + (canvasRect.left - parentRect.left + parent.scrollLeft) +
      "px;top:" + (canvasRect.top - parentRect.top + parent.scrollTop) +
      "px;width:" + Math.max(0, canvasRect.width - 2) +
      "px;height:" + Math.max(0, canvasRect.height - 2) +
      "px;z-index:3;pointer-events:none;border:1px solid var(--border);border-radius:16px";
    parent.appendChild(overlay);
    const entry = { overlay, parent, previousPosition, changedPosition, animation: null };
    state.resetOverlay = entry;
    return entry;
  }

  function animateResetOverlay(entry) {
    if (!entry || typeof entry.overlay.animate !== "function") {
      removeResetOverlay(entry);
      return;
    }
    entry.animation = entry.overlay.animate([
      { opacity: 1, transform: "scale(1)" },
      { opacity: 0, transform: "scale(.985)" }
    ], { duration: 300, easing: "cubic-bezier(.22,.61,.36,1)" });
    entry.animation.onfinish = () => removeResetOverlay(entry);
  }

  window._cancelGraphVisuals = function () {
    cancelAnimation();
    removeResetOverlay();
    state.mode = "cancelled";
    state.complete = false;
  };

  function renderAnimated(canvas, expression, type, targetData, targetBounds, preserveView) {
    const oldData = state.data;
    const oldBounds = state.bounds;
    const wasComplete = state.complete;
    const sameType = state.type === type;
    cancelAnimation();
    let mode = "draw";
    let duration = 600;
    let startData = oldData;
    let startBounds = oldBounds;

    if (state.resetRequested && sameType && oldData && oldBounds &&
        (wasComplete || state.mode === "view")) {
      mode = "view";
      duration = 300;
    } else if (preserveView && sameType && oldData && oldBounds &&
        (wasComplete || state.mode === "view")) {
      mode = "view";
      duration = state.resetRequested ? 300 : 65;
    } else if (wasComplete && sameType && oldData && boundsEqual(oldBounds, targetBounds)) {
      mode = "morph";
      duration = 400;
    }
    if (reducedMotion()) {
      mode = "direct";
      duration = 0;
    }
    state.expression = expression;
    state.type = type;
    state.mode = mode;
    state.complete = false;

    const drawAt = (progress, timestamp) => {
      const eased = 1 - Math.pow(1 - progress, 3);
      let currentData = targetData;
      let currentBounds = targetBounds;
      if (mode === "view" || mode === "morph") {
        currentData = interpolateData(startData, targetData, eased);
        currentBounds = interpolateBounds(startBounds, targetBounds, eased);
      }
      drawFrame(canvas, currentData, currentBounds, mode === "draw" ? eased : 1,
        type, progress < 1, mode === "draw" && progress < 1 ? 1 : 0);
      state.data = currentData;
      state.bounds = currentBounds;
      if (progress >= 1) {
        state.data = targetData;
        state.bounds = targetBounds;
        state.complete = true;
        state.mode = "complete";
        const showTip = mode === "draw" && !reducedMotion();
        drawFrame(canvas, targetData, targetBounds, 1, type, false, showTip ? 1 : 0);
        if (!showTip) {
          state.raf = 0;
          return;
        }
        let fadeStart = null;
        const fadeTip = timestamp => {
          if (fadeStart === null) fadeStart = timestamp;
          const opacity = Math.max(0, 1 - (timestamp - fadeStart) / 150);
          drawFrame(canvas, targetData, targetBounds, 1, type, false, opacity);
          if (opacity > 0) {
            state.raf = requestAnimationFrame(fadeTip);
          } else {
            state.raf = 0;
          }
        };
        state.raf = requestAnimationFrame(fadeTip);
        return;
      }
      state.raf = requestAnimationFrame(nextFrame);
    };

    let startTime = null;
    function nextFrame(timestamp) {
      if (startTime === null) startTime = timestamp;
      const progress = Math.min(1, (timestamp - startTime) / duration);
      drawAt(progress, timestamp);
    }
    if (!duration) {
      drawAt(1, 0);
    } else {
      drawAt(0, 0);
      state.raf = requestAnimationFrame(nextFrame);
    }
  }

  window.genPlotFunc = function (expression, preserveView) {
    const canvas = document.getElementById("chart-canvas-general");
    if (!canvas) return;
    removeResetOverlay();
    const points = sampleFunction(expression, plotMinX, plotMaxX);
    if (!preserveView) fitFunctionY(points);
    const bounds = getBounds();
    currentPlotExpr = expression;
    currentPlotType = "function";
    renderAnimated(canvas, expression, "function", points, bounds, Boolean(preserveView));
    setupCanvasInteractivity(canvas, expression);
    document.getElementById("graph-controls").style.display = "flex";
  };

  window.genPlotEquation = function (expression, preserveView) {
    const canvas = document.getElementById("chart-canvas-general");
    if (!canvas) return;
    removeResetOverlay();
    const data = sampleEquation(expression, Boolean(preserveView));
    if (!data) return;
    const bounds = getBounds();
    currentPlotExpr = expression;
    currentPlotType = "equation";
    renderAnimated(canvas, expression, "equation", data, bounds, Boolean(preserveView));
    setupCanvasInteractivity(canvas, expression);
    document.getElementById("graph-controls").style.display = "flex";
  };

  const originalResetGraphView = window.resetGraphView;
  window.resetGraphView = function () {
    const canvas = document.getElementById("chart-canvas-general");
    if (!canvas || canvas.style.display === "none") {
      return originalResetGraphView();
    }
    removeResetOverlay();
    if (currentPlotType !== "function" && currentPlotType !== "equation") {
      if (reducedMotion()) return originalResetGraphView();
      const overlay = createResetOverlay(canvas);
      const result = originalResetGraphView();
      animateResetOverlay(overlay);
      return result;
    }
    const expression = currentPlotExpr;
    plotMinX = -10;
    plotMaxX = 10;
    plotMinY = -10;
    plotMaxY = 10;
    state.resetRequested = true;
    if (currentPlotType === "equation") {
      window.genPlotEquation(expression, false);
    } else {
      window.genPlotFunc(expression, false);
    }
    state.resetRequested = false;
  };
})();

(function () {
  const motionCurve = "cubic-bezier(.22,.61,.36,1)";
  const trailColors = {
    red: "#f87171",
    cyan: "#22d3ee",
    orange: "#fb923c"
  };
  const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let resultAnimation = null;
  const installedVisuals = new WeakSet();
  const trackedVisuals = new WeakSet();
  const animatedCanvases = new WeakSet();
  window._visualAnimatedCanvases = animatedCanvases;

  function enhanceResultDisplay() {
    const result = document.getElementById("gen-result");
    if (!result) return;
    const canvas = document.getElementById("chart-canvas-general");
    if (canvas && canvas.style.display !== "none" &&
        (currentPlotType === "function" || currentPlotType === "equation")) {
      const text = result.textContent.trim();
      if (text === "f(x) graficada" || text === "Ecuación graficada") {
        const expression = document.getElementById("gen-expr").textContent.trim();
        if (expression) result.textContent = expression;
      }
    }
    const text = result.textContent.trim();
    if (text === result.dataset.visualText) return;
    result.dataset.visualText = text;
    const numeric = /^[+-]?\d+(?:\.\d+)?$/.test(text);
    if (numeric && text.length <= 4) {
      result.style.fontSize = window.innerWidth <= 480 ? "40px" : "48px";
    } else {
      const length = text.length;
      const size = length > 14 ? 18 : length > 11 ? 22 : length > 9 ? 26 : length > 7 ? 30 : 44;
      result.style.fontSize = size + "px";
    }
    if (resultAnimation) resultAnimation.cancel();
    resultAnimation = null;
    if (!reducedMotion() && typeof result.animate === "function") {
      resultAnimation = result.animate([
        { opacity: 0, transform: "translateY(6px)" },
        { opacity: 1, transform: "translateY(0)" }
      ], { duration: 220, easing: motionCurve });
    }
  }

  const resultNode = document.getElementById("gen-result");
  if (resultNode) {
    new MutationObserver(enhanceResultDisplay).observe(resultNode, {
      childList: true,
      characterData: true,
      subtree: true
    });
    enhanceResultDisplay();
  }

  function addTrailToMethod(visual, methodName, runnerName, matchColor, radius, trailColor) {
    if (typeof visual[methodName] !== "function" || typeof visual[runnerName] !== "function") return;
    const originalMethod = visual[methodName];
    visual[methodName] = function (canvas) {
      const runner = this[runnerName];
      const trail = [];
      this[runnerName] = function (id, draw) {
        return runner.call(this, id, function () {
          const context = canvas.getContext("2d");
          const nativeArc = context.arc;
          const markers = [];
          context.arc = function (x, y, pointRadius) {
            const fill = String(context.fillStyle).toLowerCase();
            if ((!matchColor || fill === matchColor) && Math.abs(pointRadius - radius) < 0.2) {
              markers.push({ x, y });
            }
            return nativeArc.apply(this, arguments);
          };
          try {
            draw();
          } finally {
            context.arc = nativeArc;
          }
          const marker = markers[markers.length - 1];
          if (!marker) return;
          const now = performance.now();
          trail.push({ x: marker.x, y: marker.y, time: now });
          while (trail.length && now - trail[0].time > 180) trail.shift();
          context.save();
          context.shadowBlur = 0;
          for (const point of trail) {
            const age = (now - point.time) / 180;
            context.globalAlpha = (1 - age) * 0.22;
            context.fillStyle = trailColor;
            context.beginPath();
            context.arc(point.x, point.y, 1.2 + (1 - age) * 1.2, 0, Math.PI * 2);
            context.fill();
          }
          context.restore();
        });
      };
      try {
        return originalMethod.apply(this, arguments);
      } finally {
        this[runnerName] = runner;
      }
    };
  }

  function stopDecorativeLoop(visual, methodName) {
    if (typeof visual[methodName] !== "function" ||
        typeof visual._startLoop !== "function" ||
        typeof visual._stopLoop !== "function") return;
    const originalMethod = visual[methodName];
    visual[methodName] = function (canvas) {
      const startLoop = this._startLoop;
      this._startLoop = function (target, draw) {
        return draw();
      };
      try {
        return originalMethod.apply(this, arguments);
      } finally {
        this._startLoop = startLoop;
      }
    };
  }

  function finishProgressLoop(visual, methodName, frameCount) {
    if (typeof visual[methodName] !== "function" ||
        typeof visual._startLoop !== "function" ||
        typeof visual._stopLoop !== "function") return;
    const originalMethod = visual[methodName];
    visual[methodName] = function (canvas) {
      const startLoop = this._startLoop;
      this._startLoop = function (target, draw) {
        animatedCanvases.add(canvas);
        if (reducedMotion()) {
          for (let index = 0; index < frameCount; index++) draw();
          return;
        }
        let frames = 0;
        const key = target.id;
        const nextFrame = () => {
          draw();
          frames++;
          if (frames < frameCount) {
            this._loop[key] = requestAnimationFrame(nextFrame);
          } else {
            delete this._loop[key];
          }
        };
        this._loop[key] = requestAnimationFrame(nextFrame);
      };
      try {
        return originalMethod.apply(this, arguments);
      } finally {
        this._startLoop = startLoop;
      }
    };
  }

  function trackAnimationLoops(visual) {
    if (!visual || trackedVisuals.has(visual)) return;
    for (const methodName of ["startLoop", "_startLoop", "animate"]) {
      if (typeof visual[methodName] !== "function") continue;
      const originalMethod = visual[methodName];
      visual[methodName] = function (target, draw) {
        if (typeof draw === "function") {
          const canvas = target instanceof HTMLCanvasElement
            ? target
            : typeof target === "string" ? document.getElementById(target) : null;
          if (canvas) animatedCanvases.add(canvas);
        }
        return originalMethod.apply(this, arguments);
      };
    }
    trackedVisuals.add(visual);
  }

  function installVisualPolish(moduleId) {
    const visuals = {
      acust: window.AcusticaVisual,
      alg: window.AlgebraVisual,
      civil: window.CivilVisual,
      diseno: window.DisenoVisual,
      electro: window.ElectroVisual,
      fin: window.FinanzasVisual,
      fis: window.FisicaVisual,
      geom: window.GeometriaVisual,
      mec: window.MecanicaVisual,
      med: window.MedicinaVisual,
      nutri: window.NutricionVisual,
      prog: window.ProgramacionVisual,
      quim: window.QuimicaVisual,
      redes: window.RedesVisual,
      unit: window.UnidadesVisual
    };
    const visual = visuals[moduleId];
    if (moduleId === "quim" && visual) {
      if (typeof visual._startLoop !== "function") {
        visual._startLoop = function (target, draw) {
          const canvasId = typeof target === "string" ? target : target.id;
          return this.startLoop(canvasId, draw);
        };
      }
      if (typeof visual._stopLoop !== "function") {
        visual._stopLoop = function (target) {
          const canvasId = typeof target === "string" ? target : target.id;
          if (this.loops[canvasId]) cancelAnimationFrame(this.loops[canvasId]);
          delete this.loops[canvasId];
        };
      }
      if (typeof visual._label !== "function") {
        visual._label = function (context, text, x, y, color, size) {
          context.fillStyle = color || "#94A3C7";
          context.font = (size || 9) + "px 'JetBrains Mono', monospace";
          context.textAlign = "center";
          context.textBaseline = "alphabetic";
          context.fillText(text, x, y);
        };
      }
    }
    trackAnimationLoops(visual);

    if (moduleId === "fis" && window.FisicaVisual && !installedVisuals.has(window.FisicaVisual)) {
      const visual = window.FisicaVisual;
      addTrailToMethod(visual, "velocidad", "startLoop", trailColors.red, 5, trailColors.red);
      addTrailToMethod(visual, "posicion", "startLoop", trailColors.cyan, 5, trailColors.cyan);
      addTrailToMethod(visual, "movimientoParabolico", "startLoop", trailColors.red, 5, trailColors.red);
      addTrailToMethod(visual, "caidaLibre", "startLoop", null, 8, trailColors.orange);
      installedVisuals.add(visual);
    }
    if (moduleId === "civil" && window.CivilVisual && !installedVisuals.has(window.CivilVisual)) {
      const visual = window.CivilVisual;
      addTrailToMethod(visual, "caidaTension", "_startLoop", trailColors.orange, 3.5, trailColors.orange);
      addTrailToMethod(visual, "pendiente", "_startLoop", trailColors.cyan, 4, trailColors.cyan);
      finishProgressLoop(visual, "factor_seguridad", 20);
      installedVisuals.add(visual);
    }
    if (moduleId === "diseno" && window.DisenoVisual && !installedVisuals.has(window.DisenoVisual)) {
      stopDecorativeLoop(window.DisenoVisual, "conv");
      installedVisuals.add(window.DisenoVisual);
    }
    if (moduleId === "prog" && window.ProgramacionVisual && !installedVisuals.has(window.ProgramacionVisual)) {
      stopDecorativeLoop(window.ProgramacionVisual, "bases");
      installedVisuals.add(window.ProgramacionVisual);
    }
  }

  const originalLoadVisual = window._loadVisual;
  if (typeof originalLoadVisual === "function") {
    window._loadVisual = function (moduleId, callback) {
      return originalLoadVisual.call(this, moduleId, function () {
        installVisualPolish(moduleId);
        callback();
      });
    };
  }

  const originalRenderChart = window.renderChart;
  if (typeof originalRenderChart === "function") {
    window.renderChart = function (moduleId) {
      const canvas = document.getElementById("chart-canvas-" + moduleId);
      if (canvas) animatedCanvases.delete(canvas);
      return originalRenderChart.apply(this, arguments);
    };
  }

  function cancelActiveVisualMotion() {
    if (typeof window._cancelGraphVisuals === "function") window._cancelGraphVisuals();
    if (resultAnimation) resultAnimation.cancel();
    resultAnimation = null;
  }

  function stopModuleLoops(moduleId) {
    const section = document.getElementById("mode-" + moduleId);
    if (!section) return;
    const visualizers = {
      fis: window.FisicaVisual,
      civil: window.CivilVisual,
      diseno: window.DisenoVisual,
      prog: window.ProgramacionVisual
    };
    const visual = visualizers[moduleId];
    if (!visual) return;
    for (const canvas of section.querySelectorAll("canvas")) {
      if (typeof visual.stopLoop === "function") visual.stopLoop(canvas.id);
      if (typeof visual._stopLoop === "function") visual._stopLoop(canvas);
    }
  }

  const keypad = document.querySelector(".keypad");
  if (keypad) keypad.addEventListener("click", cancelActiveVisualMotion, true);

  const originalSetMode = window.setMode;
  if (typeof originalSetMode === "function") {
    window.setMode = function (moduleId) {
      const activeSection = document.querySelector(".mode-section.active");
      const nextSectionId = typeof moduleId === "string" ? "mode-" + moduleId : "";
      if (activeSection && nextSectionId && activeSection.id !== nextSectionId) {
        cancelActiveVisualMotion();
        stopModuleLoops(activeSection.id.replace(/^mode-/, ""));
      }
      return originalSetMode.apply(this, arguments);
    };
  }
})();

(function () {
  const prototype = window.CanvasRenderingContext2D && CanvasRenderingContext2D.prototype;
  if (!prototype || typeof prototype.fillText !== "function") return;

  const originalFillText = prototype.fillText;
  const originalStrokeText = prototype.strokeText;
  const originalClearRect = prototype.clearRect;
  const labelsByCanvas = new WeakMap();
  const animatedCanvases = window._visualAnimatedCanvases;

  function isNumericDataLabel(text) {
    return /\d/.test(text) && (
      /[=<>]/.test(text) ||
      /\d\s*(?:m\/s|m(?:²|³|2|3)?|cm|mm|km|kg|g|ms|s|kpa|mpa|pa|atm|mmhg|n|j|w|v|a|hz|°[cf]|%|mol|ml|l)\b/i.test(text)
    );
  }

  function isManagedCanvas(canvas) {
    return canvas.id === "chart-canvas-general" || Boolean(canvas.closest(".mode-section"));
  }

  function getCanvasBounds(canvas) {
    const ratio = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    return {
      width: rect.width || canvas.width / ratio,
      height: rect.height || canvas.height / ratio
    };
  }

  function getTextBounds(context, text, x, y) {
    const metrics = context.measureText(text);
    const fontMatch = context.font.match(/[\d.]+px/);
    const fontSize = (fontMatch && parseFloat(fontMatch[0])) || 12;
    const ascent = metrics.actualBoundingBoxAscent || fontSize * 0.8;
    const descent = metrics.actualBoundingBoxDescent || fontSize * 0.2;
    const width = metrics.width;
    let left = x;
    let top = y - ascent;

    if (context.textAlign === "center") left -= width / 2;
    else if (context.textAlign === "right" || context.textAlign === "end") left -= width;

    if (context.textBaseline === "top" || context.textBaseline === "hanging") top = y;
    else if (context.textBaseline === "middle") top = y - (ascent + descent) / 2;
    else if (context.textBaseline === "bottom" || context.textBaseline === "ideographic") {
      top = y - ascent - descent;
    }

    return { left, right: left + width, top, bottom: top + ascent + descent };
  }

  function overlaps(a, b, gap) {
    return a.left < b.right + gap && a.right + gap > b.left &&
      a.top < b.bottom + gap && a.bottom + gap > b.top;
  }

  function placeText(context, text, x, y) {
    const canvas = context.canvas;
    const bounds = getCanvasBounds(canvas);
    const labels = labelsByCanvas.get(canvas) || [];
    const textBounds = getTextBounds(context, text, x, y);
    const lineHeight = Math.max(textBounds.bottom - textBounds.top + 4, 12);
    const sideOffset = textBounds.right - textBounds.left + 6;
    const candidates = [{ dx: 0, dy: 0 }];

    for (let step = 1; step <= 4; step++) {
      const vertical = lineHeight * step;
      const horizontal = sideOffset * step;
      candidates.push(
        { dx: 0, dy: -vertical },
        { dx: 0, dy: vertical },
        { dx: -horizontal, dy: 0 },
        { dx: horizontal, dy: 0 },
        { dx: -horizontal, dy: -vertical },
        { dx: horizontal, dy: -vertical },
        { dx: -horizontal, dy: vertical },
        { dx: horizontal, dy: vertical }
      );
    }

    for (const candidate of candidates) {
      let nextX = x + candidate.dx;
      let nextY = y + candidate.dy;
      let box = getTextBounds(context, text, nextX, nextY);
      if (box.left < 3) nextX += 3 - box.left;
      if (box.right > bounds.width - 3) nextX -= box.right - (bounds.width - 3);
      box = getTextBounds(context, text, nextX, nextY);
      if (box.top < 3) nextY += 3 - box.top;
      if (box.bottom > bounds.height - 3) nextY -= box.bottom - (bounds.height - 3);
      box = getTextBounds(context, text, nextX, nextY);
      if (labels.every(label => !overlaps(box, label, 3))) {
        labels.push(box);
        labelsByCanvas.set(canvas, labels);
        return { x: nextX, y: nextY };
      }
    }

    labels.push(textBounds);
    labelsByCanvas.set(canvas, labels);
    return { x, y };
  }

  function drawText(original, context, args) {
    const canvas = context.canvas;
    const text = String(args[0]);
    if (animatedCanvases && animatedCanvases.has(canvas) && isNumericDataLabel(text)) return;
    if (!isManagedCanvas(canvas) || !text.trim()) return original.apply(context, args);
    const position = placeText(context, text, args[1], args[2]);
    const adjustedArgs = Array.from(args);
    adjustedArgs[1] = position.x;
    adjustedArgs[2] = position.y;
    return original.apply(context, adjustedArgs);
  }

  prototype.fillText = function () {
    return drawText(originalFillText, this, arguments);
  };
  if (typeof originalStrokeText === "function") {
    prototype.strokeText = function () {
      return drawText(originalStrokeText, this, arguments);
    };
  }
  prototype.clearRect = function (x, y) {
    if (x <= 0 && y <= 0) labelsByCanvas.delete(this.canvas);
    return originalClearRect.apply(this, arguments);
  };
})();
