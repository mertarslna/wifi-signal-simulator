/**
 * Analytics engine, room coverage calculations, router list, optimizer and reporting.
 */

// Convert RSSI dBm to estimated speed (Mbps) & ping (ms)
function rssiToSpeedAndPing(rssi) {
  if (rssi >= -50) {
    return { speed: '550 Mbps', speedMbps: 550, ping: '3 ms', pingMs: 3, status: 'Mükemmel', badgeClass: 'badge-success', hint: '4K 60FPS video streaming ve online oyun için ideal.' };
  } else if (rssi >= -65) {
    return { speed: '280 Mbps', speedMbps: 280, ping: '8 ms', pingMs: 8, status: 'İyi', badgeClass: 'badge-success', hint: 'HD görüntülü görüşme ve evden çalışma için sorunsuz.' };
  } else if (rssi >= -75) {
    return { speed: '45 Mbps', speedMbps: 45, ping: '24 ms', pingMs: 24, status: 'Orta / Zayıf', badgeClass: 'badge-warning', hint: "Web'de gezinme yeterli, 4K videoda takılma olabilir." };
  }
  return { speed: '2 Mbps', speedMbps: 2, ping: '120 ms', pingMs: 120, status: 'Ölü Bölge', badgeClass: 'badge-danger', hint: 'Sinyal yetersiz. İnternet bağlantısı kopabilir.' };
}

