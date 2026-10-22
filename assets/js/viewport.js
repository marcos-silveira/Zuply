/**
 * Viewport Interativo de Comparação Antes / Depois (Estilo Squoosh.app)
 * Suporta Split-Slider sincronizado, Zoom na posição do cursor, Pan (arrastar) e modo Pixelado.
 * Estritamente modular sem uso de `class`.
 */
const Viewport = (function () {
    'use strict';

    let state = {
        zoom: 1,
        panX: 0,
        panY: 0,
        splitPercent: 50,
        isPanning: false,
        isDraggingSplit: false,
        startPanX: 0,
        startPanY: 0,
        naturalWidth: 0,
        naturalHeight: 0,
        pixelated: false,
        compareEnabled: true
    };

    let els = {};

    /**
     * Inicializa referências do DOM e eventos de mouse/touch/wheel
     */
    function init() {
        els = {
            container: document.getElementById('viewport-container'),
            stage: document.getElementById('viewport-stage'),
            imgOriginal: document.getElementById('viewport-img-original'),
            imgCompressed: document.getElementById('viewport-img-compressed'),
            splitLine: document.getElementById('viewport-split-line'),
            splitHandle: document.getElementById('viewport-split-handle'),
            zoomLabel: document.getElementById('viewport-zoom-label'),
            btnZoomIn: document.getElementById('btn-zoom-in'),
            btnZoomOut: document.getElementById('btn-zoom-out'),
            btnZoomFit: document.getElementById('btn-zoom-fit'),
            btnZoom100: document.getElementById('btn-zoom-100'),
            btnTogglePixelated: document.getElementById('btn-toggle-pixelated'),
            btnToggleSplit: document.getElementById('btn-toggle-split')
        };

        if (!els.container) return;

        bindEvents();
    }

    /**
     * Aplica as transformações CSS de Zoom, Pan e Clip-Path do divisor Antes/Depois
     */
    function renderTransform() {
        if (!els.stage || !els.imgOriginal || !els.imgCompressed) return;

        els.stage.style.width = `${state.naturalWidth}px`;
        els.stage.style.height = `${state.naturalHeight}px`;
        els.stage.style.transform = `translate3d(${state.panX}px, ${state.panY}px, 0) scale(${state.zoom})`;

        if (state.compareEnabled) {
            const rightClip = 100 - state.splitPercent;
            els.imgOriginal.style.clipPath = `inset(0 ${rightClip}% 0 0)`;
            els.imgCompressed.style.clipPath = `inset(0 0 0 ${state.splitPercent}%)`;
            els.imgOriginal.classList.remove('hidden');
            els.splitLine.classList.remove('hidden');
            els.splitLine.style.left = `${state.splitPercent}%`;
        } else {
            els.imgOriginal.classList.add('hidden');
            els.imgCompressed.style.clipPath = 'none';
            els.splitLine.classList.add('hidden');
        }

        if (els.zoomLabel) {
            els.zoomLabel.textContent = `${Math.round(state.zoom * 100)}%`;
        }
    }

    /**
     * Ajusta a imagem para caber perfeitamente na área visível do canvas
     */
    function fitToScreen() {
        if (!els.container || !state.naturalWidth || !state.naturalHeight) return;

        const rect = els.container.getBoundingClientRect();
        // Desconta espaço ocupado pelo painel lateral em telas grandes e barras inferiores
        const paddingW = window.innerWidth >= 1024 ? 420 : 48;
        const paddingH = 180;
        const availW = Math.max(200, rect.width - paddingW);
        const availH = Math.max(200, rect.height - paddingH);

        const scaleX = availW / state.naturalWidth;
        const scaleY = availH / state.naturalHeight;
        const newZoom = Math.min(1, Math.min(scaleX, scaleY));

        state.zoom = Math.max(0.05, parseFloat(newZoom.toFixed(3)));
        // Desloca levemente à esquerda no desktop por conta do painel flutuante à direita
        state.panX = window.innerWidth >= 1024 ? -150 : 0;
        state.panY = -20;

        renderTransform();
    }

    /**
     * Define o zoom em 100% (1:1 real)
     */
    function setZoom100() {
        state.zoom = 1;
        state.panX = window.innerWidth >= 1024 ? -150 : 0;
        state.panY = -20;
        renderTransform();
    }

    /**
     * Altera o fator de zoom mantendo o centro
     */
    function stepZoom(factor) {
        const nextZoom = Math.max(0.05, Math.min(32, state.zoom * factor));
        state.zoom = nextZoom;
        renderTransform();
    }

    /**
     * Carrega ou atualiza as imagens Original (esquerda) e Otimizada (direita) no Viewport
     */
    function setImages(originalUrl, compressedUrl, width, height, keepViewportPosition) {
        const dimensionsChanged = state.naturalWidth !== width || state.naturalHeight !== height;
        state.naturalWidth = width;
        state.naturalHeight = height;

        if (els.imgOriginal && originalUrl) {
            els.imgOriginal.src = originalUrl;
        }
        if (els.imgCompressed && compressedUrl) {
            els.imgCompressed.src = compressedUrl;
        }

        if (!keepViewportPosition || dimensionsChanged) {
            fitToScreen();
        } else {
            renderTransform();
        }
    }

    /**
     * Atualiza a posição percentual do divisor com base na coordenada X da tela
     */
    function updateSplitFromClientX(clientX) {
        if (!els.container) return;
        const rect = els.container.getBoundingClientRect();
        const relX = clientX - rect.left;
        const percent = Math.max(0, Math.min(100, (relX / rect.width) * 100));
        state.splitPercent = percent;
        renderTransform();
    }

    /**
     * Registra listeners de interação para Pan, Zoom e Split Slider
     */
    function bindEvents() {
        // Arrastar o divisor Antes/Depois
        els.splitHandle.addEventListener('mousedown', function (e) {
            e.stopPropagation();
            state.isDraggingSplit = true;
            els.splitHandle.classList.add('dragging');
        });

        els.splitHandle.addEventListener('touchstart', function (e) {
            e.stopPropagation();
            state.isDraggingSplit = true;
            els.splitHandle.classList.add('dragging');
        }, { passive: true });

        // Arrastar a imagem (Pan)
        els.container.addEventListener('mousedown', function (e) {
            if (e.target.closest('#editor-sidebar') || e.target.closest('#bottom-bars') || e.target.closest('#viewport-toolbar')) {
                return;
            }
            if (state.isDraggingSplit) return;
            state.isPanning = true;
            state.startPanX = e.clientX - state.panX;
            state.startPanY = e.clientY - state.panY;
            els.container.style.cursor = 'grabbing';
        });

        els.container.addEventListener('touchstart', function (e) {
            if (e.target.closest('#editor-sidebar') || e.target.closest('#bottom-bars') || e.target.closest('#viewport-toolbar')) {
                return;
            }
            if (state.isDraggingSplit || e.touches.length !== 1) return;
            state.isPanning = true;
            state.startPanX = e.touches[0].clientX - state.panX;
            state.startPanY = e.touches[0].clientY - state.panY;
        }, { passive: true });

        window.addEventListener('mousemove', function (e) {
            if (state.isDraggingSplit) {
                updateSplitFromClientX(e.clientX);
                return;
            }
            if (state.isPanning) {
                state.panX = e.clientX - state.startPanX;
                state.panY = e.clientY - state.startPanY;
                renderTransform();
            }
        });

        window.addEventListener('touchmove', function (e) {
            if (state.isDraggingSplit && e.touches.length > 0) {
                updateSplitFromClientX(e.touches[0].clientX);
                return;
            }
            if (state.isPanning && e.touches.length === 1) {
                state.panX = e.touches[0].clientX - state.startPanX;
                state.panY = e.touches[0].clientY - state.startPanY;
                renderTransform();
            }
        }, { passive: true });

        window.addEventListener('mouseup', function () {
            if (state.isDraggingSplit) {
                state.isDraggingSplit = false;
                els.splitHandle.classList.remove('dragging');
            }
            if (state.isPanning) {
                state.isPanning = false;
                els.container.style.cursor = 'grab';
            }
        });

        window.addEventListener('touchend', function () {
            state.isDraggingSplit = false;
            state.isPanning = false;
            els.splitHandle.classList.remove('dragging');
        });

        // Zoom com roda do mouse ou trackpad
        els.container.addEventListener('wheel', function (e) {
            if (e.target.closest('#editor-sidebar') || e.target.closest('#batch-queue-strip')) {
                return;
            }
            e.preventDefault();
            const zoomFactor = e.deltaY < 0 ? 1.12 : 0.89;
            const nextZoom = Math.max(0.05, Math.min(32, state.zoom * zoomFactor));
            state.zoom = nextZoom;
            renderTransform();
        }, { passive: false });

        // Botões da barra de ferramentas de zoom
        if (els.btnZoomIn) {
            els.btnZoomIn.addEventListener('click', function () {
                stepZoom(1.25);
            });
        }
        if (els.btnZoomOut) {
            els.btnZoomOut.addEventListener('click', function () {
                stepZoom(0.8);
            });
        }
        if (els.btnZoomFit) {
            els.btnZoomFit.addEventListener('click', fitToScreen);
        }
        if (els.btnZoom100) {
            els.btnZoom100.addEventListener('click', setZoom100);
        }
        if (els.btnTogglePixelated) {
            els.btnTogglePixelated.addEventListener('click', function () {
                state.pixelated = !state.pixelated;
                els.imgOriginal.classList.toggle('pixelated-canvas', state.pixelated);
                els.imgCompressed.classList.toggle('pixelated-canvas', state.pixelated);
                els.btnTogglePixelated.classList.toggle('bg-[#ff0055]', state.pixelated);
                els.btnTogglePixelated.classList.toggle('text-white', state.pixelated);
            });
        }
        if (els.btnToggleSplit) {
            els.btnToggleSplit.addEventListener('click', function () {
                state.compareEnabled = !state.compareEnabled;
                els.btnToggleSplit.classList.toggle('bg-[#ff0055]', state.compareEnabled);
                els.btnToggleSplit.classList.toggle('text-white', state.compareEnabled);
                renderTransform();
            });
        }

        window.addEventListener('resize', function () {
            if (state.naturalWidth > 0) {
                renderTransform();
            }
        });
    }

    return {
        init: init,
        setImages: setImages,
        fitToScreen: fitToScreen
    };
})();

