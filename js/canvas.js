/**
 * Interactive HTML5 Canvas floor plan editor and graphics renderer.
 */

class WifiCanvasManager {
  constructor(canvasId, wrapperId) {
    this.canvas = document.getElementById(canvasId);
    this.ctx = this.canvas.getContext('2d');
    this.wrapper = document.getElementById(wrapperId);

    // Grid & Viewport state
    this.gridSize = 20; // 20px grid
    this.zoom = 1.0;
    this.panX = 0;
    this.panY = 0;

    // Simulation Data state
    this.walls = [];
    this.routers = [];
    this.rooms = [];
    this.gridData = null;

    // Current Tool & Drawing State
    this.currentTool = 'wall'; // 'wall', 'router', 'room', 'erase', 'select'
    this.currentMaterial = 'concrete';
    this.snapGrid = true;
    this.showDimensions = true;

    // Heatmap settings
    this.heatmapOpacity = 0.7;
    this.colorPalette = 'classic';
    this.gridResolution = 6;
    this.showRays = true;
    this.showContours = true;
    this.showWallLabels = true;
    this.activeResolution = 6;
    this.lastSettings = null;

    // Undo / redo history
    this.history = [];
    this.historyIndex = -1;
    this.maxHistory = 60;
    this.currentPresetKey = 'custom';
    this._dragMoved = false;

    // Interactive state variables
    this.isDrawingWall = false;
    this.isDrawingRoom = false;
    this.tempRoomPoints = []; // Array of {x, y}
    this.tempMousePos = null;

    this.hoverPoint = null;
    this.hoveredObject = null; // To highlight object under cursor

    // Multi-select state
    this.selectedItems = [];
    this.isDragging = false;
    this.isSelectingBox = false;
    this.selectionBoxStart = null;
    this.selectionBoxEnd = null;

    this.initCanvasSize();
    this.setupEventListeners();
    this.updateCursor();
    this.initHistory();
  }

  initCanvasSize() {
    const rect = this.wrapper.getBoundingClientRect();
    this.canvas.width = rect.width || 800;
    this.canvas.height = rect.height || 600;
  }

  // Load preset floorplan
  loadPreset(presetKey) {
    const preset = PRESETS[presetKey];
    if (!preset) return;

    this.walls = JSON.parse(JSON.stringify(preset.walls || []));
    this.routers = JSON.parse(JSON.stringify(preset.routers || []));
    this.rooms = JSON.parse(JSON.stringify(preset.rooms || []));
    this.routers.forEach((r, i) => {
      r.id = r.id || `router-${Date.now()}-${i}`;
      r.name = r.name || (i === 0 ? 'Ana Router' : `Mesh Nod ${i}`);
      r.isMain = !!r.isMain;
    });
    if (this.routers.length > 0 && !this.routers.some(r => r.isMain)) {
      this.routers[0].isMain = true;
    }

    this.currentPresetKey = presetKey;
    this.selectedItems = [];
    this.initHistory();
    this.recalculateSimulation();
  }

  // Save canvas state to localStorage
  saveToLocalStorage() {
    try {
      const data = {
        version: 2,
        savedAt: new Date().toISOString(),
        presetKey: this.currentPresetKey,
        walls: this.walls,
        routers: this.routers,
        rooms: this.rooms
      };
      localStorage.setItem('wifi_simulator_state', JSON.stringify(data));
    } catch (e) {
      console.warn("Could not save to localStorage. This is normal if running via file:// protocol.");
    }
  }

