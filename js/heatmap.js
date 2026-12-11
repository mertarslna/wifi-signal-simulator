/**
 * Heatmap palette generation & color rendering helper functions.
 */

const HeatmapRenderer = {
  _heatmapCache: null,
  _contourCache: null,

  // Convert RSSI dBm (-30 to -95 dBm) to RGB color based on selected palette
  rssiToColor(rssi, palette = 'classic', opacity = 0.7) {
    // Normalize dBm between 0.0 (Worst/Dead -90 dBm) and 1.0 (Best -30 dBm)
    const minDbm = -90;
    const maxDbm = -30;
    const norm = Math.max(0, Math.min(1, (rssi - minDbm) / (maxDbm - minDbm)));

    let r = 0, g = 0, b = 0;

    switch (palette) {
      case 'cyber':
        // Cyberpunk: Dark Red -> Purple -> Cyan -> Bright Yellow
        if (norm < 0.25) {
          const t = norm / 0.25;
          r = Math.round(120 * t); g = 0; b = Math.round(50 + 100 * t);
        } else if (norm < 0.6) {
          const t = (norm - 0.25) / 0.35;
          r = Math.round(120 - 120 * t); g = Math.round(180 * t); b = 255;
        } else {
          const t = (norm - 0.6) / 0.4;
          r = Math.round(255 * t); g = Math.round(180 + 75 * t); b = Math.round(255 - 255 * t);
        }
        break;

      case 'thermal':
        // Thermal: Blue -> Purple -> Red -> White
        if (norm < 0.33) {
          const t = norm / 0.33;
          r = Math.round(50 * t); g = 0; b = Math.round(150 + 105 * t);
        } else if (norm < 0.66) {
          const t = (norm - 0.33) / 0.33;
          r = Math.round(50 + 205 * t); g = Math.round(50 * t); b = Math.round(255 - 200 * t);
        } else {
          const t = (norm - 0.66) / 0.34;
          r = 255; g = Math.round(50 + 205 * t); b = Math.round(55 + 200 * t);
        }
        break;

      case 'monochrome':
        // Monochrome Emerald
        r = Math.round(16 * norm);
        g = Math.round(60 + 195 * norm);
        b = Math.round(80 + 120 * norm);
        break;

      case 'classic':
      default:
        // Classic: Red (-90) -> Orange (-75) -> Yellow (-65) -> Lime (-50) -> Green (-30)
        if (norm < 0.35) { // Red to Orange
          const t = norm / 0.35;
          r = 239; g = Math.round(68 + (158 - 68) * t); b = 68;
        } else if (norm < 0.65) { // Orange to Yellow/Lime
          const t = (norm - 0.35) / 0.3;
          r = Math.round(239 - (239 - 132) * t); g = Math.round(158 + (204 - 158) * t); b = Math.round(68 - 40 * t);
        } else { // Lime to Bright Emerald Green
          const t = (norm - 0.65) / 0.35;
          r = Math.round(132 - 116 * t); g = Math.round(204 + 20 * t); b = Math.round(28 + 101 * t);
        }
        break;
    }

    return `rgba(${r}, ${g}, ${b}, ${opacity})`;
  },

  // Draw Heatmap grid onto a cached offscreen buffer and blit it to the canvas.
  renderHeatmapGrid(ctx, gridData, minX, minY, width, height, resolution, palette, opacity) {
    if (!gridData || gridData.length === 0) return;

    const cacheKey = `${palette}|${opacity}|${resolution}|${width}x${height}`;
    const cache = this._heatmapCache;
    if (cache && cache.gridData === gridData && cache.key === cacheKey) {
      ctx.drawImage(cache.canvas, 0, 0, cache.canvas.width, cache.canvas.height, minX, minY, width, height);
      return;
    }

    const rows = gridData.length;
    const cols = gridData[0].length;

    // Keep the buffer within a safe pixel budget for very large plans.
    const MAX_PIXELS = 2500000;
    const scale = Math.min(1, Math.sqrt(MAX_PIXELS / Math.max(1, width * height)));
    const bufW = Math.max(1, Math.round(width * scale));
    const bufH = Math.max(1, Math.round(height * scale));

    const offscreenCanvas = document.createElement('canvas');
    offscreenCanvas.width = bufW;
    offscreenCanvas.height = bufH;
    const offCtx = offscreenCanvas.getContext('2d');
    const imgData = offCtx.createImageData(bufW, bufH);
    const data = imgData.data;

    // Create a color lookup table for 100 levels between -90 and -30 dBm
    const lut = new Array(101);
    for (let i = 0; i <= 100; i++) {
      const dbm = -90 + (i / 100) * 60;
      const rgbaStr = this.rssiToColor(dbm, palette, opacity);
      const match = rgbaStr.match(/rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)/);
      if (match) {
        lut[i] = [
          parseInt(match[1], 10),
          parseInt(match[2], 10),
          parseInt(match[3], 10),
          Math.round(parseFloat(match[4]) * 255)
        ];
      }
    }

    // Fill image pixel buffer
    for (let r = 0; r < rows; r++) {
      const yStart = Math.floor(r * resolution * scale);
      const yEnd = Math.min(bufH, Math.ceil((r + 1) * resolution * scale));

      for (let c = 0; c < cols; c++) {
        const xStart = Math.floor(c * resolution * scale);
        const xEnd = Math.min(bufW, Math.ceil((c + 1) * resolution * scale));

        const rssi = gridData[r][c];
        const normIdx = Math.max(0, Math.min(100, Math.round(((rssi - (-90)) / 60) * 100)));
        const color = lut[normIdx] || [0, 0, 0, 0];

        for (let y = yStart; y < yEnd; y++) {
          const rowOffset = y * bufW * 4;
          for (let x = xStart; x < xEnd; x++) {
            const index = rowOffset + x * 4;
            data[index] = color[0];     // Red
            data[index + 1] = color[1]; // Green
            data[index + 2] = color[2]; // Blue
            data[index + 3] = color[3]; // Alpha
          }
        }
      }
    }

    offCtx.putImageData(imgData, 0, 0);
    this._heatmapCache = { gridData, key: cacheKey, canvas: offscreenCanvas };
    ctx.drawImage(offscreenCanvas, 0, 0, bufW, bufH, minX, minY, width, height);
  },

  // Draw signal iso-lines (contours) at -50, -65, -75 dBm. Paths are cached.
  renderContours(ctx, gridData, resolution, width, height) {
    if (!gridData) return;

    const key = `${resolution}|${width}x${height}`;
    let cache = this._contourCache;
    if (!cache || cache.gridData !== gridData || cache.key !== key) {
      cache = { gridData, key, paths: this.buildContourPaths(gridData, resolution) };
      this._contourCache = cache;
    }

    ctx.save();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.setLineDash([4, 4]);
    cache.paths.forEach(path => ctx.stroke(path));
    ctx.restore();
  },

  buildContourPaths(gridData, resolution) {
    if (typeof Path2D !== 'function') return [];

    const rows = gridData.length;
    const cols = gridData[0].length;
    const thresholdLevels = [-50, -65, -75];

    return thresholdLevels.map(threshold => {
      const path = new Path2D();
      for (let r = 0; r < rows - 1; r++) {
        for (let c = 0; c < cols - 1; c++) {
          const val = gridData[r][c];
          const valRight = gridData[r][c + 1];
          const valDown = gridData[r + 1][c];

          // Horizontal edge crossing
          if ((val >= threshold && valRight < threshold) || (val < threshold && valRight >= threshold)) {
            const x = (c + 0.5) * resolution;
            const y = r * resolution;
            path.moveTo(x, y);
            path.lineTo(x, y + resolution);
          }

          // Vertical edge crossing
          if ((val >= threshold && valDown < threshold) || (val < threshold && valDown >= threshold)) {
            const x = c * resolution;
            const y = (r + 0.5) * resolution;
            path.moveTo(x, y);
            path.lineTo(x + resolution, y);
          }
        }
      }
      return path;
    });
  }
};