// Point in polygon helper
function isPointInPolygon(px, py, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const xi = points[i].x, yi = points[i].y;
    const xj = points[j].x, yj = points[j].y;
    const intersect = ((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function polygonBBox(points) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  points.forEach(p => {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  });
  return { minX, maxX, minY, maxY };
}

window.updateLiveInspector = function (rssi, x, y) {
  const inspector = document.getElementById('liveInspector');
  if (!inspector) return;

  inspector.classList.remove('hidden');

  const info = rssiToSpeedAndPing(rssi);

  document.getElementById('inspRssi').textContent = `${Math.round(rssi)} dBm`;
  document.getElementById('inspSpeed').textContent = info.speed;
  document.getElementById('inspPing').textContent = info.ping;

  const badge = document.getElementById('inspBadge');
  badge.textContent = info.status;
  badge.className = `badge ${info.badgeClass}`;

  document.getElementById('inspHint').textContent = info.hint;

  const norm = Math.max(0, Math.min(100, ((rssi - (-90)) / 60) * 100));
  document.getElementById('inspBar').style.width = `${norm}%`;

  if (x !== undefined && y !== undefined) {
    const rect = inspector.getBoundingClientRect();
    let left = x + 15;
    let top = y + 15;
    if (left + rect.width > window.innerWidth) left = x - rect.width - 15;
    if (top + rect.height > window.innerHeight) top = y - rect.height - 15;
    inspector.style.left = `${left}px`;
    inspector.style.top = `${top}px`;
  }
};

window.hideLiveInspector = function () {
  const inspector = document.getElementById('liveInspector');
  if (inspector) inspector.classList.add('hidden');
};

// ---------------------------------------------------------------------------
// Grid helpers
// ---------------------------------------------------------------------------

function getSimResolution() {
  const manager = window.canvasManager;
  return manager ? (manager.activeResolution || manager.gridResolution || 6) : 6;
}

function getSimBounds() {
  const manager = window.canvasManager;
  if (manager && manager.simBounds) return manager.simBounds;
  return { minX: 0, minY: 0, width: 1000, height: 800 };
}

function getGridValue(gridData, x, y) {
  const bounds = getSimBounds();
  const res = getSimResolution();
  const rows = gridData.length;
  const cols = gridData[0].length;
  const c = Math.floor((x - bounds.minX) / res);
  const r = Math.floor((y - bounds.minY) / res);
  if (r < 0 || r >= rows || c < 0 || c >= cols) return null;
  const value = gridData[r][c];
  return Number.isFinite(value) ? value : null;
}

function summarizeValues(values) {
  if (!values.length) {
    return { count: 0, avgRssi: null, goodPct: null, deadPct: null, areaM2: 0, deadAreaM2: 0, goodCount: 0, deadCount: 0 };
  }
  const res = getSimResolution();
  const cellArea = Math.pow(res / 40, 2); // 40 px = 1 m
  let sumMw = 0;
  let good = 0;
  let dead = 0;
  values.forEach(v => {
    sumMw += Math.pow(10, v / 10);
    if (v >= -65) good++;
    if (v < -75) dead++;
  });
  return {
    count: values.length,
    avgRssi: 10 * Math.log10(sumMw / values.length),
    goodPct: (good / values.length) * 100,
    deadPct: (dead / values.length) * 100,
    areaM2: values.length * cellArea,
    deadAreaM2: dead * cellArea,
    goodCount: good,
    deadCount: dead
  };
}

function sampleRoom(room, gridData) {
  const res = getSimResolution();
  const values = [];

  if (room.points && room.points.length >= 3) {
    const box = polygonBBox(room.points);
    for (let x = box.minX + res / 2; x <= box.maxX; x += res) {
      for (let y = box.minY + res / 2; y <= box.maxY; y += res) {
        if (!isPointInPolygon(x, y, room.points)) continue;
        const value = getGridValue(gridData, x, y);
        if (value !== null) values.push(value);
      }
    }
  } else if (room.x1 !== undefined) {
    for (let x = Math.min(room.x1, room.x2) + res / 2; x <= Math.max(room.x1, room.x2); x += res) {
      for (let y = Math.min(room.y1, room.y2) + res / 2; y <= Math.max(room.y1, room.y2); y += res) {
        const value = getGridValue(gridData, x, y);
        if (value !== null) values.push(value);
      }
    }
  } else if (Number.isFinite(room.x) && Number.isFinite(room.y)) {
    // Legacy point labels: sample a 1.75 m radius around the label.
    const radius = 70;
    const step = Math.max(res, 20);
    for (let x = room.x - radius; x <= room.x + radius; x += step) {
      for (let y = room.y - radius; y <= room.y + radius; y += step) {
        if (Math.hypot(x - room.x, y - room.y) > radius) continue;
        const value = getGridValue(gridData, x, y);
        if (value !== null) values.push(value);
      }
    }
  }

  return { values, summary: summarizeValues(values) };
}

function sampleBuilding(gridData, walls) {
  const res = getSimResolution();
  const values = [];

  let minX, minY, maxX, maxY;
  if (walls && walls.length) {
    minX = Infinity; minY = Infinity; maxX = -Infinity; maxY = -Infinity;
    walls.forEach(w => {
      minX = Math.min(minX, w.x1, w.x2); maxX = Math.max(maxX, w.x1, w.x2);
      minY = Math.min(minY, w.y1, w.y2); maxY = Math.max(maxY, w.y1, w.y2);
    });
  } else {
    const bounds = getSimBounds();
    minX = bounds.minX; minY = bounds.minY;
    maxX = bounds.minX + bounds.width; maxY = bounds.minY + bounds.height;
  }

  for (let x = minX + res / 2; x <= maxX; x += res) {
    for (let y = minY + res / 2; y <= maxY; y += res) {
      const value = getGridValue(gridData, x, y);
      if (value !== null) values.push(value);
    }
  }

  return values;
}

// ---------------------------------------------------------------------------
// Main analytics update
// ---------------------------------------------------------------------------

window.lastAnalysis = null;
let optimizerCache = { key: '', result: null };

window.updateReportAnalytics = function (gridData, rooms, walls, routers) {
  if (!gridData || gridData.length === 0 || !gridData[0]) return;

  const roomStats = (rooms || []).map((room) => {
    const sampled = sampleRoom(room, gridData);
    return {
      name: room.name || 'Oda',
      count: sampled.summary.count,
      avgRssi: sampled.summary.avgRssi,
      goodPct: sampled.summary.goodPct,
      deadPct: sampled.summary.deadPct,
      areaM2: sampled.summary.areaM2,
      values: sampled.values
    };
  });

  let allValues = [];
  if (roomStats.length > 0) {
    roomStats.forEach(room => { allValues = allValues.concat(room.values); });
  }
  if (!allValues.length) {
    allValues = sampleBuilding(gridData, walls || []);
  }

  const overall = summarizeValues(allValues);
  const manager = window.canvasManager;
  const settings = (manager && manager.lastSettings) || { freqGhz: 5, txPowerDbm: 20, antennaGainDbi: 5 };

  // Metric cards
  const elGood = document.getElementById('metricGoodPct');
  const elDead = document.getElementById('metricDeadPct');
  const elAvg = document.getElementById('metricAvgRssi');
  const elArea = document.getElementById('metricDeadArea');
  if (elGood) elGood.textContent = overall.count ? `${Math.round(overall.goodPct)}%` : '—';
  if (elDead) elDead.textContent = overall.count ? `${Math.round(overall.deadPct)}%` : '—';
  if (elAvg) elAvg.textContent = overall.count ? `${Math.round(overall.avgRssi)} dBm` : '—';
  if (elArea) elArea.textContent = overall.count ? `${overall.deadAreaM2.toFixed(1)} m²` : '—';

  renderRoomList(roomStats);
  renderRouterList(routers || []);

  const needsOptimizer = routers && routers.length > 0 && overall.count > 0 && overall.goodPct < 95;
  const bestPosition = needsOptimizer
    ? findBestRouterPosition(rooms || [], walls || [], routers, settings)
    : null;

  const tips = buildSuggestions({
    metrics: overall,
    roomStats,
    walls: walls || [],
    routers: routers || [],
    settings,
    bestPosition
  });

  renderSuggestions(tips);

  window.lastAnalysis = {
    generatedAt: new Date().toISOString(),
    metrics: overall,
    roomStats: roomStats.map(({ values, ...rest }) => rest),
    routers: JSON.parse(JSON.stringify(routers || [])),
    tips,
    settings
  };
};

function renderRoomList(roomStats) {
  const container = document.getElementById('roomAnalysisList');
  if (!container) return;

  if (!roomStats.length) {
    container.innerHTML = '<div class="empty-rooms-text">Oda ekleyerek oda bazlı detaylı kapsama analizini görebilirsiniz. Haritada bir odaya çift tıklayarak adını değiştirebilirsiniz.</div>';
    return;
  }

  container.innerHTML = roomStats.map((room, index) => {
    if (!room.count || room.avgRssi === null) {
      return `
        <div class="room-item">
          <div class="room-item-main">
            <span class="room-name" title="${escapeHtml(room.name)}"><i class="fa-solid fa-door-closed" style="color:var(--accent-cyan)"></i> ${escapeHtml(room.name)}</span>
            <span class="room-sub">Sinyal ölçülemedi</span>
          </div>
          <button class="room-action" data-room-action="rename" data-room-index="${index}" title="Yeniden adlandır"><i class="fa-solid fa-pen"></i></button>
          <button class="room-action danger" data-room-action="delete" data-room-index="${index}" title="Odayı sil"><i class="fa-solid fa-trash"></i></button>
        </div>`;
    }

    const info = rssiToSpeedAndPing(room.avgRssi);
    const color = room.avgRssi >= -65 ? '#10b981' : (room.avgRssi >= -75 ? '#f59e0b' : '#ef4444');
    const bg = room.avgRssi >= -65 ? 'rgba(16, 185, 129, 0.2)' : (room.avgRssi >= -75 ? 'rgba(245, 158, 11, 0.2)' : 'rgba(239, 68, 68, 0.2)');

    return `
      <div class="room-item">
        <div class="room-item-main">
          <span class="room-name" title="${escapeHtml(room.name)}"><i class="fa-solid fa-door-closed" style="color:var(--accent-cyan)"></i> ${escapeHtml(room.name)}</span>
          <span class="room-sub" title="${info.speed} · ${info.ping} · ${room.areaM2.toFixed(1)} m²">${info.speed} · ${info.ping} · ${room.areaM2.toFixed(1)} m²</span>
        </div>
        <span class="room-signal-pill" style="background:${bg}; color:${color};">${Math.round(room.avgRssi)} dBm</span>
        <button class="room-action" data-room-action="rename" data-room-index="${index}" title="Yeniden adlandır"><i class="fa-solid fa-pen"></i></button>
        <button class="room-action danger" data-room-action="delete" data-room-index="${index}" title="Odayı sil"><i class="fa-solid fa-trash"></i></button>
      </div>`;
  }).join('');
}

function renderRouterList(routers) {
  const container = document.getElementById('routerList');
  if (!container) return;

  if (!routers.length) {
    container.innerHTML = '<div class="empty-rooms-text">Henüz modem eklenmedi. "Modem Koy" aracı ile haritaya bir ana modem yerleştirin.</div>';
    return;
  }

  container.innerHTML = routers.map(router => `
    <div class="router-item-card ${router.isMain ? 'is-main' : ''}">
      <div class="router-item-info">
        <span class="router-item-title">
          <i class="fa-solid ${router.isMain ? 'fa-tower-broadcast' : 'fa-wifi'}"></i>
          ${escapeHtml(router.name)}
        </span>
        <span class="router-item-meta">${router.isMain ? 'Ana Router' : 'Mesh Nod'}</span>
      </div>
      <div class="router-item-actions">
        ${router.isMain ? '' : `<button class="router-action" data-router-action="main" data-router-id="${escapeHtml(router.id)}" title="Ana router yap"><i class="fa-solid fa-star"></i></button>`}
        <button class="router-action" data-router-action="focus" data-router-id="${escapeHtml(router.id)}" title="Haritada göster"><i class="fa-solid fa-crosshairs"></i></button>
        <button class="router-action" data-router-action="rename" data-router-id="${escapeHtml(router.id)}" title="Yeniden adlandır"><i class="fa-solid fa-pen"></i></button>
        <button class="router-action danger" data-router-action="delete" data-router-id="${escapeHtml(router.id)}" title="Sil"><i class="fa-solid fa-trash"></i></button>
      </div>
    </div>
  `).join('');
}

// ---------------------------------------------------------------------------
// Router placement optimizer
// ---------------------------------------------------------------------------

function collectOptimizerSamples(rooms, walls, routers) {
  const samples = [];
  const step = 40;

  rooms.forEach(room => {
    if (room.points && room.points.length >= 3) {
      const box = polygonBBox(room.points);
      for (let x = box.minX + step / 2; x <= box.maxX; x += step) {
        for (let y = box.minY + step / 2; y <= box.maxY; y += step) {
          if (isPointInPolygon(x, y, room.points)) samples.push({ x, y });
        }
      }
    } else if (room.x1 !== undefined) {
      for (let x = Math.min(room.x1, room.x2) + step / 2; x < Math.max(room.x1, room.x2); x += step) {
        for (let y = Math.min(room.y1, room.y2) + step / 2; y < Math.max(room.y1, room.y2); y += step) {
          samples.push({ x, y });
        }
      }
    } else if (Number.isFinite(room.x) && Number.isFinite(room.y)) {
      const radius = 70;
      for (let x = room.x - radius; x <= room.x + radius; x += 35) {
        for (let y = room.y - radius; y <= room.y + radius; y += 35) {
          if (Math.hypot(x - room.x, y - room.y) <= radius) samples.push({ x, y });
        }
      }
    }
  });

  if (samples.length < 10) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    (walls.length ? walls : []).forEach(w => {
      minX = Math.min(minX, w.x1, w.x2); maxX = Math.max(maxX, w.x1, w.x2);
      minY = Math.min(minY, w.y1, w.y2); maxY = Math.max(maxY, w.y1, w.y2);
    });
    routers.forEach(r => {
      minX = Math.min(minX, r.x); maxX = Math.max(maxX, r.x);
      minY = Math.min(minY, r.y); maxY = Math.max(maxY, r.y);
    });
    if (!Number.isFinite(minX)) {
      minX = 0; minY = 0; maxX = 800; maxY = 600;
    }
    for (let x = minX + 40; x <= maxX; x += 70) {
      for (let y = minY + 40; y <= maxY; y += 70) {
        samples.push({ x, y });
      }
    }
  }

  if (samples.length > 180) {
    const reduced = [];
    const stride = samples.length / 180;
    for (let i = 0; i < samples.length; i += stride) {
      reduced.push(samples[Math.floor(i)]);
    }
    return reduced;
  }
  return samples;
}

function averageRssiAt(x, y, samples, walls, settings) {
  let sumMw = 0;
  samples.forEach(point => {
    const rssi = WifiSimulation.calculatePointRssi(point.x, point.y, { x, y }, walls, settings);
    sumMw += Math.pow(10, rssi / 10);
  });
  return samples.length ? 10 * Math.log10(sumMw / samples.length) : -95;
}

function findBestRouterPosition(rooms, walls, routers, settings) {
  if (!routers || !routers.length) return null;

  const cacheKey = JSON.stringify({ rooms, walls, routers, settings });
  if (optimizerCache.key === cacheKey) return optimizerCache.result;

  const samples = collectOptimizerSamples(rooms, walls, routers);
  if (samples.length < 4) {
    optimizerCache = { key: cacheKey, result: null };
    return null;
  }

  const main = routers.find(r => r.isMain) || routers[0];
  const currentScore = averageRssiAt(main.x, main.y, samples, walls, settings);

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  (walls.length ? walls : []).forEach(w => {
    minX = Math.min(minX, w.x1, w.x2); maxX = Math.max(maxX, w.x1, w.x2);
    minY = Math.min(minY, w.y1, w.y2); maxY = Math.max(maxY, w.y1, w.y2);
  });
  samples.forEach(p => {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  });
  if (!Number.isFinite(minX)) return null;

  const step = 45;
  const inset = 30;
  let best = { x: main.x, y: main.y, score: currentScore };

  for (let x = minX + inset; x <= maxX - inset; x += step) {
    for (let y = minY + inset; y <= maxY - inset; y += step) {
      const score = averageRssiAt(x, y, samples, walls, settings);
      if (score > best.score + 0.5) best = { x, y, score };
    }
  }

  const result = {
    x: Math.round(best.x),
    y: Math.round(best.y),
    score: best.score,
    currentScore,
    improvement: best.score - currentScore,
    mainId: main.id
  };
  optimizerCache = { key: cacheKey, result };
  return result;
}

// ---------------------------------------------------------------------------
// Suggestions
// ---------------------------------------------------------------------------

function buildSuggestions({ metrics, roomStats, walls, routers, settings, bestPosition }) {
  const tips = [];
  const freq = Number(settings.freqGhz || 5);
  const measuredRooms = roomStats.filter(room => room.count > 0 && room.avgRssi !== null);
  const worstRoom = measuredRooms.slice().sort((a, b) => a.avgRssi - b.avgRssi)[0];

  if (!routers.length) {
    tips.push({
      type: 'warning',
      icon: 'fa-tower-broadcast',
      title: 'Ana modemi yerleştirin',
      text: 'Haritaya bir ana modem yerleştirin. Modem olmadan kapsama haritası hesaplanamaz.'
    });
  }

  if (walls.length === 0) {
    tips.push({
      type: 'info',
      icon: 'fa-pen-ruler',
      title: 'Krokinizi çizin',
      text: 'Duvar çizerek sinyal kaybını gerçekçi biçimde hesaplayabilirsiniz. Dış duvarlar için betonarme seçin.'
    });
  }

  if (routers.length > 0 && metrics.deadPct !== null && metrics.deadPct > 10) {
    const roomText = worstRoom
      ? ` En zayıf oda "${worstRoom.name}" (${Math.round(worstRoom.avgRssi)} dBm).`
      : '';
    tips.push({
      type: 'warning',
      icon: 'fa-tower-cell',
      title: 'Mesh nod veya erişim noktası ekleyin',
      text: `Kapsama alanının yaklaşık %${Math.round(metrics.deadPct)} kadarı ölü bölgede.${roomText} Ana modem ile bu alan arasına bir Mesh nod koyun.`
    });
  }

  if (bestPosition && bestPosition.improvement >= 2) {
    tips.push({
      type: bestPosition.improvement >= 5 ? 'warning' : 'info',
      icon: 'fa-location-crosshairs',
      title: 'Modemi daha iyi bir noktaya taşıyın',
      text: `Simülasyona göre daha merkezi bir konum ortalama sinyali ${bestPosition.improvement.toFixed(1)} dB artırıyor. Aşağıdaki butonla uygulayabilirsiniz.`,
      action: bestPosition
    });
  }

  if (freq >= 5 && metrics.deadPct !== null && metrics.deadPct > 10) {
    tips.push({
      type: 'info',
      icon: 'fa-wifi',
      title: `${freq >= 6 ? '6 GHz' : '5 GHz'} duvar engeli algılandı`,
      text: 'Yüksek frekanslar beton ve tuğla duvarlarda daha çok zayıflar. Uzak odalar için 2.4 GHz bandını deneyin veya kablolu erişim noktası ekleyin.'
    });
  }

  if (metrics.goodPct !== null && metrics.goodPct >= 80 && metrics.deadPct <= 5) {
    tips.push({
      type: 'success',
      icon: 'fa-circle-check',
      title: 'Harika Wi-Fi kapsaması',
      text: 'Odaların büyük kısmında sinyal güçlü. 4K video ve düşük gecikmeli oyun için uygun bir yerleşim.'
    });
  }

  if (!tips.length) {
    tips.push({
      type: 'info',
      icon: 'fa-thumbs-up',
      title: 'Sonuçlar dengeli',
      text: 'Mevcut modem yerleşimi ve frekans ayarları makul görünüyor. Daha iyi sonuç için oda etiketleri ekleyip analizi detaylandırabilirsiniz.'
    });
  }

  return tips.slice(0, 4);
}

function renderSuggestions(tips) {
  const container = document.getElementById('aiSuggestions');
  if (!container) return;

  container.innerHTML = tips.map(tip => {
    const action = tip.action
      ? `<button class="suggestion-action" data-action="move-main-router" data-x="${tip.action.x}" data-y="${tip.action.y}">
           <i class="fa-solid fa-location-arrow"></i> Bu konuma taşı (+${tip.action.improvement.toFixed(1)} dB)
         </button>`
      : '';
    return `
      <div class="suggestion-card ${tip.type || ''}">
        <i class="fa-solid ${tip.icon}"></i>
        <div>
          <strong>${escapeHtml(tip.title)}</strong>
          <p>${escapeHtml(tip.text)}</p>
          ${action}
        </div>
      </div>`;
  }).join('');
}

// ---------------------------------------------------------------------------
// Report document & print
// ---------------------------------------------------------------------------

function buildReportHTML() {
  const analysis = window.lastAnalysis;
  if (!analysis) {
    return '<p>Rapor için önce haritada bir modem yerleştirin ve simülasyonu çalıştırın.</p>';
  }

  const metrics = analysis.metrics;
  const date = new Date(analysis.generatedAt).toLocaleString('tr-TR');
  const canvas = window.canvasManager ? window.canvasManager.canvas : null;
  let image = '';
  if (canvas) {
    try { image = canvas.toDataURL('image/png'); } catch (err) { image = ''; }
  }

  const roomRows = analysis.roomStats.length
    ? analysis.roomStats.map(room => {
        if (!room.count || room.avgRssi === null) {
          return `<tr><td>${escapeHtml(room.name)}</td><td>—</td><td>—</td><td>—</td><td>—</td></tr>`;
        }
        const info = rssiToSpeedAndPing(room.avgRssi);
        return `<tr>
          <td>${escapeHtml(room.name)}</td>
          <td>${Math.round(room.avgRssi)} dBm</td>
          <td>${escapeHtml(info.status)}</td>
          <td>${info.speed}</td>
          <td>${info.ping}</td>
        </tr>`;
      }).join('')
    : '<tr><td colspan="5">Oda etiketi eklenmedi.</td></tr>';

  const routerRows = analysis.routers.length
    ? analysis.routers.map(router => `<tr>
        <td>${escapeHtml(router.name)}</td>
        <td>${router.isMain ? 'Ana Router' : 'Mesh Nod'}</td>
        <td>${Math.round(router.x)}, ${Math.round(router.y)}</td>
      </tr>`).join('')
    : '<tr><td colspan="3">Modem eklenmedi.</td></tr>';

  const tips = analysis.tips.map(tip => `
    <div class="report-tip">
      <strong>${escapeHtml(tip.title)}</strong>
      ${escapeHtml(tip.text)}
    </div>`).join('');

  const good = metrics.count ? `${Math.round(metrics.goodPct)}%` : '—';
  const dead = metrics.count ? `${Math.round(metrics.deadPct)}%` : '—';
  const avg = metrics.count ? `${Math.round(metrics.avgRssi)} dBm` : '—';
  const deadArea = metrics.count ? `${metrics.deadAreaM2.toFixed(1)} m²` : '—';

  return `
    <div class="report-doc">
      <h1>Wi-Fi Sinyal ve Kapsama Raporu</h1>
      <div class="report-date">Oluşturulma: ${escapeHtml(date)}</div>

      <div class="report-stats">
        <div class="report-stat"><span>İyi Kapsama</span><strong>${good}</strong></div>
        <div class="report-stat"><span>Ölü Bölge</span><strong>${dead}</strong></div>
        <div class="report-stat"><span>Ortalama Sinyal</span><strong>${avg}</strong></div>
        <div class="report-stat"><span>Ölü Alan</span><strong>${deadArea}</strong></div>
      </div>

      ${image ? `<img class="report-img" src="${image}" alt="Isı haritası görüntüsü">` : ''}

      <h3>Oda Bazlı Analiz</h3>
      <table class="report-table">
        <thead><tr><th>Oda</th><th>Ortalama Sinyal</th><th>Durum</th><th>Tahmini Hız</th><th>Gecikme</th></tr></thead>
        <tbody>${roomRows}</tbody>
      </table>

      <h3>Cihazlar</h3>
      <table class="report-table">
        <thead><tr><th>Cihaz</th><th>Rol</th><th>Konum (px)</th></tr></thead>
        <tbody>${routerRows}</tbody>
      </table>

      <h3>İyileştirme Önerileri</h3>
      ${tips}

      <p class="report-note">
        Bu rapor tahmini bir RF yayılım modeli kullanır (log-distance yol kaybı + duvar zayıflaması).
        Sonuçlar gerçek ölçüm yerine geçmez. Odalar tanımlıysa metrikler yalnızca oda alanlarını kapsar;
        nokta şeklindeki eski oda etiketleri etiket çevresinde 1.75 m yarıçapında örneklenir.
      </p>
    </div>`;
}

window.openReportModal = function () {
  if (!window.lastAnalysis) {
    showToast('Rapor için önce bir modem yerleştirin ve simülasyonu çalıştırın.', 'warning');
    return;
  }

  // Make sure pending slider changes are included in the report.
  if (window.canvasManager) window.canvasManager.recalculateSimulation();

  openModal({
    title: 'Wi-Fi Kapsama Raporu',
    size: 'lg',
    body: buildReportHTML(),
    footer: `
      <button class="btn btn-secondary" id="btnReportPng"><i class="fa-solid fa-download"></i> PNG İndir</button>
      <button class="btn btn-primary" id="btnReportPrint"><i class="fa-solid fa-print"></i> Yazdır / PDF</button>
      <button class="btn btn-secondary" data-modal-close>Kapat</button>
    `
  });

  const pngBtn = document.getElementById('btnReportPng');
  if (pngBtn) {
    pngBtn.addEventListener('click', () => {
      window.exportHeatmapImage(window.canvasManager ? window.canvasManager.canvas : null);
      showToast('PNG görseli indirildi.', 'success');
    });
  }

  const printBtn = document.getElementById('btnReportPrint');
  if (printBtn) printBtn.addEventListener('click', () => window.printReport());
};

const PRINT_STYLES = `
  * { box-sizing: border-box; }
  body { font-family: Arial, Helvetica, sans-serif; color: #111; background: #fff; margin: 26px; font-size: 12px; }
  .report-doc { max-width: 820px; margin: 0 auto; }
  h1 { font-size: 21px; margin: 0 0 4px; }
  .report-date { color: #666; font-size: 10px; }
  h3 { margin: 18px 0 6px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; color: #0b6b96; border-bottom: 1px solid #ddd; padding-bottom: 3px; }
  .report-stats { display: flex; gap: 8px; margin-top: 12px; }
  .report-stat { flex: 1; border: 1px solid #ddd; border-radius: 6px; padding: 8px; }
  .report-stat span { display: block; color: #666; font-size: 9px; margin-bottom: 2px; }
  .report-stat strong { font-size: 15px; }
  .report-img { width: 100%; max-height: 360px; object-fit: contain; border: 1px solid #ddd; border-radius: 4px; margin-top: 8px; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; }
  th, td { border: 1px solid #ddd; padding: 4px 6px; text-align: left; }
  th { background: #f2f2f2; }
  .report-tip { border-left: 3px solid #0b6b96; background: #f5f9fc; padding: 6px 8px; margin-bottom: 5px; page-break-inside: avoid; }
  .report-tip strong { display: block; margin-bottom: 1px; }
  .report-note { color: #666; font-size: 9px; margin-top: 12px; line-height: 1.4; }
  @media print { body { margin: 12mm; } }
`;

window.printReport = function () {
  if (!window.lastAnalysis) {
    showToast('Yazdırılacak rapor bulunamadı.', 'warning');
    return;
  }

  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    showToast('Tarayıcı yeni pencereyi engelledi. Lütfen açılır pencerelere izin verin.', 'error', 5000);
    return;
  }

  const html = `<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="UTF-8">
  <title>Wi-Fi Kapsama Raporu</title>
  <style>${PRINT_STYLES}</style>
</head>
<body>
  ${buildReportHTML()}
</body>
</html>`;

  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();

  setTimeout(() => {
    try {
      printWindow.focus();
      printWindow.print();
    } catch (err) {
      /* ignore */
    }
  }, 400);
};

// ---------------------------------------------------------------------------
// Legend & PNG export
// ---------------------------------------------------------------------------

window.updateLegendGradient = function () {
  const el = document.getElementById('legendGradient');
  if (!el || typeof HeatmapRenderer === 'undefined') return;
  const palette = window.canvasManager ? window.canvasManager.colorPalette : 'classic';
  const levels = [-30, -50, -65, -75, -90];
  const stops = levels.map((dbm, index) => {
    const color = HeatmapRenderer.rssiToColor(dbm, palette, 1);
    return `${color} ${(index / (levels.length - 1)) * 100}%`;
  }).join(', ');
  el.style.background = `linear-gradient(90deg, ${stops})`;
};

window.exportHeatmapImage = function (canvas) {
  if (!canvas) return;

  const link = document.createElement('a');
  link.download = `Wifi-Isi-Haritasi-Analizi-${new Date().toISOString().slice(0, 10)}.png`;
  link.href = canvas.toDataURL('image/png');
  document.body.appendChild(link);
  link.click();
  link.remove();
};