  // Load canvas state from localStorage
  loadFromLocalStorage() {
    try {
      const saved = localStorage.getItem('wifi_simulator_state');
      if (saved) {
        const data = JSON.parse(saved);
        if (Array.isArray(data.walls) && Array.isArray(data.routers)) {
          this.walls = data.walls
            .filter(w => w && Number.isFinite(Number(w.x1)) && Number.isFinite(Number(w.y1)) && Number.isFinite(Number(w.x2)) && Number.isFinite(Number(w.y2)))
            .map(w => ({ x1: Number(w.x1), y1: Number(w.y1), x2: Number(w.x2), y2: Number(w.y2), type: w.type || 'concrete' }));

          this.routers = data.routers
            .filter(r => r && Number.isFinite(Number(r.x)) && Number.isFinite(Number(r.y)))
            .map((r, i) => ({
              id: r.id || `router-${Date.now()}-${i}`,
              name: r.name || (i === 0 ? 'Ana Router' : `Mesh Nod ${i}`),
              x: Number(r.x),
              y: Number(r.y),
              isMain: !!r.isMain
            }));
          if (this.routers.length > 0 && !this.routers.some(r => r.isMain)) this.routers[0].isMain = true;

          this.rooms = (Array.isArray(data.rooms) ? data.rooms : [])
            .filter(r => r && typeof r.name === 'string')
            .map(r => {
              if (Array.isArray(r.points)) {
                const points = r.points
                  .filter(p => p && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y)))
                  .map(p => ({ x: Number(p.x), y: Number(p.y) }));
                return points.length >= 3 ? { name: r.name, points } : null;
              }
              if (Number.isFinite(Number(r.x1)) && Number.isFinite(Number(r.y1)) &&
                  Number.isFinite(Number(r.x2)) && Number.isFinite(Number(r.y2))) {
                return { name: r.name, x1: Number(r.x1), y1: Number(r.y1), x2: Number(r.x2), y2: Number(r.y2) };
              }
              if (Number.isFinite(Number(r.x)) && Number.isFinite(Number(r.y))) {
                return { name: r.name, x: Number(r.x), y: Number(r.y) };
              }
              return null;
            })
            .filter(Boolean);

          this.currentPresetKey = data.presetKey || 'custom';
          this.initHistory();
          return true;
        }
      }
    } catch (e) {
      console.error("Local storage error:", e);
    }
    return false;
  }

  // Recalculate heatmap simulation grid
  recalculateSimulation() {
    const freqEl = document.getElementById('freqSelect');
    const txEl = document.getElementById('txPower');
    const antEl = document.getElementById('antennaGain');

    const freqGhz = parseFloat(freqEl ? freqEl.value : '5') || 5;
    const txPowerDbm = parseInt(txEl ? txEl.value : '20', 10) || 20;
    const antennaGainDbi = parseInt(antEl ? antEl.value : '5', 10) || 5;

    if (!Number.isFinite(this.gridResolution) || this.gridResolution <= 0) this.gridResolution = 6;

    const settings = { freqGhz, txPowerDbm, antennaGainDbi };

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    
    // Bounds from objects
    this.walls.forEach(w => {
      minX = Math.min(minX, w.x1, w.x2);
      maxX = Math.max(maxX, w.x1, w.x2);
      minY = Math.min(minY, w.y1, w.y2);
      maxY = Math.max(maxY, w.y1, w.y2);
    });
    this.routers.forEach(r => {
      minX = Math.min(minX, r.x);
      maxX = Math.max(maxX, r.x);
      minY = Math.min(minY, r.y);
      maxY = Math.max(maxY, r.y);
    });
    this.rooms.forEach(r => {
      if (r.points && r.points.length > 0) {
        r.points.forEach(p => {
          minX = Math.min(minX, p.x);
          maxX = Math.max(maxX, p.x);
          minY = Math.min(minY, p.y);
          maxY = Math.max(maxY, p.y);
        });
      } else if (r.x !== undefined) {
        minX = Math.min(minX, r.x);
        maxX = Math.max(maxX, r.x);
        minY = Math.min(minY, r.y);
        maxY = Math.max(maxY, r.y);
      }
    });

    // If there is nothing on the map, use the visible viewport.
    if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
      const viewStartX = (-this.panX / this.zoom);
      const viewStartY = (-this.panY / this.zoom);
      minX = viewStartX;
      minY = viewStartY;
      maxX = viewStartX + (this.canvas.width / this.zoom);
      maxY = viewStartY + (this.canvas.height / this.zoom);
    }

    const pad = 250;
    minX = Math.floor((minX - pad) / this.gridResolution) * this.gridResolution;
    maxX = Math.ceil((maxX + pad) / this.gridResolution) * this.gridResolution;
    minY = Math.floor((minY - pad) / this.gridResolution) * this.gridResolution;
    maxY = Math.ceil((maxY + pad) / this.gridResolution) * this.gridResolution;

    const width = Math.max(400, maxX - minX);
    const height = Math.max(300, maxY - minY);

    // Keep the heatmap buffer within a safe size for very large plans.
    let resolution = this.gridResolution;
    const MAX_CELLS = 120000;
    if ((width / resolution) * (height / resolution) > MAX_CELLS) {
      resolution = Math.ceil(Math.sqrt((width * height) / MAX_CELLS));
    }
    this.activeResolution = resolution;

    this.simBounds = { minX, minY, width, height };
    this.lastSettings = settings;

    this.gridData = WifiSimulation.generateHeatmapGrid(
      minX, minY, width, height,
      resolution,
      this.routers,
      this.walls,
      settings
    );

    this.render();
    
    // Auto-save on every simulation change
    this.saveToLocalStorage();

    // Trigger report analysis update
    if (window.updateReportAnalytics) {
      window.updateReportAnalytics(this.gridData, this.rooms, this.walls, this.routers);
    }
  }

  // Snap coordinate to nearest grid point if enabled
  snapCoordinate(val) {
    if (!this.snapGrid) return val;
    return Math.round(val / this.gridSize) * this.gridSize;
  }

  getCanvasCoords(e) {
    const rect = this.canvas.getBoundingClientRect();
    const rawX = (e.clientX - rect.left - this.panX) / this.zoom;
    const rawY = (e.clientY - rect.top - this.panY) / this.zoom;

    return {
      x: this.snapCoordinate(rawX),
      y: this.snapCoordinate(rawY),
      rawX,
      rawY
    };
  }

  updateCursor() {
    switch (this.currentTool) {
      case 'wall': this.canvas.style.cursor = 'crosshair'; break;
      case 'router': this.canvas.style.cursor = 'copy'; break;
      case 'room': this.canvas.style.cursor = 'crosshair'; break;
      case 'erase': this.canvas.style.cursor = 'no-drop'; break;
      case 'select': this.canvas.style.cursor = this.hoveredObject ? 'grab' : 'crosshair'; break;
      case 'pan': this.canvas.style.cursor = this.isPanning ? 'grabbing' : 'grab'; break;
      default: this.canvas.style.cursor = 'default';
    }
    if (this.isDragging) this.canvas.style.cursor = 'grabbing';
  }

  setupEventListeners() {
    window.addEventListener('resize', () => {
      this.initCanvasSize();
      this.render();
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.canvas.setPointerCapture) {
        try { this.canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      }
      this.handleMouseDown(e);
    });
    this.canvas.addEventListener('pointermove', (e) => this.handleMouseMove(e));
    this.canvas.addEventListener('pointerup', (e) => this.handleMouseUp(e));
    this.canvas.addEventListener('pointercancel', (e) => this.handleMouseUp(e));
    this.canvas.addEventListener('pointerleave', () => this.handleMouseLeave());
    this.canvas.addEventListener('dblclick', (e) => this.handleDoubleClick(e));
    
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const zoomAmount = e.deltaY > 0 ? 0.9 : 1.1;
      const newZoom = Math.min(Math.max(0.2, this.zoom * zoomAmount), 5.0);
      
      const rect = this.canvas.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;
      
      this.panX = mouseX - (mouseX - this.panX) * (newZoom / this.zoom);
      this.panY = mouseY - (mouseY - this.panY) * (newZoom / this.zoom);
      this.zoom = newZoom;
      this.render();
    });
    
    // Disable context menu to use right-click for quick delete/undo point
    this.canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (this.currentTool === 'pan') return;
      if (this.isDrawingRoom && this.tempRoomPoints.length > 0) {
        this.tempRoomPoints.pop();
        if (this.tempRoomPoints.length === 0) {
          this.isDrawingRoom = false;
          this.canvas.style.cursor = 'text'; // Reset cursor
        }
        this.render();
        return;
      }
      const coords = this.getCanvasCoords(e);
      this.eraseNearestObject(coords.rawX, coords.rawY);
    });
    
    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.key === 'Escape') this.cancelDrawing();
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (this.selectedItems.length > 0) this.deleteSelected();
        else if (this.hoverPoint) this.eraseNearestObject(this.hoverPoint.rawX, this.hoverPoint.rawY);
      }
    });
  }

  handleMouseDown(e) {
    if (this.currentTool === 'pan' || e.button === 1 || (e.button === 0 && e.shiftKey)) {
      this.isPanning = true;
      this.panStartX = e.clientX - this.panX;
      this.panStartY = e.clientY - this.panY;
      this.canvas.style.cursor = 'grabbing';
      return;
    }
    if (e.button !== 0) return; // Ignore right-clicks or middle-clicks for drawing

    const coords = this.getCanvasCoords(e);

    if (this.currentTool === 'wall') {
      if (!this.isDrawingWall) {
        this.isDrawingWall = true;
        this.wallStart = { x: coords.x, y: coords.y };
        this.tempWallEnd = { x: coords.x, y: coords.y };
      } else {
        // Complete wall segment
        if (coords.x !== this.wallStart.x || coords.y !== this.wallStart.y) {
          this.walls.push({
            x1: this.wallStart.x,
            y1: this.wallStart.y,
            x2: coords.x,
            y2: coords.y,
            type: this.currentMaterial
          });
        }
        // Stop drawing after completing one wall segment
        this.isDrawingWall = false;
        this.wallStart = null;
        this.tempWallEnd = null;
        this.commitHistory();
        this.recalculateSimulation();
      }
    } else if (this.currentTool === 'router') {
      // Place new router or move existing
      const isFirst = this.routers.length === 0;
      this.routers.push({
        id: 'router-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
        name: isFirst ? 'Ana Router' : `Mesh Nod ${this.routers.length + 1}`,
        x: coords.x,
        y: coords.y,
        isMain: isFirst
      });
      this.commitHistory();
      this.recalculateSimulation();
      if (window.showToast) window.showToast(isFirst ? 'Ana modem yerleştirildi.' : 'Mesh nod eklendi.', 'success', 2000);
    } else if (this.currentTool === 'room') {
      if (!this.isDrawingRoom) {
        this.isDrawingRoom = true;
        this.tempRoomPoints = [{ x: coords.x, y: coords.y }];
        this.canvas.style.cursor = 'crosshair';
      } else {
        const firstPt = this.tempRoomPoints[0];
        const dist = Math.hypot(coords.x - firstPt.x, coords.y - firstPt.y);
        if (dist < 20 && this.tempRoomPoints.length >= 3) {
          this.finishRoomPolygon();
        } else {
          this.tempRoomPoints.push({ x: coords.x, y: coords.y });
        }
      }
      this.render();
    } else if (this.currentTool === 'select') {
      if (this.hoveredObject) {
        // If hovered object isn't in selection, clear selection and select only it
        const alreadySelected = this.selectedItems.find(s => s.type === this.hoveredObject.type && s.item === this.hoveredObject.item);
        if (!alreadySelected) {
          this.selectedItems = [this.hoveredObject];
        }
        
        this.isDragging = true;
        this._dragMoved = false;
        this.dragStartX = coords.x;
        this.dragStartY = coords.y;

        // Save original positions of all selected items for offset calculation
        this.dragInitialState = this.selectedItems.map(s => {
          if (s.type === 'router') {
            return { type: s.type, item: s.item, x: s.item.x, y: s.item.y };
          } else if (s.type === 'room') {
            if (s.item.points) {
              return { type: s.type, item: s.item, points: s.item.points.map(p => ({x: p.x, y: p.y})) };
            } else {
              return { type: s.type, item: s.item, x: s.item.x, y: s.item.y };
            }
          } else {
            return { type: s.type, item: s.item, x1: s.item.x1, y1: s.item.y1, x2: s.item.x2, y2: s.item.y2 };
          }
        });
      } else {
        // Clicked on empty space, start box selection
        this.selectedItems = [];
        this.isSelectingBox = true;
        this.selectionBoxStart = { x: coords.rawX, y: coords.rawY };
        this.selectionBoxEnd = { x: coords.rawX, y: coords.rawY };
      }
    }
  }

  handleMouseMove(e) {
    if (this.isPanning) {
      this.panX = e.clientX - this.panStartX;
      this.panY = e.clientY - this.panStartY;
      this.render();
      return;
    }
    
    const coords = this.getCanvasCoords(e);
    this.hoverPoint = coords;

    // Detect hovered object for highlighting & cursors
    this.detectHoveredObject(coords.rawX, coords.rawY);
    this.updateCursor();

    if (this.isDrawingWall) {
      this.tempWallEnd = { x: coords.x, y: coords.y };
      this.render();
    } else if (this.isDrawingRoom) {
      this.tempMousePos = { x: coords.x, y: coords.y };
      this.render();
    } else if (this.isDragging && this.dragInitialState) {
      const dx = coords.x - this.dragStartX;
      const dy = coords.y - this.dragStartY;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) this._dragMoved = true;

      this.dragInitialState.forEach(orig => {
        if (orig.type === 'router') {
          orig.item.x = orig.x + dx;
          orig.item.y = orig.y + dy;
        } else if (orig.type === 'room') {
          if (orig.points) {
            for (let i = 0; i < orig.item.points.length; i++) {
              orig.item.points[i].x = orig.points[i].x + dx;
              orig.item.points[i].y = orig.points[i].y + dy;
            }
          } else {
            orig.item.x = orig.x + dx;
            orig.item.y = orig.y + dy;
          }
        } else if (orig.type === 'wall') {
          orig.item.x1 = orig.x1 + dx;
          orig.item.y1 = orig.y1 + dy;
          orig.item.x2 = orig.x2 + dx;
          orig.item.y2 = orig.y2 + dy;
        }
      });
      this.render(); // Yüksek performansı korumak için sadece çizimi güncelle (Simülasyon mouse bırakılınca hesaplanacak)
    } else if (this.isSelectingBox) {
      this.selectionBoxEnd = { x: coords.rawX, y: coords.rawY };
      this.render();
    } else {
      this.render();
    }

    // Update Live Mouse Probe Inspector Card
    if (this.gridData && this.simBounds && window.updateLiveInspector && this.currentTool !== 'wall' && this.currentTool !== 'erase') {
      const res = this.getResolution();
      const col = Math.floor((coords.rawX - this.simBounds.minX) / res);
      const row = Math.floor((coords.rawY - this.simBounds.minY) / res);

      if (row >= 0 && row < this.gridData.length && col >= 0 && col < this.gridData[0].length) {
        const rssi = this.gridData[row][col];
        window.updateLiveInspector(rssi, coords.rawX, coords.rawY);
      }
    } else if (window.hideLiveInspector) {
      window.hideLiveInspector();
    }
  }

  handleMouseUp(e) {
    if (this.isPanning) {
      this.isPanning = false;
      this.updateCursor();
      return;
    }
    if (this.isDragging) {
      const wasMoved = this._dragMoved;
      this.isDragging = false;
      this._dragMoved = false;
      this.dragInitialState = null;
      if (wasMoved) this.commitHistory();
      this.recalculateSimulation();
    } else if (this.isSelectingBox) {
      this.isSelectingBox = false;
      
      const minX = Math.min(this.selectionBoxStart.x, this.selectionBoxEnd.x);
      const maxX = Math.max(this.selectionBoxStart.x, this.selectionBoxEnd.x);
      const minY = Math.min(this.selectionBoxStart.y, this.selectionBoxEnd.y);
      const maxY = Math.max(this.selectionBoxStart.y, this.selectionBoxEnd.y);

      this.selectedItems = [];

      this.routers.forEach(r => {
        if (r.x >= minX && r.x <= maxX && r.y >= minY && r.y <= maxY) this.selectedItems.push({ type: 'router', item: r });
      });
      this.rooms.forEach(r => {
        if (r.points && r.points.length > 0) {
          let pMinX = r.points[0].x, pMaxX = r.points[0].x, pMinY = r.points[0].y, pMaxY = r.points[0].y;
          r.points.forEach(p => {
             pMinX = Math.min(pMinX, p.x); pMaxX = Math.max(pMaxX, p.x);
             pMinY = Math.min(pMinY, p.y); pMaxY = Math.max(pMaxY, p.y);
          });
          if (pMinX <= maxX && pMaxX >= minX && pMinY <= maxY && pMaxY >= minY) this.selectedItems.push({ type: 'room', item: r });
        } else if (r.x1 !== undefined) {
          if (r.x1 <= maxX && r.x2 >= minX && r.y1 <= maxY && r.y2 >= minY) this.selectedItems.push({ type: 'room', item: r });
        } else {
          if (r.x >= minX && r.x <= maxX && r.y >= minY && r.y <= maxY) this.selectedItems.push({ type: 'room', item: r });
        }
      });
      this.walls.forEach(w => {
        const wallMinX = Math.min(w.x1, w.x2);
        const wallMaxX = Math.max(w.x1, w.x2);
        const wallMinY = Math.min(w.y1, w.y2);
        const wallMaxY = Math.max(w.y1, w.y2);
        if (wallMinX >= minX && wallMaxX <= maxX && wallMinY >= minY && wallMaxY <= maxY) {
          this.selectedItems.push({ type: 'wall', item: w });
        }
      });

      this.selectionBoxStart = null;
      this.selectionBoxEnd = null;
      this.render();
    }
  }

  handleMouseLeave() {
    if (!this.isPanning && !this.isDragging) this.updateCursor();
    if (window.hideLiveInspector) window.hideLiveInspector();
  }

  async handleDoubleClick(e) {
    const coords = this.getCanvasCoords(e);
    this.detectHoveredObject(coords.rawX, coords.rawY);
    if (!this.hoveredObject) return;
    if (this.hoveredObject.type === 'room') {
      const index = this.rooms.indexOf(this.hoveredObject.item);
      await this.renameRoomDialog(index);
    } else if (this.hoveredObject.type === 'router') {
      await this.renameRouterDialog(this.hoveredObject.item.id);
    }
  }

  // Cancel active wall drawing with Escape key
  cancelDrawing() {
    this.isDrawingWall = false;
    this.wallStart = null;
    this.tempWallEnd = null;
    this.isDrawingRoom = false;
    this.tempRoomPoints = [];
    this.tempMousePos = null;
    this.render();
  }

  isPointInPolygon(px, py, points) {
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      let xi = points[i].x, yi = points[i].y;
      let xj = points[j].x, yj = points[j].y;
      let intersect = ((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  detectHoveredObject(x, y) {
    this.hoveredObject = null;
    for (let r of this.routers) {
      if (Math.hypot(r.x - x, r.y - y) < 20) {
        this.hoveredObject = { type: 'router', item: r };
        return;
      }
    }
    for (let w of this.walls) {
      if (this.pointToSegmentDistance(x, y, w.x1, w.y1, w.x2, w.y2) < 12) {
        this.hoveredObject = { type: 'wall', item: w };
        return;
      }
    }
    for (let r of this.rooms) {
      if (r.points && r.points.length >= 3) {
        if (this.isPointInPolygon(x, y, r.points)) {
          this.hoveredObject = { type: 'room', item: r };
          return;
        }
      } else if (r.x1 !== undefined) {
        if (x >= r.x1 && x <= r.x2 && y >= r.y1 && y <= r.y2) {
          this.hoveredObject = { type: 'room', item: r };
          return;
        }
      } else if (Math.hypot(r.x - x, r.y - y) < 25) {
        this.hoveredObject = { type: 'room', item: r };
        return;
      }
    }
  }

  eraseNearestObject(x, y) {
    // 1. Check routers
    for (let i = 0; i < this.routers.length; i++) {
      if (Math.hypot(this.routers[i].x - x, this.routers[i].y - y) < 20) {
        this.routers.splice(i, 1);
        // If main router deleted, assign main to first remaining
        if (this.routers.length > 0 && !this.routers.some(r => r.isMain)) this.routers[0].isMain = true;
        this.selectedItems = [];
        this.commitHistory();
        this.recalculateSimulation();
        return;
      }
    }

    // 2. Check walls
    for (let i = 0; i < this.walls.length; i++) {
      const w = this.walls[i];
      const dist = this.pointToSegmentDistance(x, y, w.x1, w.y1, w.x2, w.y2);
      if (dist < 12) {
        this.walls.splice(i, 1);
        this.commitHistory();
        this.recalculateSimulation();
        return;
      }
    }

    // 3. Check room labels
    for (let i = 0; i < this.rooms.length; i++) {
      const r = this.rooms[i];
      if (r.points && r.points.length >= 3) {
        if (this.isPointInPolygon(x, y, r.points)) {
          this.rooms.splice(i, 1);
          this.commitHistory();
          this.recalculateSimulation();
          return;
        }
      } else if (r.x1 !== undefined) {
        if (x >= r.x1 && x <= r.x2 && y >= r.y1 && y <= r.y2) {
          this.rooms.splice(i, 1);
          this.commitHistory();
          this.recalculateSimulation();
          return;
        }
      } else if (Math.hypot(r.x - x, r.y - y) < 25) {
        this.rooms.splice(i, 1);
        this.commitHistory();
        this.recalculateSimulation();
        return;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Undo / redo history
  // ---------------------------------------------------------------------------
  getSnapshot() {
    return {
      walls: JSON.parse(JSON.stringify(this.walls)),
      routers: JSON.parse(JSON.stringify(this.routers)),
      rooms: JSON.parse(JSON.stringify(this.rooms))
    };
  }

  initHistory() {
    this.history = [this.getSnapshot()];
    this.historyIndex = 0;
    this.updateHistoryButtons();
  }

  commitHistory() {
    const snapshot = this.getSnapshot();
    const current = this.history[this.historyIndex];
    if (current && JSON.stringify(current) === JSON.stringify(snapshot)) return;
    this.history = this.history.slice(0, this.historyIndex + 1);
    this.history.push(snapshot);
    if (this.history.length > this.maxHistory) this.history.shift();
    this.historyIndex = this.history.length - 1;
    this.updateHistoryButtons();
  }

  applySnapshot(snapshot) {
    this.walls = JSON.parse(JSON.stringify(snapshot.walls || []));
    this.routers = JSON.parse(JSON.stringify(snapshot.routers || []));
    this.rooms = JSON.parse(JSON.stringify(snapshot.rooms || []));
    this.selectedItems = [];
    this.cancelDrawing();
    this.recalculateSimulation();
  }

  undo() {
    if (this.historyIndex <= 0) return;
    this.historyIndex--;
    this.applySnapshot(this.history[this.historyIndex]);
    this.updateHistoryButtons();
    if (window.showToast) window.showToast('Son işlem geri alındı.', 'info', 1600);
  }

  redo() {
    if (this.historyIndex >= this.history.length - 1) return;
    this.historyIndex++;
    this.applySnapshot(this.history[this.historyIndex]);
    this.updateHistoryButtons();
    if (window.showToast) window.showToast('İşlem yeniden uygulandı.', 'info', 1600);
  }

  updateHistoryButtons() {
    const undoBtn = document.getElementById('btnUndo');
    const redoBtn = document.getElementById('btnRedo');
    if (undoBtn) undoBtn.disabled = this.historyIndex <= 0;
    if (redoBtn) redoBtn.disabled = this.historyIndex >= this.history.length - 1;
  }

  // ---------------------------------------------------------------------------
  // Project state (save / load / clear)
  // ---------------------------------------------------------------------------
  getProjectData() {
    return this.getSnapshot();
  }

  loadProjectData(data) {
    const plan = data && data.plan ? data.plan : data;
    if (!plan || !Array.isArray(plan.walls) || !Array.isArray(plan.routers) || !Array.isArray(plan.rooms)) {
      throw new Error('Geçersiz proje dosyası: walls, routers ve rooms alanları gerekli.');
    }

    this.walls = JSON.parse(JSON.stringify(plan.walls))
      .filter(w => w && Number.isFinite(Number(w.x1)) && Number.isFinite(Number(w.y1)) && Number.isFinite(Number(w.x2)) && Number.isFinite(Number(w.y2)))
      .map(w => ({ x1: Number(w.x1), y1: Number(w.y1), x2: Number(w.x2), y2: Number(w.y2), type: w.type || 'concrete' }));

    this.routers = JSON.parse(JSON.stringify(plan.routers))
      .filter(r => r && Number.isFinite(Number(r.x)) && Number.isFinite(Number(r.y)))
      .map((r, i) => ({
        id: r.id || `router-${Date.now()}-${i}`,
        name: r.name || (i === 0 ? 'Ana Router' : `Mesh Nod ${i}`),
        x: Number(r.x),
        y: Number(r.y),
        isMain: !!r.isMain
      }));
    if (this.routers.length > 0 && !this.routers.some(r => r.isMain)) this.routers[0].isMain = true;

    this.rooms = JSON.parse(JSON.stringify(plan.rooms))
      .filter(r => r && typeof r.name === 'string')
      .map(r => {
        if (Array.isArray(r.points)) {
          const points = r.points
            .filter(p => p && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y)))
            .map(p => ({ x: Number(p.x), y: Number(p.y) }));
          return points.length >= 3 ? { name: r.name, points } : null;
        }
        if (Number.isFinite(Number(r.x1)) && Number.isFinite(Number(r.y1)) &&
            Number.isFinite(Number(r.x2)) && Number.isFinite(Number(r.y2))) {
          return { name: r.name, x1: Number(r.x1), y1: Number(r.y1), x2: Number(r.x2), y2: Number(r.y2) };
        }
        if (Number.isFinite(Number(r.x)) && Number.isFinite(Number(r.y))) {
          return { name: r.name, x: Number(r.x), y: Number(r.y) };
        }
        return null;
      })
      .filter(Boolean);
    this.selectedItems = [];
    this.currentPresetKey = 'custom';
    this.initHistory();
    this.recalculateSimulation();
  }

  clearAll() {
    this.walls = [];
    this.routers = [];
    this.rooms = [];
    this.selectedItems = [];
    this.currentPresetKey = 'custom';
    this.cancelDrawing();
    this.initHistory();
    this.recalculateSimulation();
  }

  getPlanBounds() {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const add = (x, y) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    };
    this.walls.forEach(w => { add(w.x1, w.y1); add(w.x2, w.y2); });
    this.routers.forEach(r => add(r.x, r.y));
    this.rooms.forEach(r => {
      if (r.points && r.points.length) r.points.forEach(p => add(p.x, p.y));
      else if (r.x1 !== undefined) { add(r.x1, r.y1); add(r.x2, r.y2); }
      else add(r.x, r.y);
    });
    if (!Number.isFinite(minX)) return null;
    return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
  }

  fitView() {
    const b = this.getPlanBounds();
    if (!b) {
      this.resetView();
      return;
    }
    const pad = 80;
    const zoomX = this.canvas.width / Math.max(1, b.width + pad * 2);
    const zoomY = this.canvas.height / Math.max(1, b.height + pad * 2);
    this.zoom = Math.max(0.2, Math.min(2.5, Math.min(zoomX, zoomY)));
    this.panX = this.canvas.width / 2 - (b.minX + b.width / 2) * this.zoom;
    this.panY = this.canvas.height / 2 - (b.minY + b.height / 2) * this.zoom;
    this.render();
  }

  getResolution() {
    return this.activeResolution || this.gridResolution;
  }

  // ---------------------------------------------------------------------------
  // Router & room management
  // ---------------------------------------------------------------------------
  getRouterById(id) {
    return this.routers.find(r => r.id === id) || null;
  }

  renameRouterById(id, name) {
    const router = this.getRouterById(id);
    if (!router) return;
    const clean = String(name || '').trim();
    if (!clean) return;
    router.name = clean;
    this.commitHistory();
    this.recalculateSimulation();
  }

  async renameRouterDialog(id) {
    const router = this.getRouterById(id);
    if (!router || !window.showPrompt) return;
    const name = await window.showPrompt({
      title: 'Modem Adını Düzenle',
      label: 'Modem / Mesh nod adı',
      value: router.name,
      confirmText: 'Kaydet'
    });
    if (name) this.renameRouterById(id, name);
  }

  setMainRouter(id) {
    const router = this.getRouterById(id);
    if (!router || router.isMain) return;
    this.routers.forEach(r => { r.isMain = false; });
    router.isMain = true;
    this.commitHistory();
    this.recalculateSimulation();
    if (window.showToast) window.showToast(`"${router.name}" ana router yapıldı.`, 'success', 2200);
  }

  deleteRouterById(id) {
    const index = this.routers.findIndex(r => r.id === id);
    if (index === -1) return;
    const wasMain = this.routers[index].isMain;
    this.routers.splice(index, 1);
    if (wasMain && this.routers.length > 0) this.routers[0].isMain = true;
    this.selectedItems = [];
    this.commitHistory();
    this.recalculateSimulation();
  }

  centerOnRouter(id) {
    const router = this.getRouterById(id);
    if (!router) return;
    this.panX = this.canvas.width / 2 - router.x * this.zoom;
    this.panY = this.canvas.height / 2 - router.y * this.zoom;
    this.render();
  }

  moveMainRouter(x, y) {
    const main = this.routers.find(r => r.isMain) || this.routers[0];
    if (!main) return;
    main.x = Number(x);
    main.y = Number(y);
    this.commitHistory();
    this.recalculateSimulation();
    if (window.showToast) window.showToast('Ana router önerilen konuma taşındı.', 'success', 2600);
  }

  async renameRoomDialog(index) {
    const room = this.rooms[index];
    if (!room || !window.showPrompt) return;
    const name = await window.showPrompt({
      title: 'Oda Adını Düzenle',
      label: 'Oda adı',
      value: room.name,
      confirmText: 'Kaydet'
    });
    if (name) {
      room.name = name;
      this.commitHistory();
      this.recalculateSimulation();
    }
  }

  deleteRoomByIndex(index) {
    if (index < 0 || index >= this.rooms.length) return;
    this.rooms.splice(index, 1);
    this.selectedItems = [];
    this.commitHistory();
    this.recalculateSimulation();
  }

  deleteSelected() {
    if (!this.selectedItems.length) return;
    this.selectedItems.forEach(sel => {
      if (sel.type === 'router') {
        const i = this.routers.indexOf(sel.item);
        if (i !== -1) this.routers.splice(i, 1);
      } else if (sel.type === 'wall') {
        const i = this.walls.indexOf(sel.item);
        if (i !== -1) this.walls.splice(i, 1);
      } else if (sel.type === 'room') {
        const i = this.rooms.indexOf(sel.item);
        if (i !== -1) this.rooms.splice(i, 1);
      }
    });
    if (this.routers.length > 0 && !this.routers.some(r => r.isMain)) this.routers[0].isMain = true;
    this.selectedItems = [];
    this.commitHistory();
    this.recalculateSimulation();
  }

  pointToSegmentDistance(px, py, x1, y1, x2, y2) {
    const l2 = (x2 - x1) ** 2 + (y2 - y1) ** 2;
    if (l2 === 0) return Math.hypot(px - x1, py - y1);
    let t = ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / l2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (x1 + t * (x2 - x1)), py - (y1 + t * (y2 - y1)));
  }

  // Main Graphics Render Loop
  render() {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    
    this.ctx.save();
    this.ctx.translate(this.panX, this.panY);
    this.ctx.scale(this.zoom, this.zoom);

    // 1. Draw Grid Lines
    this.drawGrid();

    // 2. Draw Wi-Fi Signal Heatmap Layer
    if (this.gridData && this.simBounds) {
      HeatmapRenderer.renderHeatmapGrid(
        this.ctx,
        this.gridData,
        this.simBounds.minX,
        this.simBounds.minY,
        this.simBounds.width,
        this.simBounds.height,
        this.getResolution(),
        this.colorPalette,
        this.heatmapOpacity
      );

      // Iso-lines / Contours
      if (this.showContours) {
        // Warning: renderContours might also need to be updated to support minX, minY
        // I will just disable them or assume they don't break. 
        // Actually, let's just let it be drawn at 0,0 for now or skip it if it's too complex.
        // Wait, I should update renderContours to also accept minX, minY if needed, but it uses ctx.save() so I can just translate!
        this.ctx.save();
        this.ctx.translate(this.simBounds.minX, this.simBounds.minY);
        HeatmapRenderer.renderContours(
          this.ctx,
          this.gridData,
          this.getResolution(),
          this.simBounds.width,
          this.simBounds.height
        );
        this.ctx.restore();
      }
    }

    // 3. Draw Signal Ray Paths (if enabled)
    if (this.showRays && this.routers.length > 0) {
      this.drawSignalRays();
    }

    // 4. Draw Floor Plan Walls
    this.drawWalls();

    // 5. Draw Temp Active Wall being drawn
    if (this.isDrawingWall && this.wallStart && this.tempWallEnd) {
      this.drawTempWall();
    }

    // 6. Draw Room Areas and Labels
    this.drawRooms();

    // 6.5 Draw Temp Active Room being drawn
    if (this.isDrawingRoom && this.tempRoomPoints.length > 0) {
      this.drawTempRoom();
    }

    // 7. Draw Router Icons & Pulses
    this.drawRouters();
    
    // 8. Draw box selection and active selected items
    this.drawSelectionOverlay();
    
    this.ctx.restore();
  }

  zoomIn() {
    this.zoom = Math.min(this.zoom * 1.2, 5.0);
    this.render();
  }

  zoomOut() {
    this.zoom = Math.max(this.zoom * 0.8, 0.2);
    this.render();
  }

  resetView() {
    this.zoom = 1.0;
    this.panX = 0;
    this.panY = 0;
    this.render();
  }

  drawSelectionOverlay() {
    // 1. Draw Marquee Box
    if (this.isSelectingBox && this.selectionBoxStart && this.selectionBoxEnd) {
      this.ctx.save();
      this.ctx.strokeStyle = '#06b6d4';
      this.ctx.fillStyle = 'rgba(6, 182, 212, 0.15)';
      this.ctx.lineWidth = 1;
      this.ctx.setLineDash([5, 5]);
      
      const x = this.selectionBoxStart.x;
      const y = this.selectionBoxStart.y;
      const w = this.selectionBoxEnd.x - x;
      const h = this.selectionBoxEnd.y - y;
      
      this.ctx.fillRect(x, y, w, h);
      this.ctx.strokeRect(x, y, w, h);
      this.ctx.restore();
    }

    // 2. Highlight Selected Items
    this.selectedItems.forEach(s => {
      this.ctx.save();
      this.ctx.strokeStyle = '#06b6d4';
      this.ctx.lineWidth = 2;
      this.ctx.setLineDash([4, 4]);
      this.ctx.beginPath();
      if (s.type === 'router') {
        this.ctx.arc(s.item.x, s.item.y, 25, 0, Math.PI * 2);
      } else if (s.type === 'room') {
        if (s.item.points) {
          this.ctx.moveTo(s.item.points[0].x, s.item.points[0].y);
          for (let i=1; i<s.item.points.length; i++) this.ctx.lineTo(s.item.points[i].x, s.item.points[i].y);
          this.ctx.closePath();
        } else if (s.item.x1 !== undefined) {
          this.ctx.rect(s.item.x1, s.item.y1, s.item.x2 - s.item.x1, s.item.y2 - s.item.y1);
        } else {
          this.ctx.arc(s.item.x, s.item.y, 25, 0, Math.PI * 2);
        }
      } else if (s.type === 'wall') {
        this.ctx.moveTo(s.item.x1, s.item.y1);
        this.ctx.lineTo(s.item.x2, s.item.y2);
      }
      this.ctx.stroke();
      this.ctx.restore();
    });
  }

  drawGrid() {
    this.ctx.save();
    
    // Draw a subtle outline around the floor plan.
    const plan = this.getPlanBounds();
    if (plan) {
      this.ctx.strokeStyle = 'rgba(56, 189, 248, 0.18)';
      this.ctx.lineWidth = 2;
      this.ctx.setLineDash([10, 10]);
      this.ctx.strokeRect(plan.minX - 20, plan.minY - 20, plan.width + 40, plan.height + 40);
      this.ctx.setLineDash([]);
    }

    // Calculate infinite grid bounds based on current zoom and pan
    const startX = Math.floor((-this.panX / this.zoom) / this.gridSize) * this.gridSize;
    const endX = startX + (this.canvas.width / this.zoom) + this.gridSize * 2;
    
    const startY = Math.floor((-this.panY / this.zoom) / this.gridSize) * this.gridSize;
    const endY = startY + (this.canvas.height / this.zoom) + this.gridSize * 2;

    this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
    this.ctx.lineWidth = 1;

    for (let x = startX; x < endX; x += this.gridSize) {
      this.ctx.beginPath();
      this.ctx.moveTo(x, startY);
      this.ctx.lineTo(x, endY);
      this.ctx.stroke();
    }

    for (let y = startY; y < endY; y += this.gridSize) {
      this.ctx.beginPath();
      this.ctx.moveTo(startX, y);
      this.ctx.lineTo(endX, y);
      this.ctx.stroke();
    }

    this.ctx.restore();
  }

  drawWalls() {
    const colors = {
      concrete: '#64748b',
      brick: '#d97706',
      drywall: '#cbd5e1',
      glass: '#38bdf8',
      door: '#b45309',
      steel_door: '#475569'
    };

    const strokeWidths = {
      concrete: 8,
      brick: 6,
      drywall: 4,
      glass: 3,
      door: 5,
      steel_door: 8
    };

    this.walls.forEach(w => {
      this.ctx.save();
      this.ctx.strokeStyle = colors[w.type] || '#ffffff';
      this.ctx.lineWidth = strokeWidths[w.type] || 5;
      this.ctx.lineCap = 'round';

      if (w.type === 'glass') {
        this.ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
        this.ctx.shadowColor = '#38bdf8';
        this.ctx.shadowBlur = 6;
      }

      // Highlight hovered wall
      if (this.hoveredObject && this.hoveredObject.type === 'wall' && this.hoveredObject.item === w) {
        this.ctx.shadowColor = '#fff';
        this.ctx.shadowBlur = 10;
        this.ctx.lineWidth = strokeWidths[w.type] ? strokeWidths[w.type] + 4 : 9;
      }

      this.ctx.beginPath();
      this.ctx.moveTo(w.x1, w.y1);
      this.ctx.lineTo(w.x2, w.y2);
      this.ctx.stroke();

      // Show length dimensions in meters
      if (this.showDimensions) {
        const distPx = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
        const distMeters = (distPx / 40).toFixed(1);
        const midX = (w.x1 + w.x2) / 2;
        const midY = (w.y1 + w.y2) / 2;
        
        // Background pill for dimensions
        this.ctx.shadowBlur = 0;
        this.ctx.font = '10px Inter';
        const txtWidth = this.ctx.measureText(`${distMeters}m`).width;
        this.ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
        this.ctx.fillRect(midX - txtWidth/2 - 4, midY - 14, txtWidth + 8, 16);

        this.ctx.fillStyle = '#cbd5e1';
        this.ctx.font = '10px Inter';
        this.ctx.textAlign = 'center';
        this.ctx.fillText(`${distMeters}m`, midX, midY - 3);

        if (this.showWallLabels && this.zoom >= 0.55 && this.walls.length <= 30) {
          const matNames = { concrete: 'Betonarme', brick: 'Tuğla', drywall: 'Alçıpan', glass: 'Cam', door: 'Kapı', steel_door: 'Çelik Kapı' };
          const freqEl = document.getElementById('freqSelect');
          const freqVal = parseFloat(freqEl ? freqEl.value : '5');
          const freqKey = freqVal >= 6 ? '6' : (freqVal >= 5 ? '5' : '2.4');
          const loss = window.MATERIAL_ATTENUATION && window.MATERIAL_ATTENUATION[w.type]
            ? window.MATERIAL_ATTENUATION[w.type][freqKey] : '';
          const segLen = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1;
          const nx = -(w.y2 - w.y1) / segLen;
          const ny = (w.x2 - w.x1) / segLen;
          const labelX = w.x1 + (w.x2 - w.x1) * 0.3 + nx * 13;
          const labelY = w.y1 + (w.y2 - w.y1) * 0.3 + ny * 13;
          this.ctx.fillStyle = 'rgba(226, 232, 240, 0.6)';
          this.ctx.font = '9px Inter';
          this.ctx.fillText(`${matNames[w.type] || w.type} · -${loss} dB`, labelX, labelY);
        }
      }

      this.ctx.restore();
    });
  }

  drawTempWall() {
    this.ctx.save();
    this.ctx.strokeStyle = '#06b6d4';
    this.ctx.lineWidth = 4;
    this.ctx.setLineDash([6, 6]);

    this.ctx.beginPath();
    this.ctx.moveTo(this.wallStart.x, this.wallStart.y);
    this.ctx.lineTo(this.tempWallEnd.x, this.tempWallEnd.y);
    this.ctx.stroke();

    // Measurement preview with elegant pill
    const distPx = Math.hypot(this.tempWallEnd.x - this.wallStart.x, this.tempWallEnd.y - this.wallStart.y);
    const distMeters = (distPx / 40).toFixed(1);
    
    const midX = (this.wallStart.x + this.tempWallEnd.x) / 2;
    const midY = (this.wallStart.y + this.tempWallEnd.y) / 2;

    this.ctx.font = 'bold 12px Space Grotesk';
    this.ctx.textAlign = 'center';
    const textWidth = this.ctx.measureText(`${distMeters}m`).width;
    this.ctx.fillStyle = 'rgba(6, 182, 212, 0.2)';
    this.ctx.fillRect(midX - textWidth/2 - 6, midY - 16, textWidth + 12, 20);

    this.ctx.fillStyle = '#06b6d4';
    this.ctx.textAlign = 'center';
    this.ctx.fillText(`${distMeters}m`, midX, midY - 2);

    this.ctx.restore();
  }

  drawSignalRays() {
    this.routers.forEach(router => {
      const rays = WifiSimulation.generateSignalRays(router, this.walls, 24);
      this.ctx.save();
      this.ctx.strokeStyle = 'rgba(6, 182, 212, 0.15)';
      this.ctx.lineWidth = 1;

      rays.forEach(ray => {
        this.ctx.beginPath();
        this.ctx.moveTo(ray.x1, ray.y1);
        this.ctx.lineTo(ray.x2, ray.y2);
        this.ctx.stroke();
      });

      this.ctx.restore();
    });
  }

  async finishRoomPolygon() {
    const points = this.tempRoomPoints.map(p => ({ x: p.x, y: p.y }));
    this.isDrawingRoom = false;
    this.tempRoomPoints = [];
    this.tempMousePos = null;
    this.render();

    if (points.length < 3) return;

    const suggested = `Oda ${this.rooms.length + 1}`;
    const name = window.showPrompt ? await window.showPrompt({
      title: 'Oda Etiketi Ekle',
      label: 'Oda adı',
      value: suggested,
      confirmText: 'Odayı Ekle'
    }) : prompt('Oda ismi:', suggested);

    const clean = String(name || '').trim();
    if (clean) {
      this.rooms.push({ name: clean, points });
      this.commitHistory();
      this.recalculateSimulation();
      if (window.showToast) window.showToast(`"${clean}" odası eklendi.`, 'success', 2200);
    }
  }

  drawTempRoom() {
    if (this.tempRoomPoints.length === 0) return;
    this.ctx.save();
    this.ctx.fillStyle = 'rgba(56, 189, 248, 0.15)';
    this.ctx.strokeStyle = '#38bdf8';
    this.ctx.lineWidth = 2;
    this.ctx.setLineDash([6, 6]);
    
    this.ctx.beginPath();
    this.ctx.moveTo(this.tempRoomPoints[0].x, this.tempRoomPoints[0].y);
    for (let i = 1; i < this.tempRoomPoints.length; i++) {
      this.ctx.lineTo(this.tempRoomPoints[i].x, this.tempRoomPoints[i].y);
    }
    if (this.tempMousePos) {
      this.ctx.lineTo(this.tempMousePos.x, this.tempMousePos.y);
    }
    this.ctx.stroke();

    if (this.tempRoomPoints.length > 1) {
      this.ctx.fill();
    }

    // Draw close circle helper on first point
    if (this.tempRoomPoints.length >= 3) {
       const firstPt = this.tempRoomPoints[0];
       this.ctx.beginPath();
       this.ctx.arc(firstPt.x, firstPt.y, 8, 0, Math.PI*2);
       this.ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
       this.ctx.fill();
    }

    this.ctx.restore();
  }

  drawRooms() {
    this.rooms.forEach(room => {
      this.ctx.save();
      
      let centerX = room.x;
      let centerY = room.y;
      
      if (room.points && room.points.length > 0) {
        this.ctx.beginPath();
        this.ctx.moveTo(room.points[0].x, room.points[0].y);
        let minX = room.points[0].x, maxX = room.points[0].x;
        let minY = room.points[0].y, maxY = room.points[0].y;
        
        for (let i = 1; i < room.points.length; i++) {
           this.ctx.lineTo(room.points[i].x, room.points[i].y);
           minX = Math.min(minX, room.points[i].x); maxX = Math.max(maxX, room.points[i].x);
           minY = Math.min(minY, room.points[i].y); maxY = Math.max(maxY, room.points[i].y);
        }
        this.ctx.closePath();
        
        centerX = (minX + maxX) / 2;
        centerY = (minY + maxY) / 2;
        
        this.ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
        this.ctx.strokeStyle = 'rgba(56, 189, 248, 0.4)';
        this.ctx.lineWidth = 1;
        this.ctx.setLineDash([4, 4]);
        
        if (this.hoveredObject && this.hoveredObject.type === 'room' && this.hoveredObject.item === room) {
           this.ctx.fillStyle = 'rgba(56, 189, 248, 0.15)';
        }
        
        this.ctx.fill();
        this.ctx.stroke();

      } else if (room.x1 !== undefined) {
        centerX = (room.x1 + room.x2) / 2;
        centerY = (room.y1 + room.y2) / 2;
        
        this.ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
        this.ctx.strokeStyle = 'rgba(56, 189, 248, 0.4)';
        this.ctx.lineWidth = 1;
        this.ctx.setLineDash([4, 4]);
        this.ctx.fillRect(room.x1, room.y1, room.x2 - room.x1, room.y2 - room.y1);
        this.ctx.strokeRect(room.x1, room.y1, room.x2 - room.x1, room.y2 - room.y1);
        
        if (this.hoveredObject && this.hoveredObject.type === 'room' && this.hoveredObject.item === room) {
           this.ctx.fillStyle = 'rgba(56, 189, 248, 0.15)';
           this.ctx.fillRect(room.x1, room.y1, room.x2 - room.x1, room.y2 - room.y1);
        }
      }

      this.ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      this.ctx.font = 'bold 12px Space Grotesk';
      this.ctx.textAlign = 'center';
      
      // Background pill for label
      const textWidth = this.ctx.measureText(room.name).width;
      this.ctx.fillStyle = 'rgba(15, 23, 42, 0.75)';
      this.ctx.fillRect(centerX - textWidth / 2 - 6, centerY - 12, textWidth + 12, 18);

      this.ctx.fillStyle = '#f3f4f6';
      this.ctx.fillText(room.name, centerX, centerY + 1);
      this.ctx.restore();
    });
  }

  drawRouters() {
    const time = Date.now() * 0.003;

    this.routers.forEach((r, idx) => {
      this.ctx.save();

      // Pulse ring animation
      const pulseSize = 15 + Math.sin(time + idx) * 5;
      this.ctx.strokeStyle = r.isMain ? 'rgba(6, 182, 212, 0.6)' : 'rgba(16, 185, 129, 0.6)';
      this.ctx.lineWidth = 2;
      this.ctx.beginPath();
      this.ctx.arc(r.x, r.y, pulseSize, 0, Math.PI * 2);
      this.ctx.stroke();

      // Router icon circle
      this.ctx.fillStyle = r.isMain ? '#06b6d4' : '#10b981';
      this.ctx.shadowColor = r.isMain ? '#06b6d4' : '#10b981';
      this.ctx.shadowBlur = 12;

      // Highlight hovered router
      if (this.hoveredObject && this.hoveredObject.type === 'router' && this.hoveredObject.item === r) {
        this.ctx.shadowColor = '#fff';
        this.ctx.shadowBlur = 20;
      }

      this.ctx.beginPath();
      this.ctx.arc(r.x, r.y, 10, 0, Math.PI * 2);
      this.ctx.fill();

      // Inner dot
      this.ctx.fillStyle = '#ffffff';
      this.ctx.shadowBlur = 0;
      this.ctx.beginPath();
      this.ctx.arc(r.x, r.y, 4, 0, Math.PI * 2);
      this.ctx.fill();

      // Router name label with background
      this.ctx.font = 'bold 11px Inter';
      this.ctx.textAlign = 'center';
      const nameWidth = this.ctx.measureText(r.name).width;
      this.ctx.fillStyle = 'rgba(15, 23, 42, 0.7)';
      this.ctx.fillRect(r.x - nameWidth/2 - 4, r.y + 14, nameWidth + 8, 14);

      this.ctx.fillStyle = '#f3f4f6';
      this.ctx.textAlign = 'center';
      this.ctx.fillText(r.name, r.x, r.y + 25);

      this.ctx.restore();
    });
  }
}
