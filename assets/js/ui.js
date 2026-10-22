/**
 * Módulo de Interface (UI): Toasts, Modais de Confirmação e Formatadores.
 * Seguindo estritamente o padrão modular sem uso de `class`.
 */
const UI = (function () {
    'use strict';

    /**
     * Formata tamanho em bytes para leitura humana (B, KB, MB)
     */
    function formatBytes(bytes, decimals = 1) {
        if (!bytes || bytes === 0) return '0 B';
        const k = 1024;
        const dm = decimals < 0 ? 0 : decimals;
        const sizes = ['B', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
    }

    /**
     * Calcula a diferença percentual entre o tamanho original e o otimizado
     */
    function calculateSavings(originalBytes, compressedBytes) {
        if (!originalBytes || !compressedBytes) {
            return { percent: 0, label: '0%', isSmaller: true };
        }
        const diff = compressedBytes - originalBytes;
        const percent = Math.round((Math.abs(diff) / originalBytes) * 100);

        if (diff <= 0) {
            return {
                percent: percent,
                label: percent === 0 ? '0%' : `-${percent}%`,
                isSmaller: true
            };
        } else {
            return {
                percent: percent,
                label: `+${percent}%`,
                isSmaller: false
            };
        }
    }

    /**
     * Exibe uma notificação Toast flutuante (substitui alert nativo)
     */
    function showToast(message, type = 'info', duration = 3500) {
        const container = document.getElementById('toast-container');
        if (!container) return;

        const colorMap = {
            success: 'border-emerald-500/50 bg-slate-900/95 text-emerald-300',
            error: 'border-rose-500/50 bg-slate-900/95 text-rose-300',
            warning: 'border-amber-500/50 bg-slate-900/95 text-amber-300',
            info: 'border-sky-500/50 bg-slate-900/95 text-sky-300'
        };

        const iconMap = {
            success: `<svg class="w-5 h-5 text-emerald-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg>`,
            error: `<svg class="w-5 h-5 text-rose-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>`,
            warning: `<svg class="w-5 h-5 text-amber-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/></svg>`,
            info: `<svg class="w-5 h-5 text-sky-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>`
        };

        const toast = document.createElement('div');
        toast.className = `flex items-center gap-3 px-4 py-3 rounded-xl border shadow-2xl backdrop-blur-md transform transition-all duration-300 translate-y-2 opacity-0 ${colorMap[type] || colorMap.info}`;
        toast.innerHTML = `
            ${iconMap[type] || iconMap.info}
            <span class="text-sm font-medium text-slate-100">${message}</span>
        `;

        container.appendChild(toast);

        requestAnimationFrame(function () {
            toast.classList.remove('translate-y-2', 'opacity-0');
        });

        setTimeout(function () {
            toast.classList.add('translate-y-2', 'opacity-0');
            setTimeout(function () {
                if (toast.parentNode) {
                    toast.parentNode.removeChild(toast);
                }
            }, 300);
        }, duration);
    }

    /**
     * Exibe um modal de confirmação reutilizável que retorna uma Promise<boolean>
     */
    function confirmDialog(options) {
        const title = options.title || 'Confirmar Ação';
        const message = options.message || 'Deseja continuar?';
        const confirmText = options.confirmText || 'Confirmar';
        const cancelText = options.cancelText || 'Cancelar';
        const danger = Boolean(options.danger);

        return new Promise(function (resolve) {
            const modal = document.getElementById('confirm-modal');
            const titleEl = document.getElementById('confirm-modal-title');
            const msgEl = document.getElementById('confirm-modal-message');
            const btnConfirm = document.getElementById('confirm-modal-accept');
            const btnCancel = document.getElementById('confirm-modal-cancel');

            if (!modal || !titleEl || !msgEl || !btnConfirm || !btnCancel) {
                resolve(false);
                return;
            }

            titleEl.textContent = title;
            msgEl.textContent = message;
            btnConfirm.textContent = confirmText;
            btnCancel.textContent = cancelText;

            if (danger) {
                btnConfirm.className = 'px-4 py-2 rounded-lg text-sm font-semibold text-white bg-rose-600 hover:bg-rose-500 transition-colors cursor-pointer';
            } else {
                btnConfirm.className = 'px-4 py-2 rounded-lg text-sm font-semibold text-white bg-[#ff0055] hover:bg-[#e0004b] transition-colors cursor-pointer';
            }

            modal.classList.remove('hidden');
            modal.classList.add('flex');

            function cleanup(result) {
                modal.classList.add('hidden');
                modal.classList.remove('flex');
                btnConfirm.removeEventListener('click', onConfirm);
                btnCancel.removeEventListener('click', onCancel);
                resolve(result);
            }

            function onConfirm() {
                cleanup(true);
            }

            function onCancel() {
                cleanup(false);
            }

            btnConfirm.addEventListener('click', onConfirm);
            btnCancel.addEventListener('click', onCancel);
        });
    }

    return {
        formatBytes: formatBytes,
        calculateSavings: calculateSavings,
        showToast: showToast,
        confirmDialog: confirmDialog
    };
})();

