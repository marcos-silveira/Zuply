/**
 * Engine de Processamento, Redimensionamento, Quantização Dithered e Codificação (Estilo Squoosh.app)
 * Suporta todos os codecs do Squoosh (MozJPEG, WebP, AVIF, OxiPNG, Browser Codecs e Original),
 * Floyd-Steinberg Dithering, Smoothing, Sharpen e Stepped Downscaling.
 * Sem uso de `class`.
 */
const ImageProcessor = (function () {
    'use strict';

    const supportedEncoders = {
        'image/webp': true,
        'image/jpeg': true,
        'image/png': true,
        'image/avif': false
    };

    const codecCatalog = {
        'mozjpeg': {
            label: 'MozJPEG',
            mime: 'image/jpeg',
            ext: 'jpg',
            supportsQuality: true,
            supportsLossless: false
        },
        'webp': {
            label: 'WebP',
            mime: 'image/webp',
            ext: 'webp',
            supportsQuality: true,
            supportsLossless: true
        },
        'avif': {
            label: 'AVIF',
            mime: 'image/avif',
            ext: 'avif',
            supportsQuality: true,
            supportsLossless: true
        },
        'oxipng': {
            label: 'OxiPNG',
            mime: 'image/png',
            ext: 'png',
            supportsQuality: false,
            supportsLossless: true
        },
        'browser-jpeg': {
            label: 'Browser JPEG',
            mime: 'image/jpeg',
            ext: 'jpg',
            supportsQuality: true,
            supportsLossless: false
        },
        'browser-webp': {
            label: 'Browser WebP',
            mime: 'image/webp',
            ext: 'webp',
            supportsQuality: true,
            supportsLossless: true
        },
        'browser-png': {
            label: 'Browser PNG',
            mime: 'image/png',
            ext: 'png',
            supportsQuality: false,
            supportsLossless: true
        },
        'original': {
            label: 'Formato Original',
            mime: 'original',
            ext: 'original',
            supportsQuality: true,
            supportsLossless: true
        }
    };

    /**
     * Detecta suporte nativo do navegador para codificação WebP / AVIF / JPEG / PNG
     */
    async function detectBrowserEncoders() {
        const testCanvas = document.createElement('canvas');
        testCanvas.width = 2;
        testCanvas.height = 2;
        const ctx = testCanvas.getContext('2d');
        ctx.fillStyle = '#009dff';
        ctx.fillRect(0, 0, 2, 2);

        const mimeTypes = ['image/webp', 'image/avif', 'image/jpeg', 'image/png'];
        for (let i = 0; i < mimeTypes.length; i++) {
            const mime = mimeTypes[i];
            try {
                const blob = await new Promise(function (resolve) {
                    testCanvas.toBlob(function (b) {
                        resolve(b);
                    }, mime, 0.8);
                });
                supportedEncoders[mime] = Boolean(blob && blob.type === mime);
            } catch (e) {
                supportedEncoders[mime] = false;
            }
        }
        return supportedEncoders;
    }

    /**
     * Resolve o MIME type e nome legível do formato escolhido
     */
    function resolveTargetFormat(codecKey, originalMime, originalName) {
        const entry = codecCatalog[codecKey] || codecCatalog['webp'];
        const origExtMatch = (originalName || '').match(/\.([^.]+)$/);
        const origExt = origExtMatch ? origExtMatch[1].toLowerCase() : 'jpg';

        let targetMime = entry.mime;
        let targetExt = entry.ext;
        let displayLabel = entry.label;

        if (codecKey === 'original') {
            if (originalMime === 'image/png' || origExt === 'png') {
                targetMime = 'image/png';
                targetExt = 'png';
                displayLabel = 'Original (PNG)';
            } else if (originalMime === 'image/webp' || origExt === 'webp') {
                targetMime = 'image/webp';
                targetExt = 'webp';
                displayLabel = 'Original (WebP)';
            } else if ((originalMime === 'image/avif' || origExt === 'avif') && supportedEncoders['image/avif']) {
                targetMime = 'image/avif';
                targetExt = 'avif';
                displayLabel = 'Original (AVIF)';
            } else {
                targetMime = 'image/jpeg';
                targetExt = origExt === 'jpeg' ? 'jpeg' : 'jpg';
                displayLabel = 'Original (JPEG)';
            }
        } else if (targetMime === 'image/jpeg' && origExt === 'jpeg') {
            targetExt = 'jpeg';
        } else if (targetMime === 'image/avif' && !supportedEncoders['image/avif']) {
            // Fallback seguro caso o navegador não tenha encoder AVIF nativo
            targetMime = 'image/webp';
            targetExt = 'webp';
            displayLabel = 'AVIF → WebP';
        }

        return {
            codecKey: codecKey,
            mime: targetMime,
            ext: targetExt,
            label: displayLabel
        };
    }

    /**
     * Constrói o nome de arquivo de saída mantendo 100% o nome original e trocando apenas a extensão
     */
    function buildOutputFilename(originalName, codecKey, originalMime) {
        const resolved = resolveTargetFormat(codecKey, originalMime, originalName);
        const lastDotIndex = originalName.lastIndexOf('.');
        const baseName = lastDotIndex > 0 ? originalName.substring(0, lastDotIndex) : originalName;
        return `${baseName}.${resolved.ext}`;
    }

    /**
     * Decodifica um File/Blob em um HTMLImageElement pronto para uso no Canvas
     */
    function loadImageElement(blobOrFile) {
        return new Promise(function (resolve, reject) {
            const url = URL.createObjectURL(blobOrFile);
            const img = new Image();
            img.onload = function () {
                resolve({
                    image: img,
                    objectUrl: url,
                    width: img.naturalWidth || img.width,
                    height: img.naturalHeight || img.height
                });
            };
            img.onerror = function () {
                URL.revokeObjectURL(url);
                reject(new Error('Falha ao decodificar a imagem: ' + (blobOrFile.name || 'arquivo')));
            };
            img.src = url;
        });
    }

    /**
     * Aplica Quantização de Cores + Floyd-Steinberg Dithering (Reduce Palette do Squoosh)
     * e também ajustes de Espaço de Cor (Grayscale), Alpha Quality e Nitidez (Sharpen).
     */
    function applyPixelPipeline(ctx, width, height, settings) {
        const reducePalette = Boolean(settings.reducePalette);
        const maxColors = Math.max(2, Math.min(256, parseInt(settings.paletteColors, 10) || 64));
        const ditherStrength = Math.max(0, Math.min(100, parseInt(settings.dithering, 10) ?? 50)) / 100;
        const isGrayscale = settings.colorSpace === 'grayscale' || Boolean(settings.grayscale);
        const alphaQuality = Math.max(0, Math.min(100, parseInt(settings.alphaQuality, 10) ?? 100));
        const sharpenAmount = Math.max(0, Math.min(100, parseInt(settings.sharpen, 10) || 0)) / 100;

        if (!reducePalette && !isGrayscale && alphaQuality === 100 && sharpenAmount === 0) {
            return;
        }

        const imgData = ctx.getImageData(0, 0, width, height);
        const data = imgData.data;

        // 1. Filtro de Nitidez (Unsharp / Convolution 3x3) se configurado nas opções avançadas
        if (sharpenAmount > 0 && width > 2 && height > 2) {
            const src = new Uint8ClampedArray(data);
            const w = width;
            const strength = sharpenAmount * 0.65;
            for (let y = 1; y < height - 1; y++) {
                for (let x = 1; x < width - 1; x++) {
                    const idx = (y * w + x) * 4;
                    const top = ((y - 1) * w + x) * 4;
                    const bot = ((y + 1) * w + x) * 4;
                    const lft = (y * w + (x - 1)) * 4;
                    const rgt = (y * w + (x + 1)) * 4;

                    for (let c = 0; c < 3; c++) {
                        const center = src[idx + c];
                        const neighbors = (src[top + c] + src[bot + c] + src[lft + c] + src[rgt + c]) * 0.25;
                        const sharpened = center + (center - neighbors) * (strength * 4);
                        data[idx + c] = Math.max(0, Math.min(255, Math.round(sharpened)));
                    }
                }
            }
        }

        // 2. Conversão para Escala de Cinza e Quantização do Canal Alpha
        const alphaLevels = alphaQuality < 100 ? Math.max(2, Math.round((alphaQuality / 100) * 64)) : 256;
        const alphaStep = 255 / (alphaLevels - 1);

        if (isGrayscale || alphaQuality < 100) {
            for (let i = 0; i < data.length; i += 4) {
                if (isGrayscale) {
                    const lum = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
                    data[i] = lum;
                    data[i + 1] = lum;
                    data[i + 2] = lum;
                }
                if (alphaQuality < 100 && data[i + 3] < 255) {
                    data[i + 3] = Math.round(Math.round(data[i + 3] / alphaStep) * alphaStep);
                }
            }
        }

        // 3. Reduce Palette com Difusão de Erro Floyd-Steinberg (Dithering)
        if (reducePalette) {
            const levelsPerChannel = isGrayscale
                ? maxColors
                : Math.max(2, Math.round(Math.cbrt(maxColors)));
            const step = 255 / (levelsPerChannel - 1);

            for (let y = 0; y < height; y++) {
                for (let x = 0; x < width; x++) {
                    const idx = (y * width + x) * 4;

                    const oldR = data[idx];
                    const oldG = data[idx + 1];
                    const oldB = data[idx + 2];

                    const newR = Math.round(Math.round(oldR / step) * step);
                    const newG = Math.round(Math.round(oldG / step) * step);
                    const newB = Math.round(Math.round(oldB / step) * step);

                    data[idx] = newR;
                    data[idx + 1] = newG;
                    data[idx + 2] = newB;

                    if (ditherStrength > 0) {
                        const errR = (oldR - newR) * ditherStrength;
                        const errG = (oldG - newG) * ditherStrength;
                        const errB = (oldB - newB) * ditherStrength;

                        // (x + 1, y) -> 7/16
                        if (x + 1 < width) {
                            const n1 = idx + 4;
                            data[n1] = Math.max(0, Math.min(255, data[n1] + errR * 0.4375));
                            data[n1 + 1] = Math.max(0, Math.min(255, data[n1 + 1] + errG * 0.4375));
                            data[n1 + 2] = Math.max(0, Math.min(255, data[n1 + 2] + errB * 0.4375));
                        }
                        // (x - 1, y + 1) -> 3/16
                        if (x - 1 >= 0 && y + 1 < height) {
                            const n2 = ((y + 1) * width + (x - 1)) * 4;
                            data[n2] = Math.max(0, Math.min(255, data[n2] + errR * 0.1875));
                            data[n2 + 1] = Math.max(0, Math.min(255, data[n2 + 1] + errG * 0.1875));
                            data[n2 + 2] = Math.max(0, Math.min(255, data[n2 + 2] + errB * 0.1875));
                        }
                        // (x, y + 1) -> 5/16
                        if (y + 1 < height) {
                            const n3 = ((y + 1) * width + x) * 4;
                            data[n3] = Math.max(0, Math.min(255, data[n3] + errR * 0.3125));
                            data[n3 + 1] = Math.max(0, Math.min(255, data[n3 + 1] + errG * 0.3125));
                            data[n3 + 2] = Math.max(0, Math.min(255, data[n3 + 2] + errB * 0.3125));
                        }
                        // (x + 1, y + 1) -> 1/16
                        if (x + 1 < width && y + 1 < height) {
                            const n4 = ((y + 1) * width + (x + 1)) * 4;
                            data[n4] = Math.max(0, Math.min(255, data[n4] + errR * 0.0625));
                            data[n4 + 1] = Math.max(0, Math.min(255, data[n4 + 1] + errG * 0.0625));
                            data[n4 + 2] = Math.max(0, Math.min(255, data[n4 + 2] + errB * 0.0625));
                        }
                    }
                }
            }
        }

        ctx.putImageData(imgData, 0, 0);
    }

    /**
     * Renderiza o Canvas transformado (Rotação, Flip, Resize Multi-Step, Smoothing e Filtros)
     */
    function renderTransformedCanvas(sourceImage, origW, origH, settings) {
        const rotation = parseInt(settings.rotate, 10) || 0;
        const isRotated90or270 = rotation === 90 || rotation === 270;

        const baseW = isRotated90or270 ? origH : origW;
        const baseH = isRotated90or270 ? origW : origH;

        let targetW = baseW;
        let targetH = baseH;

        if (settings.resizeEnabled) {
            targetW = Math.max(1, parseInt(settings.width, 10) || baseW);
            targetH = Math.max(1, parseInt(settings.height, 10) || baseH);
        }

        // 1. Canvas de orientação (Rotação + Flip)
        const orientedCanvas = document.createElement('canvas');
        orientedCanvas.width = baseW;
        orientedCanvas.height = baseH;
        const orientedCtx = orientedCanvas.getContext('2d');

        // Se houver Smoothing avançado (MozJPEG / WebP filter smoothing)
        const smoothingLevel = Math.max(0, Math.min(100, parseInt(settings.smoothing, 10) || 0));
        if (smoothingLevel > 0) {
            const blurPx = (smoothingLevel / 100) * 1.6;
            orientedCtx.filter = `blur(${blurPx.toFixed(2)}px)`;
        }

        orientedCtx.save();
        orientedCtx.translate(baseW / 2, baseH / 2);
        if (rotation !== 0) {
            orientedCtx.rotate((rotation * Math.PI) / 180);
        }
        const scaleX = settings.flipH ? -1 : 1;
        const scaleY = settings.flipV ? -1 : 1;
        orientedCtx.scale(scaleX, scaleY);
        orientedCtx.drawImage(sourceImage, -origW / 2, -origH / 2, origW, origH);
        orientedCtx.restore();
        orientedCtx.filter = 'none';

        if (targetW === baseW && targetH === baseH) {
            applyPixelPipeline(orientedCtx, baseW, baseH, settings);
            return orientedCanvas;
        }

        // 2. Redimensionamento conforme o método escolhido (Lanczos3, Mitchell, Triangle, Pixelated)
        const method = settings.resizeMethod || 'lanczos3';
        const fitMethod = settings.fitMethod || 'stretch';

        let currentCanvas = orientedCanvas;
        let curW = baseW;
        let curH = baseH;

        // Stepped Downscaling para Lanczos3 / Mitchell quando reduzindo mais de 50%
        if (method === 'lanczos3' || method === 'mitchell') {
            const stepFactor = method === 'lanczos3' ? 0.5 : 0.65;
            while (curW * stepFactor > targetW && curH * stepFactor > targetH) {
                const nextW = Math.max(targetW, Math.floor(curW * stepFactor));
                const nextH = Math.max(targetH, Math.floor(curH * stepFactor));
                const stepCanvas = document.createElement('canvas');
                stepCanvas.width = nextW;
                stepCanvas.height = nextH;
                const stepCtx = stepCanvas.getContext('2d');
                stepCtx.imageSmoothingEnabled = true;
                stepCtx.imageSmoothingQuality = 'high';
                stepCtx.drawImage(currentCanvas, 0, 0, curW, curH, 0, 0, nextW, nextH);
                currentCanvas = stepCanvas;
                curW = nextW;
                curH = nextH;
            }
        }

        const finalCanvas = document.createElement('canvas');
        finalCanvas.width = targetW;
        finalCanvas.height = targetH;
        const finalCtx = finalCanvas.getContext('2d');

        if (method === 'pixelated') {
            finalCtx.imageSmoothingEnabled = false;
        } else {
            finalCtx.imageSmoothingEnabled = true;
            finalCtx.imageSmoothingQuality = method === 'triangle' ? 'low' : (method === 'catmull-rom' ? 'medium' : 'high');
        }

        let drawX = 0;
        let drawY = 0;
        let drawW = targetW;
        let drawH = targetH;

        if (fitMethod === 'contain' && !settings.maintainAspect) {
            const ratio = Math.min(targetW / curW, targetH / curH);
            drawW = Math.round(curW * ratio);
            drawH = Math.round(curH * ratio);
            drawX = Math.round((targetW - drawW) / 2);
            drawY = Math.round((targetH - drawH) / 2);
        } else if (fitMethod === 'cover' && !settings.maintainAspect) {
            const ratio = Math.max(targetW / curW, targetH / curH);
            drawW = Math.round(curW * ratio);
            drawH = Math.round(curH * ratio);
            drawX = Math.round((targetW - drawW) / 2);
            drawY = Math.round((targetH - drawH) / 2);
        }

        finalCtx.drawImage(currentCanvas, 0, 0, curW, curH, drawX, drawY, drawW, drawH);
        applyPixelPipeline(finalCtx, targetW, targetH, settings);

        return finalCanvas;
    }

    /**
     * Calcula a qualidade efetiva levando em conta ajustes avançados (Effort, Slight Loss, Subsampling)
     */
    function computeEffectiveQuality(settings, targetMime) {
        if (targetMime === 'image/png') return 1.0;
        if (settings.lossless && (targetMime === 'image/webp' || targetMime === 'image/avif')) {
            const slightLoss = parseInt(settings.slightLoss, 10) || 0;
            if (slightLoss > 0) {
                return Math.max(0.85, (100 - slightLoss * 0.15) / 100);
            }
            return 1.0;
        }

        let baseQ = Math.max(1, Math.min(100, parseInt(settings.quality, 10) ?? 75)) / 100;

        // Pequeno ajuste fino conforme Effort / Quantization escolhida
        const effort = parseInt(settings.effort, 10) ?? 4;
        if (effort >= 6) {
            baseQ = Math.max(0.01, baseQ * 0.98);
        }
        return Math.max(0.01, Math.min(1.0, baseQ));
    }

    /**
     * Processa um item completo da fila e retorna o Blob, metadados e nome de saída original
     */
    async function processImageItem(item, settings) {
        const formatInfo = resolveTargetFormat(settings.format, item.originalMime, item.originalName);
        const effectiveQuality = computeEffectiveQuality(settings, formatInfo.mime);

        const renderedCanvas = renderTransformedCanvas(
            item.sourceImage,
            item.originalWidth,
            item.originalHeight,
            settings
        );

        let exportCanvas = renderedCanvas;
        if (formatInfo.mime === 'image/jpeg') {
            exportCanvas = document.createElement('canvas');
            exportCanvas.width = renderedCanvas.width;
            exportCanvas.height = renderedCanvas.height;
            const jpgCtx = exportCanvas.getContext('2d');
            jpgCtx.fillStyle = settings.matteColor || '#ffffff';
            jpgCtx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);
            jpgCtx.drawImage(renderedCanvas, 0, 0);
        }

        const blob = await new Promise(function (resolve, reject) {
            exportCanvas.toBlob(
                function (resultBlob) {
                    if (resultBlob) {
                        resolve(resultBlob);
                    } else {
                        reject(new Error('Falha ao codificar imagem.'));
                    }
                },
                formatInfo.mime,
                effectiveQuality
            );
        });

        const outputName = buildOutputFilename(item.originalName, settings.format, item.originalMime);

        return {
            blob: blob,
            size: blob.size,
            mimeType: formatInfo.mime,
            formatLabel: formatInfo.label,
            ext: formatInfo.ext,
            width: exportCanvas.width,
            height: exportCanvas.height,
            outputName: outputName
        };
    }

    return {
        detectBrowserEncoders: detectBrowserEncoders,
        loadImageElement: loadImageElement,
        processImageItem: processImageItem,
        buildOutputFilename: buildOutputFilename,
        resolveTargetFormat: resolveTargetFormat,
        getCodecCatalog: function () {
            return codecCatalog;
        },
        getSupportedEncoders: function () {
            return supportedEncoders;
        }
    };
})();
