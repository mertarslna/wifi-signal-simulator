/**
 * Main application orchestrator: controls, project files, shortcuts and UI wiring.
 */

document.addEventListener('DOMContentLoaded', () => {
  try {
    const manager = new WifiCanvasManager('wifiCanvas', 'canvasWrapper');
    window.canvasManager = manager;

    const $ = (id) => document.getElementById(id);

    const presetSelect = $('presetSelect');
    const freqSelect = $('freqSelect');
    const txPower = $('txPower');
    const txPowerVal = $('txPowerVal');
    const antennaGain = $('antennaGain');
    const antennaGainVal = $('antennaGainVal');
    const channelWidth = $('channelWidth');
    const heatmapOpacity = $('heatmapOpacity');
    const heatmapOpacityVal = $('heatmapOpacityVal');
    const colorPalette = $('colorPalette');
    const gridResolution = $('gridResolution');
    const gridResolutionVal = $('gridResolutionVal');
    const chkShowRays = $('chkShowRays');
    const chkShowContours = $('chkShowContours');
    const chkShowWalls = $('chkShowWalls');
    const chkSnapGrid = $('chkSnapGrid');
    const chkShowDimensions = $('chkShowDimensions');
    const projectFileInput = $('projectFileInput');
    const statusText = $('canvasStatusText');
    const leftSidebar = document.querySelector('.left-sidebar');
    const rightSidebar = document.querySelector('.right-sidebar');
    const sidebarScrim = $('sidebarScrim');

    const SETTINGS_KEY = 'wifi_simulator_settings_v2';

    const MATERIAL_SUFFIX = {
      concrete: '(Çok Yüksek Kayıp)',
      brick: '(Yüksek Kayıp)',
      drywall: '(Orta Kayıp)',
      glass: '(Minimum Kayıp)',
      door: '(Ahşap Kapı)',
      steel_door: '(Çok Yüksek Kayıp)'
    };

    // -----------------------------------------------------------------------
    // Settings persistence
    // -----------------------------------------------------------------------

    function getFreqKey() {
      const value = parseFloat(freqSelect ? freqSelect.value : '5');
      return value >= 6 ? '6' : (value >= 5 ? '5' : '2.4');
    }

    function updateTxPowerLabel() {
      if (!txPower || !txPowerVal) return;
      const value = Number(txPower.value);
      const mw = Math.round(Math.pow(10, value / 10));
      txPowerVal.textContent = `${value} dBm (${mw} mW)`;
    }

    function updateGainLabel() {
      if (antennaGain && antennaGainVal) antennaGainVal.textContent = `${antennaGain.value} dBi`;
    }

    function updateOpacityLabel() {
      if (heatmapOpacity && heatmapOpacityVal) heatmapOpacityVal.textContent = `%${heatmapOpacity.value}`;
    }

    function updateResolutionLabel() {
      if (!gridResolution || !gridResolutionVal) return;
      const value = parseInt(gridResolution.value, 10);
      gridResolutionVal.textContent = value <= 4
        ? `Ekstra Detaylı (${value}px)`
        : (value <= 7 ? `Detaylı (${value}px)` : `Hızlı (${value}px)`);
    }

    function updateFrequencyMaterialLabels() {
      const freqKey = getFreqKey();
      const attenuation = window.MATERIAL_ATTENUATION;
      Object.keys(MATERIAL_SUFFIX).forEach((material) => {
        const lossEl = document.querySelector(`.material-card[data-material="${material}"] .material-loss`);
        if (!lossEl || !attenuation || !attenuation[material]) return;
        lossEl.textContent = `-${attenuation[material][freqKey]} dB ${MATERIAL_SUFFIX[material]}`;
      });
    }

    function collectSettings() {
      return {
        version: 2,
        freq: freqSelect ? freqSelect.value : '5',
        txPower: txPower ? Number(txPower.value) : 20,
        antennaGain: antennaGain ? Number(antennaGain.value) : 5,
        channelWidth: channelWidth ? channelWidth.value : '80',
        material: manager.currentMaterial,
        opacity: heatmapOpacity ? Number(heatmapOpacity.value) : 70,
        palette: colorPalette ? colorPalette.value : 'classic',
        resolution: gridResolution ? Number(gridResolution.value) : 6,
        showRays: chkShowRays ? chkShowRays.checked : true,
        showContours: chkShowContours ? chkShowContours.checked : true,
        showWallLabels: chkShowWalls ? chkShowWalls.checked : true,
        snapGrid: chkSnapGrid ? chkSnapGrid.checked : true,
        showDimensions: chkShowDimensions ? chkShowDimensions.checked : true
      };
    }

    function saveSettings() {
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(collectSettings()));
      } catch (err) {
        // Storage can be blocked in private mode; the app still works.
      }
    }

    function loadSettings() {
      try {
        const raw = localStorage.getItem(SETTINGS_KEY);
        return raw ? JSON.parse(raw) : null;
      } catch (err) {
        return null;
      }
    }

    function applySettings(settings) {
      if (!settings) return;

      if (freqSelect && settings.freq) freqSelect.value = settings.freq;
      if (txPower && settings.txPower !== undefined && settings.txPower !== null) txPower.value = settings.txPower;
      if (antennaGain && settings.antennaGain !== undefined && settings.antennaGain !== null) antennaGain.value = settings.antennaGain;
      if (channelWidth && settings.channelWidth) channelWidth.value = settings.channelWidth;
      if (heatmapOpacity && settings.opacity !== undefined && settings.opacity !== null) heatmapOpacity.value = settings.opacity;
      if (colorPalette && settings.palette) colorPalette.value = settings.palette;
      if (gridResolution && settings.resolution !== undefined && settings.resolution !== null) gridResolution.value = settings.resolution;

      if (chkShowRays && settings.showRays !== undefined) chkShowRays.checked = !!settings.showRays;
      if (chkShowContours && settings.showContours !== undefined) chkShowContours.checked = !!settings.showContours;
      if (chkShowWalls && settings.showWallLabels !== undefined) chkShowWalls.checked = !!settings.showWallLabels;
      if (chkSnapGrid && settings.snapGrid !== undefined) chkSnapGrid.checked = !!settings.snapGrid;
      if (chkShowDimensions && settings.showDimensions !== undefined) chkShowDimensions.checked = !!settings.showDimensions;

      if (settings.material) {
        manager.currentMaterial = settings.material;
        document.querySelectorAll('.material-card').forEach((card) => {
          card.classList.toggle('active', card.getAttribute('data-material') === settings.material);
        });
        const radio = document.querySelector(`.material-card[data-material="${settings.material}"] input[type="radio"]`);
        if (radio) radio.checked = true;
      }

      if (heatmapOpacity) manager.heatmapOpacity = Number(heatmapOpacity.value) / 100;
      if (colorPalette) manager.colorPalette = colorPalette.value;
      if (gridResolution) manager.gridResolution = Number(gridResolution.value);
      if (chkShowRays) manager.showRays = chkShowRays.checked;
      if (chkShowContours) manager.showContours = chkShowContours.checked;
      if (chkShowWalls) manager.showWallLabels = chkShowWalls.checked;
      if (chkSnapGrid) manager.snapGrid = chkSnapGrid.checked;
      if (chkShowDimensions) manager.showDimensions = chkShowDimensions.checked;

      updateTxPowerLabel();
      updateGainLabel();
      updateOpacityLabel();
      updateResolutionLabel();
      updateFrequencyMaterialLabels();
    }

    let simulationTimer = null;
    function scheduleSimulation(delay = 140) {
      if (simulationTimer) clearTimeout(simulationTimer);
      simulationTimer = setTimeout(() => manager.recalculateSimulation(), delay);
    }

    // -----------------------------------------------------------------------
    // Initial state & plan
    // -----------------------------------------------------------------------

    applySettings(loadSettings());

    if (manager.loadFromLocalStorage()) {
      manager.recalculateSimulation();
      if (presetSelect) {
        const key = manager.currentPresetKey;
        const optionExists = key && Array.from(presetSelect.options).some(option => option.value === key);
        presetSelect.value = optionExists ? key : 'custom';
      }
    } else {
      manager.loadPreset('1plus1');
      if (presetSelect) presetSelect.value = '1plus1';
    }

    if (window.updateLegendGradient) window.updateLegendGradient();
    manager.fitView();

    // -----------------------------------------------------------------------
    // Sidebar tabs
    // -----------------------------------------------------------------------

    const tabBtns = document.querySelectorAll('.tab-btn');
    const tabContents = document.querySelectorAll('.tab-content');

    tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const tabId = btn.getAttribute('data-tab');
        tabBtns.forEach(b => b.classList.remove('active'));
        tabContents.forEach(c => c.classList.remove('active'));
        btn.classList.add('active');
        const targetTab = document.getElementById(tabId);
        if (targetTab) targetTab.classList.add('active');
      });
    });

    // -----------------------------------------------------------------------
    // Tools
    // -----------------------------------------------------------------------

    const toolStatus = {
      wall: 'Duvar çizmek için tıklayın; ikinci tıklama duvarı bitirir.',
      router: 'Modem / Mesh nod yerleştirmek için haritaya tıklayın.',
      room: 'Odanın köşelerine tıklayın. İlk noktaya tıklayarak odayı kapatın.',
      erase: 'Silmek istediğiniz duvar, oda veya modem üzerine tıklayın.',
      select: 'Nesneleri taşımak için sürükleyin. Boş alanda kutu seçimi yapabilirsiniz.',
      pan: 'Haritayı kaydırmak için sürükleyin.'
    };

    const toolBtns = document.querySelectorAll('.tool-btn');
    toolBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        toolBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const tool = btn.getAttribute('data-tool');
        manager.currentTool = tool;
        manager.updateCursor();
        if (statusText && toolStatus[tool]) statusText.textContent = toolStatus[tool];
      });
    });

    // Wall material selection
    const materialCards = document.querySelectorAll('.material-card');
    materialCards.forEach((card) => {
      card.addEventListener('click', () => {
        materialCards.forEach(c => c.classList.remove('active'));
        card.classList.add('active');
        manager.currentMaterial = card.getAttribute('data-material');
        saveSettings();
        const wallTool = $('toolWall');
        if (wallTool) wallTool.click();
      });
    });

    // -----------------------------------------------------------------------
    // Undo / redo
    // -----------------------------------------------------------------------

    const btnUndo = $('btnUndo');
    const btnRedo = $('btnRedo');
    if (btnUndo) btnUndo.addEventListener('click', () => manager.undo());
    if (btnRedo) btnRedo.addEventListener('click', () => manager.redo());

    // -----------------------------------------------------------------------
    // Wi-Fi parameters
    // -----------------------------------------------------------------------

    if (freqSelect) {
      freqSelect.addEventListener('change', () => {
        updateFrequencyMaterialLabels();
        saveSettings();
        scheduleSimulation(60);
      });
    }

    if (txPower) {
      txPower.addEventListener('input', () => {
        updateTxPowerLabel();
        saveSettings();
        scheduleSimulation();
      });
    }

    if (antennaGain) {
      antennaGain.addEventListener('input', () => {
        updateGainLabel();
        saveSettings();
        scheduleSimulation();
      });
    }

    if (channelWidth) {
      channelWidth.addEventListener('change', saveSettings);
    }

    const btnAddMesh = $('btnAddMesh');
    if (btnAddMesh) {
      btnAddMesh.addEventListener('click', () => {
        const routerTool = $('toolRouter');
        if (routerTool) routerTool.click();
        showToast('Mesh nod eklemek istediğiniz noktaya haritada tıklayın.', 'info', 4000);
      });
    }

    // -----------------------------------------------------------------------
    // Heatmap appearance
    // -----------------------------------------------------------------------

    if (heatmapOpacity) {
      heatmapOpacity.addEventListener('input', () => {
        updateOpacityLabel();
        manager.heatmapOpacity = Number(heatmapOpacity.value) / 100;
        manager.render();
        saveSettings();
      });
    }

    if (colorPalette) {
      colorPalette.addEventListener('change', () => {
        manager.colorPalette = colorPalette.value;
        manager.render();
        if (window.updateLegendGradient) window.updateLegendGradient();
        saveSettings();
      });
    }

    if (gridResolution) {
      gridResolution.addEventListener('input', () => {
        updateResolutionLabel();
        manager.gridResolution = parseInt(gridResolution.value, 10);
        saveSettings();
        scheduleSimulation(180);
      });
    }

    if (chkShowRays) {
      chkShowRays.addEventListener('change', () => {
        manager.showRays = chkShowRays.checked;
        manager.render();
        saveSettings();
      });
    }

    if (chkShowContours) {
      chkShowContours.addEventListener('change', () => {
        manager.showContours = chkShowContours.checked;
        manager.render();
        saveSettings();
      });
    }

    if (chkShowWalls) {
      chkShowWalls.addEventListener('change', () => {
        manager.showWallLabels = chkShowWalls.checked;
        manager.render();
        saveSettings();
      });
    }

    if (chkShowDimensions) {
      chkShowDimensions.addEventListener('change', () => {
        manager.showDimensions = chkShowDimensions.checked;
        manager.render();
        saveSettings();
      });
    }

    if (chkSnapGrid) {
      chkSnapGrid.addEventListener('change', () => {
        manager.snapGrid = chkSnapGrid.checked;
        saveSettings();
      });
    }

    // -----------------------------------------------------------------------
    // Canvas toolbar
    // -----------------------------------------------------------------------

    const btnZoomIn = $('btnZoomIn');
    const btnZoomOut = $('btnZoomOut');
    const btnResetView = $('btnResetView');
    if (btnZoomIn) btnZoomIn.addEventListener('click', () => manager.zoomIn());
    if (btnZoomOut) btnZoomOut.addEventListener('click', () => manager.zoomOut());
    if (btnResetView) {
      btnResetView.addEventListener('click', () => {
        manager.fitView();
        showToast('Görünüm plana sığdırıldı.', 'info', 1600);
      });
    }

    const btnSimulate = $('btnSimulate');
    if (btnSimulate) {
      btnSimulate.addEventListener('click', () => {
        manager.recalculateSimulation();
        showToast('Simülasyon yeniden hesaplandı.', 'success', 1600);
      });
    }

    // -----------------------------------------------------------------------
    // Project actions
    // -----------------------------------------------------------------------

    function saveProject() {
      try {
        const data = {
          app: 'wifi-signal-simulator',
          version: 2,
          savedAt: new Date().toISOString(),
          settings: collectSettings(),
          plan: manager.getProjectData()
        };
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `wifi-projesi-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showToast('Proje JSON dosyası indirildi.', 'success');
      } catch (err) {
        showToast(`Proje kaydedilemedi: ${err.message}`, 'error', 5000);
      }
    }

    async function newProject() {
      const ok = await showConfirm({
        title: 'Yeni proje başlat',
        message: 'Tüm duvarlar, odalar ve modemler silinecek. Görünüm ve sinyal ayarları korunur.',
        confirmText: 'Yeni Proje',
        danger: true
      });
      if (!ok) return;
      manager.clearAll();
      if (presetSelect) presetSelect.value = 'custom';
      saveSettings();
      manager.fitView();
      showToast('Yeni boş proje hazır. Başlamak için bir modem yerleştirin.', 'success', 3000);
    }

    async function clearProject() {
      const ok = await showConfirm({
        title: 'Haritayı temizle',
        message: 'Tüm çizimler, oda etiketleri ve modemler silinsin mi?',
        confirmText: 'Temizle',
        danger: true
      });
      if (!ok) return;
      manager.clearAll();
      if (presetSelect) presetSelect.value = 'custom';
      saveSettings();
      manager.fitView();
      showToast('Harita temizlendi.', 'success', 2200);
    }

    const btnNewProject = $('btnNewProject');
    const btnOpenProject = $('btnOpenProject');
    const btnSaveProject = $('btnSaveProject');
    const btnExport = $('btnExport');

    if (btnNewProject) btnNewProject.addEventListener('click', newProject);
    if (btnOpenProject && projectFileInput) btnOpenProject.addEventListener('click', () => projectFileInput.click());
    if (btnSaveProject) btnSaveProject.addEventListener('click', saveProject);

    if (projectFileInput) {
      projectFileInput.addEventListener('change', async (event) => {
        const file = event.target.files && event.target.files[0];
        if (!file) return;
        try {
          const text = await file.text();
          const data = JSON.parse(text);
          if (data.settings) {
            applySettings(data.settings);
            saveSettings();
          }
          manager.loadProjectData(data);
          if (presetSelect) presetSelect.value = 'custom';
          if (window.updateLegendGradient) window.updateLegendGradient();
          manager.fitView();
          showToast('Proje dosyası yüklendi.', 'success');
        } catch (err) {
          showToast(`Proje açılamadı: ${err.message}`, 'error', 5000);
        } finally {
          event.target.value = '';
        }
      });
    }

    if (btnExport) {
      btnExport.addEventListener('click', () => {
        window.exportHeatmapImage(manager.canvas);
        showToast('Isı haritası PNG olarak indirildi.', 'success', 2200);
      });
    }

    const btnClear = $('btnClear');
    if (btnClear) btnClear.addEventListener('click', clearProject);

    const btnReport = $('btnReport');
    const btnReportSide = $('btnReportSide');
    if (btnReport) btnReport.addEventListener('click', () => window.openReportModal());
    if (btnReportSide) btnReportSide.addEventListener('click', () => window.openReportModal());

    if (presetSelect) {
      presetSelect.addEventListener('change', () => {
        const value = presetSelect.value;
        if (value === 'custom') return;
        manager.loadPreset(value);
        manager.fitView();
        showToast('Hazır plan yüklendi.', 'success', 1800);
      });
    }

    // -----------------------------------------------------------------------
    // Router & room actions (delegated)
    // -----------------------------------------------------------------------

    document.addEventListener('click', async (event) => {
      const applyBtn = event.target.closest('[data-action="move-main-router"]');
      if (applyBtn) {
        manager.moveMainRouter(Number(applyBtn.dataset.x), Number(applyBtn.dataset.y));
        return;
      }

      const routerBtn = event.target.closest('[data-router-action]');
      if (routerBtn) {
        const id = routerBtn.dataset.routerId;
        const action = routerBtn.dataset.routerAction;
        if (action === 'main') {
          manager.setMainRouter(id);
        } else if (action === 'focus') {
          manager.centerOnRouter(id);
          if (window.innerWidth <= 1180) closeDrawers();
        } else if (action === 'rename') {
          manager.renameRouterDialog(id);
        } else if (action === 'delete') {
          const router = manager.getRouterById(id);
          const ok = await showConfirm({
            title: 'Modemi sil',
            message: `"${router ? router.name : 'Modem'}" haritadan silinsin mi?`,
            confirmText: 'Sil',
            danger: true
          });
          if (ok) manager.deleteRouterById(id);
        }
        return;
      }

      const roomBtn = event.target.closest('[data-room-action]');
      if (roomBtn) {
        const index = Number(roomBtn.dataset.roomIndex);
        const action = roomBtn.dataset.roomAction;
        if (action === 'rename') {
          manager.renameRoomDialog(index);
        } else if (action === 'delete') {
          const room = manager.rooms[index];
          const ok = await showConfirm({
            title: 'Odayı sil',
            message: `"${room ? room.name : 'Oda'}" etiketi silinsin mi?`,
            confirmText: 'Sil',
            danger: true
          });
          if (ok) manager.deleteRoomByIndex(index);
        }
      }
    });

    // -----------------------------------------------------------------------
    // Help
    // -----------------------------------------------------------------------

    function showHelp() {
      openModal({
        title: 'Yardım ve Klavye Kısayolları',
        body: `
          <div class="help-content">
            <h3>Klavye Kısayolları</h3>
            <ul class="help-list">
              <li><kbd>Ctrl</kbd> + <kbd>Z</kbd> <span>Geri al</span></li>
              <li><kbd>Ctrl</kbd> + <kbd>Y</kbd> <span>Yinele</span></li>
              <li><kbd>Ctrl</kbd> + <kbd>S</kbd> <span>Projeyi JSON olarak kaydet</span></li>
              <li><kbd>Ctrl</kbd> + <kbd>O</kbd> <span>Proje dosyası aç</span></li>
              <li><kbd>Ctrl</kbd> + <kbd>P</kbd> <span>Kapsama raporunu aç</span></li>
              <li><kbd>F</kbd> <span>Görünümü plana sığdır</span></li>
              <li><kbd>Delete</kbd> <span>Seçili nesneyi veya fare altındaki nesneyi sil</span></li>
              <li><kbd>Esc</kbd> <span>Çizimi iptal et, paneli kapat</span></li>
            </ul>
            <h3>Fare ve Dokunmatik</h3>
            <ul class="help-list">
              <li><span>Orta tuş veya <kbd>Shift</kbd> + sürükle: haritayı kaydır</span></li>
              <li><span>Tekerlek: yakınlaştır / uzaklaştır</span></li>
              <li><span>Sağ tık: fare altındaki nesneyi sil</span></li>
              <li><span>Çift tık: oda veya modem adını düzenle</span></li>
              <li><span>Gezdir aracı: dokunmatik ekranda kaydırma</span></li>
            </ul>
            <h3>Proje ve Rapor</h3>
            <p>Üst çubuktaki simgelerden projeyi JSON olarak kaydedebilir, daha sonra açabilirsiniz.
            Rapor ekranından PNG indirebilir veya tarayıcının yazdırma penceresinden PDF olarak kaydedebilirsiniz.
            Çalışmanız tarayıcıya otomatik olarak kaydedilir.</p>
          </div>
        `,
        footer: '<button class="btn btn-primary" data-modal-close>Anladım</button>'
      });
    }

    const btnHelp = $('btnHelp');
    if (btnHelp) btnHelp.addEventListener('click', showHelp);

    // -----------------------------------------------------------------------
    // Mobile side panels
    // -----------------------------------------------------------------------

    function closeDrawers() {
      if (leftSidebar) leftSidebar.classList.remove('open');
      if (rightSidebar) rightSidebar.classList.remove('open');
      if (sidebarScrim) sidebarScrim.classList.remove('show');
    }

    function toggleDrawer(which) {
      const target = which === 'left' ? leftSidebar : rightSidebar;
      const other = which === 'left' ? rightSidebar : leftSidebar;
      if (!target) return;
      if (other) other.classList.remove('open');
      const willOpen = !target.classList.contains('open');
      target.classList.toggle('open', willOpen);
      if (sidebarScrim) sidebarScrim.classList.toggle('show', willOpen);
      saveSettings();
    }

    const btnToggleLeft = $('btnToggleLeft');
    const btnToggleRight = $('btnToggleRight');
    if (btnToggleLeft) btnToggleLeft.addEventListener('click', () => toggleDrawer('left'));
    if (btnToggleRight) btnToggleRight.addEventListener('click', () => toggleDrawer('right'));
    if (sidebarScrim) sidebarScrim.addEventListener('click', closeDrawers);

    window.addEventListener('resize', () => {
      if (window.innerWidth > 1180) closeDrawers();
    });

    // -----------------------------------------------------------------------
    // Keyboard shortcuts
    // -----------------------------------------------------------------------

    function isTypingTarget(target) {
      if (!target) return false;
      const tag = target.tagName ? target.tagName.toLowerCase() : '';
      return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
    }

    function isModalOpen() {
      const root = $('modalRoot');
      return !!root && !root.classList.contains('hidden');
    }

    window.addEventListener('keydown', (event) => {
      if (isModalOpen()) return;

      if ((event.ctrlKey || event.metaKey) && !event.altKey) {
        const key = event.key.toLowerCase();
        if (key === 'z') {
          event.preventDefault();
          if (event.shiftKey) manager.redo();
          else manager.undo();
          return;
        }
        if (key === 'y') {
          event.preventDefault();
          manager.redo();
          return;
        }
        if (key === 's') {
          event.preventDefault();
          saveProject();
          return;
        }
        if (key === 'o') {
          event.preventDefault();
          if (projectFileInput) projectFileInput.click();
          return;
        }
        if (key === 'p') {
          event.preventDefault();
          window.openReportModal();
          return;
        }
      }

      if (isTypingTarget(event.target)) return;

      if (event.key === 'Escape') {
        closeDrawers();
        manager.cancelDrawing();
      } else if (event.key === 'f' || event.key === 'F') {
        manager.fitView();
      } else if (event.key === '?') {
        showHelp();
      }
    });

    // First-run hint
    try {
      if (!localStorage.getItem('wifi_simulator_visited')) {
        localStorage.setItem('wifi_simulator_visited', '1');
        setTimeout(() => {
          showToast('İpucu: bir odaya çift tıklayarak adını değiştirebilir, sağ tıkla nesne silebilirsiniz.', 'info', 6000);
        }, 900);
      }
    } catch (err) {
      // Storage may be unavailable; the hint is optional.
    }
  } catch (err) {
    console.error('Initialization Error:', err);
    if (window.showToast) {
      showToast(`Uygulama başlatılamadı: ${err.message}`, 'error', 8000);
    } else {
      alert(`Kritik Hata:\n\n${err.stack}`);
    }
  }
});
