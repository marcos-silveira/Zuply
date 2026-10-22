/**
 * Controlador Principal da Aplicação (Zuply Squoosh Batch)
 * - Painel flutuante idêntico ao Squoosh.app (Edit / Resize / Reduce Palette / Compress / Advanced settings)
 * - Persistência automática de todas as escolhas no localStorage (carrega ao abrir imagem)
 * - Gravação direta no sistema de arquivos via File System Access API + IndexedDB (ZERO abas abertas mesmo com 50+ imagens!)
 * - Ao finalizar o salvamento, retorna primeiro para a tela inicial e exibe o Toast de confirmação
 * Estritamente modular sem uso de `class`.
 */
const App = (function () {
    'use strict';

    const STORAGE_KEY = 'zuply_squoosh_preferences_v2';
    const IDB_NAME = 'zuply_squoosh_fs_db';
    const IDB_STORE = 'dir_handles';
    const IDB_KEY = 'default_output_dir';

    let items = [];
    let activeItemId = null;
    let syncAllImages = true;
    let advancedOpen = false;
    let debounceTimer = null;
    let idCounter = 1;
    let savedDirectoryHandle = null;
    let deferredInstallPrompt = null;

    /**
     * Registra o Service Worker e configura o botão de instalação PWA (beforeinstallprompt)
     */
    function initPwa() {
        if ('serviceWorker' in navigator) {
            window.addEventListener('load', function () {
                navigator.serviceWorker.register('./sw.js').catch(function () {
                    // Ignora erro caso aberto via protocolo file://
                });
            });
        }

        const btnInstallPwa = document.getElementById('btn-install-pwa');

        window.addEventListener('beforeinstallprompt', function (e) {
            e.preventDefault();
            deferredInstallPrompt = e;
            if (btnInstallPwa) {
                btnInstallPwa.classList.remove('hidden');
                btnInstallPwa.classList.add('flex');
            }
        });

        if (btnInstallPwa) {
            btnInstallPwa.addEventListener('click', async function () {
                if (!deferredInstallPrompt) return;
                deferredInstallPrompt.prompt();
                const choiceResult = await deferredInstallPrompt.userChoice;
                if (choiceResult && choiceResult.outcome === 'accepted') {
                    UI.showToast('Zuply Squoosh instalado como aplicativo!', 'success');
                }
                deferredInstallPrompt = null;
                btnInstallPwa.classList.add('hidden');
                btnInstallPwa.classList.remove('flex');
            });
        }

        window.addEventListener('appinstalled', function () {
            deferredInstallPrompt = null;
            if (btnInstallPwa) {
                btnInstallPwa.classList.add('hidden');
                btnInstallPwa.classList.remove('flex');
            }
        });
    }

    // Configuração base padrão (caso ainda não haja nada salvo no localStorage)
    function getFactoryDefaultSettings() {
        return {
            format: 'mozjpeg',
            quality: 75,
            lossless: false,
            resizeEnabled: false,
            resizeMethod: 'lanczos3',
            resizePreset: '100',
            width: 1920,
            height: 1080,
            maintainAspect: true,
            fitMethod: 'stretch',
            rotate: 0,
            flipH: false,
            flipV: false,
            reducePalette: false,
            paletteColors: 64,
            dithering: 50,
            colorSpace: 'ycbcr',
            effort: 4,
            smoothing: 0,
            sharpen: 0,
            alphaQuality: 100,
            chromaSubsampling: '420',
            quantTable: 'annex-k',
            progressive: true,
            optimizeHuffman: true,
            matteColor: '#ffffff'
        };
    }

    let globalSavedSettings = getFactoryDefaultSettings();

    /**
     * Abre o banco IndexedDB para persistir a pasta de destino escolhida pelo usuário
     */
    function openHandleDatabase() {
        return new Promise(function (resolve, reject) {
            if (!window.indexedDB) {
                resolve(null);
                return;
            }
            const req = window.indexedDB.open(IDB_NAME, 1);
            req.onupgradeneeded = function (e) {
                const db = e.target.result;
                if (!db.objectStoreNames.contains(IDB_STORE)) {
                    db.createObjectStore(IDB_STORE);
                }
            };
            req.onsuccess = function (e) {
                resolve(e.target.result);
            };
            req.onerror = function () {
                resolve(null);
            };
        });
    }

    /**
     * Recupera a pasta de destino salva anteriormente no IndexedDB
     */
    async function loadDirectoryHandleFromIdb() {
        try {
            const db = await openHandleDatabase();
            if (!db) return null;
            return await new Promise(function (resolve) {
                const tx = db.transaction(IDB_STORE, 'readonly');
                const store = tx.objectStore(IDB_STORE);
                const getReq = store.get(IDB_KEY);
                getReq.onsuccess = function () {
                    resolve(getReq.result || null);
                };
                getReq.onerror = function () {
                    resolve(null);
                };
            });
        } catch (e) {
            return null;
        }
    }

    /**
     * Salva a pasta de destino escolhida no IndexedDB para reutilizar nos próximos lotes
     */
    async function saveDirectoryHandleToIdb(dirHandle) {
        try {
            const db = await openHandleDatabase();
            if (!db) return;
            await new Promise(function (resolve) {
                const tx = db.transaction(IDB_STORE, 'readwrite');
                const store = tx.objectStore(IDB_STORE);
                store.put(dirHandle, IDB_KEY);
                tx.oncomplete = function () { resolve(); };
                tx.onerror = function () { resolve(); };
            });
        } catch (e) {
            // Ignora falha de persistência de handle
        }
    }

    /**
     * Atualiza o botão superior que mostra qual pasta de destino está configurada
     */
    function updateFolderButtonDisplay() {
        const labelEl = document.getElementById('label-btn-change-folder');
        if (!labelEl) return;
        if (savedDirectoryHandle && savedDirectoryHandle.name) {
            labelEl.textContent = `Pasta: ${savedDirectoryHandle.name} (Trocar)`;
        } else {
            labelEl.textContent = 'Escolher Pasta de Destino';
        }
    }

    /**
     * Carrega as preferências salvas no localStorage ao iniciar a página
     */
    function loadPreferencesFromStorage() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return;
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
                if (typeof parsed.syncAllImages === 'boolean') {
                    syncAllImages = parsed.syncAllImages;
                }
                if (typeof parsed.advancedOpen === 'boolean') {
                    advancedOpen = parsed.advancedOpen;
                }
                if (parsed.settings && typeof parsed.settings === 'object') {
                    globalSavedSettings = Object.assign(getFactoryDefaultSettings(), parsed.settings);
                }
            }
        } catch (e) {
            // Ignora erro de leitura de storage
        }
    }

    /**
     * Salva imediatamente as configurações escolhidas pelo usuário no localStorage
     */
    function savePreferencesToStorage(sourceSettings) {
        if (sourceSettings) {
            globalSavedSettings = Object.assign({}, globalSavedSettings, sourceSettings);
        }
        try {
            const payload = {
                syncAllImages: syncAllImages,
                advancedOpen: advancedOpen,
                settings: globalSavedSettings,
                updatedAt: Date.now()
            };
            localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
            flashSavedIndicator();
        } catch (e) {
            // Ignora erro de quota
        }
        updateDownloadButtonsLabels();
    }

    /**
     * Pisca sutilmente o indicador "✓ Salvo no navegador" para confirmar a gravação no localStorage
     */
    function flashSavedIndicator() {
        const el = document.getElementById('storage-saved-indicator');
        if (!el) return;
        el.textContent = '✓ Salvo no navegador';
        el.classList.add('scale-105', 'text-emerald-300');
        setTimeout(function () {
            el.classList.remove('scale-105', 'text-emerald-300');
        }, 300);
    }

    /**
     * Cria o objeto de configurações para uma nova imagem carregada herdando tudo do localStorage
     */
    function createSettingsForNewImage(origWidth, origHeight) {
        const s = Object.assign({}, globalSavedSettings);
        s.rotate = 0;
        s.flipH = false;
        s.flipV = false;

        if (!s.resizeEnabled || s.resizePreset === '100') {
            s.width = origWidth;
            s.height = origHeight;
        } else {
            applyPresetToDimensions(s, origWidth, origHeight);
        }
        return s;
    }

    /**
     * Calcula Width e Height a partir do Preset selecionado (100%, 75%, 50%, 25%, w1920, w1280, w800)
     */
    function applyPresetToDimensions(settings, origWidth, origHeight) {
        const preset = settings.resizePreset || '100';
        if (preset === '100' || preset === '75' || preset === '50' || preset === '25') {
            const scale = parseInt(preset, 10) / 100;
            settings.width = Math.max(1, Math.round(origWidth * scale));
            settings.height = Math.max(1, Math.round(origHeight * scale));
        } else if (preset === 'w1920' || preset === 'w1280' || preset === 'w800') {
            const targetW = parseInt(preset.slice(1), 10);
            const ratio = origHeight / Math.max(1, origWidth);
            settings.width = targetW;
            settings.height = Math.max(1, Math.round(targetW * ratio));
        }
    }

    /**
     * Inicializa toda a aplicação
     */
    async function init() {
        initPwa();
        loadPreferencesFromStorage();
        Viewport.init();

        savedDirectoryHandle = await loadDirectoryHandleFromIdb();
        updateFolderButtonDisplay();

        const encoders = await ImageProcessor.detectBrowserEncoders();
        const avifOption = document.querySelector('#select-format option[value="avif"]');
        if (avifOption && !encoders['image/avif']) {
            avifOption.textContent = 'AVIF (Fallback WebP neste navegador)';
        }

        const btnSaveFolder = document.getElementById('btn-save-folder');
        const btnChangeFolder = document.getElementById('btn-change-folder');
        if (typeof window.showDirectoryPicker !== 'function') {
            if (btnSaveFolder) btnSaveFolder.classList.add('hidden');
            if (btnChangeFolder) btnChangeFolder.classList.add('hidden');
        }

        setAdvancedAccordionState(advancedOpen);

        bindGlobalDropzone();
        bindSidebarControls();
        bindBatchActions();
    }

    /**
     * Abre ou fecha o accordion `> Advanced settings` igual ao Squoosh
     */
    function setAdvancedAccordionState(isOpen) {
        advancedOpen = Boolean(isOpen);
        const body = document.getElementById('advanced-settings-body');
        const arrow = document.getElementById('icon-advanced-arrow');
        if (!body || !arrow) return;

        if (advancedOpen) {
            body.classList.remove('hidden');
            arrow.classList.add('rotate-90');
        } else {
            body.classList.add('hidden');
            arrow.classList.remove('rotate-90');
        }
    }

    /**
     * Retorna o item atualmente selecionado no editor
     */
    function getActiveItem() {
        if (!activeItemId) return null;
        for (let i = 0; i < items.length; i++) {
            if (items[i].id === activeItemId) {
                return items[i];
            }
        }
        return null;
    }

    /**
     * Adiciona múltiplos arquivos à fila aplicando automaticamente a configuração salva no localStorage
     */
    async function handleFilesAdded(fileList) {
        if (!fileList || fileList.length === 0) return;

        loadPreferencesFromStorage();

        const validFiles = [];
        for (let i = 0; i < fileList.length; i++) {
            const file = fileList[i];
            if (file.type && file.type.startsWith('image/')) {
                validFiles.push(file);
            } else if (/\.(jpe?g|png|webp|avif|gif|bmp|svg)$/i.test(file.name)) {
                validFiles.push(file);
            }
        }

        if (validFiles.length === 0) {
            UI.showToast('Nenhuma imagem válida encontrada nos arquivos selecionados.', 'warning');
            return;
        }

        document.getElementById('landing-screen').classList.add('hidden');
        document.getElementById('workspace-screen').classList.remove('hidden');

        const newlyAddedIds = [];

        for (let i = 0; i < validFiles.length; i++) {
            const file = validFiles[i];
            try {
                const decoded = await ImageProcessor.loadImageElement(file);
                const id = 'img_' + (idCounter++);
                const settings = createSettingsForNewImage(decoded.width, decoded.height);

                const newItem = {
                    id: id,
                    file: file,
                    originalName: file.name,
                    originalSize: file.size,
                    originalMime: file.type || 'image/jpeg',
                    originalWidth: decoded.width,
                    originalHeight: decoded.height,
                    sourceImage: decoded.image,
                    originalUrl: decoded.objectUrl,
                    settings: settings,
                    compressedBlob: null,
                    compressedUrl: null,
                    compressedSize: 0,
                    compressedWidth: decoded.width,
                    compressedHeight: decoded.height,
                    outputName: ImageProcessor.buildOutputFilename(file.name, settings.format, file.type),
                    status: 'pending'
                };

                items.push(newItem);
                newlyAddedIds.push(id);
            } catch (err) {
                UI.showToast(err.message || 'Erro ao carregar imagem.', 'error');
            }
        }

        if (!activeItemId && newlyAddedIds.length > 0) {
            selectItem(newlyAddedIds[0], false);
        } else {
            renderQueueStrip();
            updateBatchSummary();
            updateDownloadButtonsLabels();
        }

        await processQueueItems(newlyAddedIds);
    }

    /**
     * Processa uma lista de IDs da fila
     */
    async function processQueueItems(targetIds) {
        for (let i = 0; i < targetIds.length; i++) {
            const id = targetIds[i];
            const item = items.find(function (it) { return it.id === id; });
            if (!item) continue;

            await processSingleItem(item, item.id === activeItemId);
        }
        updateBatchSummary();
        updateDownloadButtonsLabels();
    }

    /**
     * Executa o processamento e otimização de uma única imagem
     */
    async function processSingleItem(item, isCurrentlyActive) {
        item.status = 'processing';
        renderQueueItemCard(item);
        if (isCurrentlyActive) {
            setProcessingIndicator(true);
        }

        try {
            const result = await ImageProcessor.processImageItem(item, item.settings);

            if (item.compressedUrl) {
                URL.revokeObjectURL(item.compressedUrl);
            }

            item.compressedBlob = result.blob;
            item.compressedUrl = URL.createObjectURL(result.blob);
            item.compressedSize = result.size;
            item.compressedWidth = result.width;
            item.compressedHeight = result.height;
            item.outputName = result.outputName;
            item.status = 'done';

            renderQueueItemCard(item);

            if (item.id === activeItemId) {
                Viewport.setImages(
                    item.originalUrl,
                    item.compressedUrl,
                    item.originalWidth,
                    item.originalHeight,
                    true
                );
                updateBottomPills(item);
            }
        } catch (err) {
            item.status = 'error';
            renderQueueItemCard(item);
            UI.showToast('Erro ao otimizar ' + item.originalName, 'error');
        } finally {
            if (isCurrentlyActive) {
                setProcessingIndicator(false);
            }
        }
    }

    /**
     * Exibe ou oculta o spinner de processamento
     */
    function setProcessingIndicator(isProcessing) {
        const spinner = document.getElementById('active-processing-spinner');
        if (!spinner) return;
        spinner.classList.toggle('hidden', !isProcessing);
    }

    /**
     * Seleciona uma imagem da fila para visualizar e editar no comparador Squoosh
     */
    function selectItem(id, keepZoom) {
        const item = items.find(function (it) { return it.id === id; });
        if (!item) return;

        activeItemId = id;
        populateSidebarFromSettings(item);

        Viewport.setImages(
            item.originalUrl,
            item.compressedUrl || item.originalUrl,
            item.originalWidth,
            item.originalHeight,
            Boolean(keepZoom)
        );

        updateBottomPills(item);
        renderQueueStrip();
        updateDownloadButtonsLabels();
    }

    /**
     * Preenche todos os inputs do card flutuante Squoosh com as configurações da imagem ativa
     */
    function populateSidebarFromSettings(item) {
        const s = item.settings;
        const fmtInfo = ImageProcessor.resolveTargetFormat(s.format, item.originalMime, item.originalName);

        document.getElementById('toggle-sync-all').checked = syncAllImages;
        document.getElementById('select-format').value = s.format;
        document.getElementById('active-codec-pill').textContent = fmtInfo.label;

        document.getElementById('range-quality').value = s.quality;
        document.getElementById('input-quality-num').value = s.quality;
        document.getElementById('toggle-lossless').checked = s.lossless;

        const qualityGroup = document.getElementById('quality-control-group');
        const losslessGroup = document.getElementById('lossless-control-group');
        const mozjpegAdvGroup = document.getElementById('adv-mozjpeg-group');

        if (fmtInfo.mime === 'image/png') {
            qualityGroup.classList.add('opacity-40', 'pointer-events-none');
            losslessGroup.classList.add('hidden');
        } else if (fmtInfo.mime === 'image/jpeg') {
            losslessGroup.classList.add('hidden');
            qualityGroup.classList.remove('opacity-40', 'pointer-events-none');
        } else {
            losslessGroup.classList.remove('hidden');
            if (s.lossless) {
                qualityGroup.classList.add('opacity-40', 'pointer-events-none');
            } else {
                qualityGroup.classList.remove('opacity-40', 'pointer-events-none');
            }
        }

        if (mozjpegAdvGroup) {
            mozjpegAdvGroup.classList.toggle('hidden', fmtInfo.mime !== 'image/jpeg');
        }

        // Resize
        document.getElementById('toggle-resize').checked = s.resizeEnabled;
        document.getElementById('resize-panel-body').classList.toggle('hidden', !s.resizeEnabled);
        document.getElementById('select-resize-method').value = s.resizeMethod || 'lanczos3';
        document.getElementById('select-resize-preset').value = s.resizePreset || '100';
        document.getElementById('input-resize-width').value = s.width;
        document.getElementById('input-resize-height').value = s.height;
        document.getElementById('toggle-aspect-ratio').checked = s.maintainAspect;
        document.getElementById('select-fit-method').value = s.fitMethod || 'stretch';

        // Reduce Palette
        document.getElementById('toggle-reduce-palette').checked = s.reducePalette;
        document.getElementById('palette-panel-body').classList.toggle('hidden', !s.reducePalette);
        document.getElementById('range-palette-colors').value = s.paletteColors;
        document.getElementById('label-palette-colors').textContent = s.paletteColors;
        document.getElementById('range-palette-dither').value = s.dithering ?? 50;
        document.getElementById('label-palette-dither').textContent = `${s.dithering ?? 50}%`;

        // Advanced Settings
        document.getElementById('select-color-space').value = s.colorSpace || 'ycbcr';
        document.getElementById('range-adv-effort').value = s.effort ?? 4;
        document.getElementById('label-adv-effort').textContent = s.effort ?? 4;
        document.getElementById('range-adv-smoothing').value = s.smoothing || 0;
        document.getElementById('label-adv-smoothing').textContent = s.smoothing || 0;
        document.getElementById('range-adv-sharpen').value = s.sharpen || 0;
        document.getElementById('label-adv-sharpen').textContent = s.sharpen || 0;
        document.getElementById('range-adv-alpha').value = s.alphaQuality ?? 100;
        document.getElementById('label-adv-alpha').textContent = s.alphaQuality ?? 100;
        document.getElementById('select-chroma-subsampling').value = s.chromaSubsampling || '420';
        document.getElementById('select-quant-table').value = s.quantTable || 'annex-k';
        document.getElementById('toggle-progressive').checked = Boolean(s.progressive);
        document.getElementById('toggle-huffman').checked = Boolean(s.optimizeHuffman);
        document.getElementById('input-matte-color').value = s.matteColor || '#ffffff';

        // Resumo explícito do arquivo que será baixado
        const summaryLabel = (fmtInfo.mime === 'image/png' || s.lossless)
            ? `${fmtInfo.label} • Lossless`
            : `${fmtInfo.label} • Qualidade ${s.quality}`;
        document.getElementById('active-format-summary').textContent = summaryLabel;

        const outName = ImageProcessor.buildOutputFilename(item.originalName, s.format, item.originalMime);
        const outputPreviewEl = document.getElementById('active-output-filename');
        if (outputPreviewEl) {
            outputPreviewEl.textContent = outName;
            outputPreviewEl.title = outName;
        }
    }

    /**
     * Atualiza os textos dos botões de download no topo para o usuário saber exatamente o que vai baixar
     */
    function updateDownloadButtonsLabels() {
        const active = getActiveItem();
        const refSettings = active ? active.settings : globalSavedSettings;
        const refMime = active ? active.originalMime : 'image/jpeg';
        const refName = active ? active.originalName : 'imagem.jpg';
        const fmtInfo = ImageProcessor.resolveTargetFormat(refSettings.format, refMime, refName);
        const count = items.length;

        const folderLabel = document.getElementById('label-btn-save-folder');
        const zipLabel = document.getElementById('label-btn-download-zip');

        if (folderLabel) {
            folderLabel.textContent = count > 1
                ? `Salvar ${count} (.${fmtInfo.ext}) na Pasta`
                : `Salvar (.${fmtInfo.ext}) na Pasta`;
        }
        if (zipLabel) {
            zipLabel.textContent = count > 1
                ? `Baixar .ZIP (${count} .${fmtInfo.ext})`
                : `Baixar .ZIP (.${fmtInfo.ext})`;
        }
        updateFolderButtonDisplay();
    }

    /**
     * Atualiza o card Original (esquerda) e o badge Squoosh [ ↓ 81% | 12.0 kB ] (direita)
     */
    function updateBottomPills(item) {
        if (!item) return;

        // Esquerda: Original
        document.getElementById('pill-orig-name').textContent = item.originalName;
        document.getElementById('pill-orig-name').title = item.originalName;
        document.getElementById('pill-orig-dims').textContent = `${item.originalWidth} × ${item.originalHeight}`;
        document.getElementById('pill-orig-size').textContent = UI.formatBytes(item.originalSize);

        // Direita: Badge Squoosh [ ↓ 81% | 12.0 kB ]
        document.getElementById('pill-comp-dims').textContent = `${item.compressedWidth} × ${item.compressedHeight} • .${item.outputName.split('.').pop()}`;
        document.getElementById('pill-comp-size').textContent = UI.formatBytes(item.compressedSize);

        const savings = UI.calculateSavings(item.originalSize, item.compressedSize);
        const badgeEl = document.getElementById('pill-comp-savings');
        const boxEl = document.getElementById('pill-comp-savings-box');

        if (savings.isSmaller) {
            badgeEl.textContent = `↓${savings.percent}%`;
            boxEl.className = 'squoosh-savings-arrow bg-[#009dff] text-slate-950 px-3 py-2 flex items-center justify-center font-black text-xl leading-none';
        } else {
            badgeEl.textContent = `↑${savings.percent}%`;
            boxEl.className = 'squoosh-savings-arrow bg-rose-500 text-white px-3 py-2 flex items-center justify-center font-black text-xl leading-none';
        }

        const btnDl = document.getElementById('btn-download-active');
        if (btnDl) {
            btnDl.title = items.length > 1
                ? `Salvar todas as ${items.length} imagens com nome original (sem abrir abas)`
                : `Salvar "${item.outputName}" (${UI.formatBytes(item.compressedSize)})`;
        }
    }

    /**
     * Renderiza a barra inferior de miniaturas da fila (Batch Filmstrip)
     */
    function renderQueueStrip() {
        const listEl = document.getElementById('queue-items-container');
        const countBadge = document.getElementById('queue-count-badge');
        if (!listEl) return;

        countBadge.textContent = `${items.length} ${items.length === 1 ? 'imagem' : 'imagens'}`;
        listEl.innerHTML = '';

        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            const card = createQueueItemElement(item);
            listEl.appendChild(card);
        }
    }

    /**
     * Cria o card de uma imagem na fila inferior
     */
    function createQueueItemElement(item) {
        const isSelected = item.id === activeItemId;
        const savings = UI.calculateSavings(item.originalSize, item.compressedSize);

        const div = document.createElement('div');
        div.id = `queue-card-${item.id}`;
        div.className = `group relative flex items-center gap-2.5 p-2 rounded-xl border transition-all cursor-pointer shrink-0 w-64 ${
            isSelected
                ? 'bg-slate-800/95 border-[#009dff] shadow-lg shadow-[#009dff]/15'
                : 'bg-slate-900/70 border-white/10 hover:border-white/25 hover:bg-slate-800/60'
        }`;

        const savingsBadgeHtml = item.status === 'processing'
            ? `<span class="text-[11px] text-[#009dff] font-semibold animate-pulse">Otimizando...</span>`
            : `<span class="text-[11px] font-bold ${savings.isSmaller ? 'text-emerald-400' : 'text-rose-400'}">${savings.label}</span>`;

        div.innerHTML = `
            <div class="w-11 h-11 rounded-lg overflow-hidden checkerboard-sm shrink-0 border border-white/10 flex items-center justify-center">
                <img src="${item.originalUrl}" alt="${item.originalName}" class="w-full h-full object-cover" />
            </div>
            <div class="flex-1 min-w-0">
                <p class="text-xs font-semibold text-slate-100 truncate" title="Vai salvar como: ${item.outputName}">${item.outputName}</p>
                <div class="flex items-center gap-1.5 mt-0.5 text-[11px] text-slate-400">
                    <span>${UI.formatBytes(item.originalSize)}</span>
                    <span>→</span>
                    <span class="text-slate-200 font-medium">${item.compressedSize ? UI.formatBytes(item.compressedSize) : '...'}</span>
                    ${savingsBadgeHtml}
                </div>
            </div>
            <div class="flex items-center gap-1 shrink-0">
                <button type="button" data-action="download-item" data-id="${item.id}" title="Salvar apenas ${item.outputName}" class="p-1.5 rounded-lg text-slate-300 hover:text-slate-950 hover:bg-[#009dff] transition-colors cursor-pointer">
                    <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"/>
                    </svg>
                </button>
                <button type="button" data-action="remove-item" data-id="${item.id}" title="Remover da fila" class="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer">
                    <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12"/>
                    </svg>
                </button>
            </div>
        `;

        div.addEventListener('click', function (e) {
            const actionBtn = e.target.closest('button[data-action]');
            if (actionBtn) {
                e.stopPropagation();
                const action = actionBtn.getAttribute('data-action');
                if (action === 'download-item') {
                    saveSingleItemDirect(item.id);
                } else if (action === 'remove-item') {
                    removeItemFromQueue(item.id);
                }
                return;
            }
            selectItem(item.id, false);
        });

        return div;
    }

    /**
     * Atualiza apenas o card específico na fila
     */
    function renderQueueItemCard(item) {
        const existing = document.getElementById(`queue-card-${item.id}`);
        if (!existing) {
            renderQueueStrip();
            return;
        }
        const replacement = createQueueItemElement(item);
        existing.replaceWith(replacement);
    }

    /**
     * Atualiza o resumo de economia total do lote
     */
    function updateBatchSummary() {
        let totalOrig = 0;
        let totalComp = 0;

        for (let i = 0; i < items.length; i++) {
            totalOrig += items[i].originalSize || 0;
            totalComp += items[i].compressedSize || items[i].originalSize || 0;
        }

        const savings = UI.calculateSavings(totalOrig, totalComp);
        const savedBytes = Math.max(0, totalOrig - totalComp);

        const summaryEl = document.getElementById('batch-total-summary');
        if (summaryEl) {
            summaryEl.innerHTML = `
                Total: <strong class="text-slate-200">${UI.formatBytes(totalOrig)}</strong> →
                <strong class="text-emerald-400">${UI.formatBytes(totalComp)}</strong>
                <span class="ml-1 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-bold text-[11px]">
                    ${savings.label} (${UI.formatBytes(savedBytes)} poupados)
                </span>
            `;
        }
    }

    /**
     * Remove uma imagem da fila
     */
    function removeItemFromQueue(id) {
        const idx = items.findIndex(function (it) { return it.id === id; });
        if (idx === -1) return;

        const removed = items[idx];
        if (removed.originalUrl) URL.revokeObjectURL(removed.originalUrl);
        if (removed.compressedUrl) URL.revokeObjectURL(removed.compressedUrl);

        items.splice(idx, 1);

        if (items.length === 0) {
            activeItemId = null;
            document.getElementById('workspace-screen').classList.add('hidden');
            document.getElementById('landing-screen').classList.remove('hidden');
            return;
        }

        if (activeItemId === id) {
            const nextItem = items[Math.min(idx, items.length - 1)];
            selectItem(nextItem.id, false);
        } else {
            renderQueueStrip();
            updateBatchSummary();
            updateDownloadButtonsLabels();
        }
    }

    /**
     * Salva no localStorage e reprocessa a imagem ativa (e toda a fila caso syncAllImages esteja ativo)
     */
    function scheduleReprocess(applyToAllNow) {
        const active = getActiveItem();
        if (!active) return;

        savePreferencesToStorage(active.settings);
        populateSidebarFromSettings(active);

        if (debounceTimer) {
            clearTimeout(debounceTimer);
        }

        debounceTimer = setTimeout(async function () {
            await processSingleItem(active, true);

            if (syncAllImages || applyToAllNow) {
                const otherIds = [];
                for (let i = 0; i < items.length; i++) {
                    if (items[i].id !== active.id) {
                        copyBatchSettings(active.settings, items[i]);
                        otherIds.push(items[i].id);
                    }
                }
                if (otherIds.length > 0) {
                    await processQueueItems(otherIds);
                }
            } else {
                updateBatchSummary();
                updateDownloadButtonsLabels();
            }
        }, 70);
    }

    /**
     * Copia configurações para outra imagem da fila mantendo a proporção individual dela
     */
    function copyBatchSettings(sourceSettings, targetItem) {
        const t = targetItem.settings;
        Object.assign(t, sourceSettings);

        if (sourceSettings.resizeEnabled) {
            if (sourceSettings.resizePreset !== 'custom') {
                applyPresetToDimensions(t, targetItem.originalWidth, targetItem.originalHeight);
            } else if (sourceSettings.maintainAspect && targetItem.originalWidth > 0) {
                const ratio = targetItem.originalHeight / targetItem.originalWidth;
                t.width = sourceSettings.width;
                t.height = Math.max(1, Math.round(sourceSettings.width * ratio));
            }
        } else {
            t.width = targetItem.originalWidth;
            t.height = targetItem.originalHeight;
        }
    }

    /**
     * Garante que temos uma pasta de destino válida com permissão de escrita (`readwrite`)
     * sem precisar perguntar toda vez caso o usuário já tenha escolhido a pasta!
     */
    async function ensureWritableDirectoryHandle(forceNewPicker) {
        if (typeof window.showDirectoryPicker !== 'function') {
            return null;
        }

        if (!forceNewPicker && savedDirectoryHandle) {
            try {
                let perm = await savedDirectoryHandle.queryPermission({ mode: 'readwrite' });
                if (perm !== 'granted') {
                    perm = await savedDirectoryHandle.requestPermission({ mode: 'readwrite' });
                }
                if (perm === 'granted') {
                    return savedDirectoryHandle;
                }
            } catch (e) {
                savedDirectoryHandle = null;
            }
        }

        const pickedHandle = await window.showDirectoryPicker({
            mode: 'readwrite',
            startIn: 'downloads'
        });

        savedDirectoryHandle = pickedHandle;
        await saveDirectoryHandleToIdb(pickedHandle);
        updateFolderButtonDisplay();
        return pickedHandle;
    }

    /**
     * Permite ao usuário escolher/trocar a pasta padrão de salvamento a qualquer momento
     */
    async function chooseOutputDirectory() {
        try {
            const handle = await ensureWritableDirectoryHandle(true);
            if (handle) {
                UI.showToast(`Pasta de destino definida para "${handle.name}"!`, 'success', 2600);
            }
        } catch (err) {
            if (err && err.name === 'AbortError') return;
            UI.showToast('Seleção de pasta cancelada.', 'info', 2000);
        }
    }

    /**
     * Limpa a sessão atual, mostra a tela inicial PRIMEIRO e em seguida exibe o Toast de sucesso
     */
    function returnToLandingAndShowToast(toastMessage) {
        for (let i = 0; i < items.length; i++) {
            if (items[i].originalUrl) URL.revokeObjectURL(items[i].originalUrl);
            if (items[i].compressedUrl) URL.revokeObjectURL(items[i].compressedUrl);
        }
        items = [];
        activeItemId = null;

        // 1. Mostra a tela inicial primeiro
        document.getElementById('workspace-screen').classList.add('hidden');
        document.getElementById('landing-screen').classList.remove('hidden');

        // 2. Exibe o Toast logo depois que a tela inicial já está visível
        setTimeout(function () {
            UI.showToast(toastMessage, 'success', 4200);
        }, 120);
    }

    /**
     * Grava uma lista de imagens diretamente na pasta escolhida via File System Access API
     * (NUNCA usa `<a download>` de imagem, portanto NUNCA abre abas no navegador, mesmo com 50+ fotos!)
     */
    async function saveItemsListToFolder(targetItems) {
        if (!targetItems || targetItems.length === 0) return false;

        if (typeof window.showDirectoryPicker === 'function') {
            try {
                const dirHandle = await ensureWritableDirectoryHandle(false);
                if (!dirHandle) return false;

                const usedNamesInBatch = {};
                let savedCount = 0;
                let lastSavedName = '';

                for (let i = 0; i < targetItems.length; i++) {
                    const item = targetItems[i];
                    if (!item.compressedBlob) {
                        await processSingleItem(item, false);
                    }

                    // Mantém o nome original exato (e protege caso o lote tenha dois arquivos de subpastas com mesmo nome)
                    let finalName = item.outputName;
                    if (usedNamesInBatch[finalName]) {
                        const c = usedNamesInBatch[finalName]++;
                        const dot = finalName.lastIndexOf('.');
                        finalName = dot > 0
                            ? `${finalName.slice(0, dot)} (${c})${finalName.slice(dot)}`
                            : `${finalName} (${c})`;
                    } else {
                        usedNamesInBatch[finalName] = 1;
                    }

                    const fileHandle = await dirHandle.getFileHandle(finalName, { create: true });
                    const writable = await fileHandle.createWritable();
                    await writable.write(item.compressedBlob);
                    await writable.close();

                    savedCount++;
                    lastSavedName = finalName;
                }

                const folderName = dirHandle.name || 'pasta selecionada';
                const msg = savedCount === 1
                    ? `Imagem "${lastSavedName}" salva direto na pasta "${folderName}"!`
                    : `${savedCount} imagens salvas direto na pasta "${folderName}" com seus nomes originais!`;

                returnToLandingAndShowToast(msg);
                return true;
            } catch (err) {
                if (err && err.name === 'AbortError') {
                    return false;
                }
                UI.showToast('Permissão de pasta negada. Gerando pacote .ZIP único...', 'warning', 2500);
                await downloadAllAsZip();
                return true;
            }
        } else {
            // Fallback para navegadores sem File System Access API (ex.: Safari): baixa um único .ZIP para não abrir abas
            await downloadAllAsZip();
            return true;
        }
    }

    /**
     * Salva apenas um item individual clicado na barra inferior
     */
    async function saveSingleItemDirect(id) {
        const item = items.find(function (it) { return it.id === id; });
        if (!item) return;

        if (items.length <= 1) {
            await saveItemsListToFolder([item]);
            return;
        }

        if (typeof window.showDirectoryPicker === 'function') {
            try {
                const dirHandle = await ensureWritableDirectoryHandle(false);
                if (!dirHandle) return;
                if (!item.compressedBlob) {
                    await processSingleItem(item, false);
                }
                const fileHandle = await dirHandle.getFileHandle(item.outputName, { create: true });
                const writable = await fileHandle.createWritable();
                await writable.write(item.compressedBlob);
                await writable.close();

                const savedName = item.outputName;
                removeItemFromQueue(id);
                UI.showToast(`"${savedName}" salva na pasta "${dirHandle.name}"!`, 'success', 2600);
            } catch (err) {
                if (err && err.name === 'AbortError') return;
            }
        } else {
            await downloadAllAsZip();
        }
    }

    /**
     * Ação do botão principal redondo azul (Squoosh Blob Button) e do botão "Salvar Todas na Pasta":
     * Grava todas as imagens da fila diretamente na pasta do computador sem abrir nenhuma aba!
     */
    async function handlePrimarySaveAll() {
        if (items.length === 0) return;
        await saveItemsListToFolder(items);
    }

    /**
     * Empacota todas as imagens em um único arquivo .ZIP mantendo o nome original de cada arquivo,
     * volta para a tela inicial primeiro e exibe o Toast.
     */
    async function downloadAllAsZip() {
        if (items.length === 0) return;

        const filesToZip = [];
        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            if (!item.compressedBlob) {
                await processSingleItem(item, false);
            }
            filesToZip.push({
                name: item.outputName,
                blob: item.compressedBlob
            });
        }

        const zipBlob = await ZipBuilder.createZipBlob(filesToZip);

        // Se o navegador suportar showSaveFilePicker, grava o .zip diretamente sem usar <a download>
        if (typeof window.showSaveFilePicker === 'function') {
            try {
                const handle = await window.showSaveFilePicker({
                    suggestedName: 'imagens-otimizadas.zip',
                    types: [{
                        description: 'Arquivo ZIP',
                        accept: { 'application/zip': ['.zip'] }
                    }]
                });
                const writable = await handle.createWritable();
                await writable.write(zipBlob);
                await writable.close();
                returnToLandingAndShowToast(`Pacote .ZIP com ${filesToZip.length} imagens salvo com sucesso!`);
                return;
            } catch (err) {
                if (err && err.name === 'AbortError') return;
            }
        }

        // Fallback via iframe oculto para nunca abrir nova aba
        const zipUrl = URL.createObjectURL(zipBlob);
        const a = document.createElement('a');
        a.style.display = 'none';
        a.href = zipUrl;
        a.target = 'hidden-dl-frame';
        a.setAttribute('download', 'imagens-otimizadas.zip');
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);

        setTimeout(function () {
            URL.revokeObjectURL(zipUrl);
        }, 6000);

        returnToLandingAndShowToast(`Arquivo .ZIP com ${filesToZip.length} imagens baixado com sucesso!`);
    }

    /**
     * Conecta Drag & Drop, Colar (Ctrl+V) e Seleção de Arquivos/Pasta
     */
    function bindGlobalDropzone() {
        const fileInput = document.getElementById('file-input-multiple');
        const folderInput = document.getElementById('file-input-folder');
        const btnPickFiles = document.getElementById('btn-pick-files');
        const btnPickFolder = document.getElementById('btn-pick-folder');
        const btnAddMore = document.getElementById('btn-add-more-files');
        const dropOverlay = document.getElementById('global-drop-overlay');

        if (btnPickFiles) {
            btnPickFiles.addEventListener('click', function () {
                fileInput.value = '';
                fileInput.click();
            });
        }

        if (btnPickFolder) {
            btnPickFolder.addEventListener('click', function () {
                folderInput.value = '';
                folderInput.click();
            });
        }

        if (btnAddMore) {
            btnAddMore.addEventListener('click', function () {
                fileInput.value = '';
                fileInput.click();
            });
        }

        fileInput.addEventListener('change', function (e) {
            handleFilesAdded(e.target.files);
        });

        folderInput.addEventListener('change', function (e) {
            handleFilesAdded(e.target.files);
        });

        let dragDepth = 0;

        window.addEventListener('dragenter', function (e) {
            e.preventDefault();
            dragDepth++;
            if (dropOverlay) {
                dropOverlay.classList.remove('hidden');
                dropOverlay.classList.add('flex');
            }
        });

        window.addEventListener('dragover', function (e) {
            e.preventDefault();
        });

        window.addEventListener('dragleave', function (e) {
            e.preventDefault();
            dragDepth = Math.max(0, dragDepth - 1);
            if (dragDepth === 0 && dropOverlay) {
                dropOverlay.classList.add('hidden');
                dropOverlay.classList.remove('flex');
            }
        });

        window.addEventListener('drop', function (e) {
            e.preventDefault();
            dragDepth = 0;
            if (dropOverlay) {
                dropOverlay.classList.add('hidden');
                dropOverlay.classList.remove('flex');
            }
            if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                handleFilesAdded(e.dataTransfer.files);
            }
        });

        window.addEventListener('paste', function (e) {
            if (!e.clipboardData || !e.clipboardData.files || e.clipboardData.files.length === 0) return;
            handleFilesAdded(e.clipboardData.files);
        });
    }

    /**
     * Conecta todos os controles do card flutuante Squoosh (Edit, Resize, Reduce palette, Compress, Advanced settings)
     */
    function bindSidebarControls() {
        // Sincronizar fila
        document.getElementById('toggle-sync-all').addEventListener('change', function (e) {
            syncAllImages = e.target.checked;
            savePreferencesToStorage(null);
            if (syncAllImages && items.length > 1) {
                scheduleReprocess(true);
                UI.showToast('Configuração aplicada em todas as imagens da fila!', 'info', 2000);
            }
        });

        // Accordion > Advanced settings
        document.getElementById('btn-toggle-advanced').addEventListener('click', function () {
            setAdvancedAccordionState(!advancedOpen);
            savePreferencesToStorage(null);
        });

        // Restaurar padrão de fábrica
        document.getElementById('btn-reset-settings').addEventListener('click', function () {
            const active = getActiveItem();
            if (!active) return;
            const def = getFactoryDefaultSettings();
            def.width = active.originalWidth;
            def.height = active.originalHeight;
            active.settings = def;
            globalSavedSettings = Object.assign({}, def);
            scheduleReprocess(true);
            UI.showToast('Configurações restauradas para o padrão Squoosh.', 'info', 2000);
        });

        // Formato / Codec
        document.getElementById('select-format').addEventListener('change', function (e) {
            const active = getActiveItem();
            if (!active) return;
            active.settings.format = e.target.value;
            scheduleReprocess(false);
        });

        // Quality slider & number
        const rangeQuality = document.getElementById('range-quality');
        const inputQualityNum = document.getElementById('input-quality-num');

        rangeQuality.addEventListener('input', function (e) {
            const active = getActiveItem();
            if (!active) return;
            const val = Math.max(1, Math.min(100, parseInt(e.target.value, 10) || 75));
            active.settings.quality = val;
            inputQualityNum.value = val;
            scheduleReprocess(false);
        });

        inputQualityNum.addEventListener('input', function (e) {
            const active = getActiveItem();
            if (!active) return;
            const val = Math.max(1, Math.min(100, parseInt(e.target.value, 10) || 75));
            active.settings.quality = val;
            rangeQuality.value = val;
            scheduleReprocess(false);
        });

        // Lossless
        document.getElementById('toggle-lossless').addEventListener('change', function (e) {
            const active = getActiveItem();
            if (!active) return;
            active.settings.lossless = e.target.checked;
            scheduleReprocess(false);
        });

        // Resize toggle, method, preset, width, height, aspect, fit
        document.getElementById('toggle-resize').addEventListener('change', function (e) {
            const active = getActiveItem();
            if (!active) return;
            active.settings.resizeEnabled = e.target.checked;
            if (e.target.checked) {
                applyPresetToDimensions(active.settings, active.originalWidth, active.originalHeight);
            }
            scheduleReprocess(false);
        });

        document.getElementById('select-resize-method').addEventListener('change', function (e) {
            const active = getActiveItem();
            if (!active) return;
            active.settings.resizeMethod = e.target.value;
            scheduleReprocess(false);
        });

        document.getElementById('select-resize-preset').addEventListener('change', function (e) {
            const active = getActiveItem();
            if (!active) return;
            active.settings.resizePreset = e.target.value;
            if (e.target.value !== 'custom') {
                applyPresetToDimensions(active.settings, active.originalWidth, active.originalHeight);
            }
            scheduleReprocess(false);
        });

        const inputW = document.getElementById('input-resize-width');
        const inputH = document.getElementById('input-resize-height');

        inputW.addEventListener('input', function (e) {
            const active = getActiveItem();
            if (!active) return;
            const newW = Math.max(1, parseInt(e.target.value, 10) || 1);
            active.settings.resizePreset = 'custom';
            active.settings.width = newW;
            if (active.settings.maintainAspect && active.originalWidth > 0) {
                const ratio = active.originalHeight / active.originalWidth;
                active.settings.height = Math.max(1, Math.round(newW * ratio));
                inputH.value = active.settings.height;
            }
            scheduleReprocess(false);
        });

        inputH.addEventListener('input', function (e) {
            const active = getActiveItem();
            if (!active) return;
            const newH = Math.max(1, parseInt(e.target.value, 10) || 1);
            active.settings.resizePreset = 'custom';
            active.settings.height = newH;
            if (active.settings.maintainAspect && active.originalHeight > 0) {
                const ratio = active.originalWidth / active.originalHeight;
                active.settings.width = Math.max(1, Math.round(newH * ratio));
                inputW.value = active.settings.width;
            }
            scheduleReprocess(false);
        });

        document.getElementById('toggle-aspect-ratio').addEventListener('change', function (e) {
            const active = getActiveItem();
            if (!active) return;
            active.settings.maintainAspect = e.target.checked;
            if (e.target.checked && active.originalWidth > 0) {
                const ratio = active.originalHeight / active.originalWidth;
                active.settings.height = Math.max(1, Math.round(active.settings.width * ratio));
            }
            scheduleReprocess(false);
        });

        document.getElementById('select-fit-method').addEventListener('change', function (e) {
            const active = getActiveItem();
            if (!active) return;
            active.settings.fitMethod = e.target.value;
            scheduleReprocess(false);
        });

        // Rotate & Flip
        document.getElementById('btn-rotate-left').addEventListener('click', function () {
            const active = getActiveItem();
            if (!active) return;
            active.settings.rotate = (active.settings.rotate + 270) % 360;
            scheduleReprocess(false);
        });

        document.getElementById('btn-rotate-right').addEventListener('click', function () {
            const active = getActiveItem();
            if (!active) return;
            active.settings.rotate = (active.settings.rotate + 90) % 360;
            scheduleReprocess(false);
        });

        document.getElementById('btn-flip-h').addEventListener('click', function () {
            const active = getActiveItem();
            if (!active) return;
            active.settings.flipH = !active.settings.flipH;
            scheduleReprocess(false);
        });

        document.getElementById('btn-flip-v').addEventListener('click', function () {
            const active = getActiveItem();
            if (!active) return;
            active.settings.flipV = !active.settings.flipV;
            scheduleReprocess(false);
        });

        // Reduce Palette (Colors + Dithering)
        document.getElementById('toggle-reduce-palette').addEventListener('change', function (e) {
            const active = getActiveItem();
            if (!active) return;
            active.settings.reducePalette = e.target.checked;
            scheduleReprocess(false);
        });

        document.getElementById('range-palette-colors').addEventListener('input', function (e) {
            const active = getActiveItem();
            if (!active) return;
            const colors = parseInt(e.target.value, 10) || 64;
            active.settings.paletteColors = colors;
            document.getElementById('label-palette-colors').textContent = colors;
            scheduleReprocess(false);
        });

        document.getElementById('range-palette-dither').addEventListener('input', function (e) {
            const active = getActiveItem();
            if (!active) return;
            const dither = parseInt(e.target.value, 10) || 0;
            active.settings.dithering = dither;
            document.getElementById('label-palette-dither').textContent = `${dither}%`;
            scheduleReprocess(false);
        });

        // Advanced Settings controls
        document.getElementById('select-color-space').addEventListener('change', function (e) {
            const active = getActiveItem();
            if (!active) return;
            active.settings.colorSpace = e.target.value;
            scheduleReprocess(false);
        });

        document.getElementById('range-adv-effort').addEventListener('input', function (e) {
            const active = getActiveItem();
            if (!active) return;
            const val = parseInt(e.target.value, 10) || 4;
            active.settings.effort = val;
            document.getElementById('label-adv-effort').textContent = val;
            scheduleReprocess(false);
        });

        document.getElementById('range-adv-smoothing').addEventListener('input', function (e) {
            const active = getActiveItem();
            if (!active) return;
            const val = parseInt(e.target.value, 10) || 0;
            active.settings.smoothing = val;
            document.getElementById('label-adv-smoothing').textContent = val;
            scheduleReprocess(false);
        });

        document.getElementById('range-adv-sharpen').addEventListener('input', function (e) {
            const active = getActiveItem();
            if (!active) return;
            const val = parseInt(e.target.value, 10) || 0;
            active.settings.sharpen = val;
            document.getElementById('label-adv-sharpen').textContent = val;
            scheduleReprocess(false);
        });

        document.getElementById('range-adv-alpha').addEventListener('input', function (e) {
            const active = getActiveItem();
            if (!active) return;
            const val = parseInt(e.target.value, 10) ?? 100;
            active.settings.alphaQuality = val;
            document.getElementById('label-adv-alpha').textContent = val;
            scheduleReprocess(false);
        });

        document.getElementById('select-chroma-subsampling').addEventListener('change', function (e) {
            const active = getActiveItem();
            if (!active) return;
            active.settings.chromaSubsampling = e.target.value;
            scheduleReprocess(false);
        });

        document.getElementById('select-quant-table').addEventListener('change', function (e) {
            const active = getActiveItem();
            if (!active) return;
            active.settings.quantTable = e.target.value;
            scheduleReprocess(false);
        });

        document.getElementById('toggle-progressive').addEventListener('change', function (e) {
            const active = getActiveItem();
            if (!active) return;
            active.settings.progressive = e.target.checked;
            scheduleReprocess(false);
        });

        document.getElementById('toggle-huffman').addEventListener('change', function (e) {
            const active = getActiveItem();
            if (!active) return;
            active.settings.optimizeHuffman = e.target.checked;
            scheduleReprocess(false);
        });

        document.getElementById('input-matte-color').addEventListener('input', function (e) {
            const active = getActiveItem();
            if (!active) return;
            active.settings.matteColor = e.target.value;
            scheduleReprocess(false);
        });
    }

    /**
     * Conecta botões de salvamento direto em pasta, troca de pasta, pacote ZIP e limpar fila
     */
    function bindBatchActions() {
        const btnDownloadActive = document.getElementById('btn-download-active');
        if (btnDownloadActive) {
            btnDownloadActive.addEventListener('click', handlePrimarySaveAll);
        }

        const btnSaveFolder = document.getElementById('btn-save-folder');
        if (btnSaveFolder) {
            btnSaveFolder.addEventListener('click', handlePrimarySaveAll);
        }

        const btnChangeFolder = document.getElementById('btn-change-folder');
        if (btnChangeFolder) {
            btnChangeFolder.addEventListener('click', chooseOutputDirectory);
        }

        const btnDownloadZip = document.getElementById('btn-download-zip');
        if (btnDownloadZip) {
            btnDownloadZip.addEventListener('click', downloadAllAsZip);
        }

        const btnClearAll = document.getElementById('btn-clear-queue');
        if (btnClearAll) {
            btnClearAll.addEventListener('click', async function () {
                if (items.length === 0) return;
                const confirmed = await UI.confirmDialog({
                    title: 'Limpar Fila de Imagens',
                    message: `Deseja remover todas as ${items.length} imagens carregadas da sessão atual? (Suas configurações continuarão salvas no navegador).`,
                    confirmText: 'Limpar Fila',
                    cancelText: 'Cancelar',
                    danger: true
                });
                if (!confirmed) return;

                returnToLandingAndShowToast('Fila de imagens limpa.');
            });
        }
    }

    return {
        init: init
    };
})();

document.addEventListener('DOMContentLoaded', function () {
    App.init();
});
