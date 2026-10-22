/**
 * Gerador nativo de arquivos .ZIP no navegador (Vanilla JS puro, sem dependências externas).
 * Preserva nomes originais em UTF-8 e empacota imagens já comprimidas instantaneamente.
 */
const ZipBuilder = (function () {
    'use strict';

    // Tabela CRC32 pré-computada para máxima velocidade
    const crcTable = (function () {
        const table = new Uint32Array(256);
        for (let n = 0; n < 256; n++) {
            let c = n;
            for (let k = 0; k < 8; k++) {
                c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
            }
            table[n] = c >>> 0;
        }
        return table;
    })();

    /**
     * Calcula o CRC32 de um Uint8Array
     */
    function crc32(bytes) {
        let crc = 0xFFFFFFFF;
        for (let i = 0; i < bytes.length; i++) {
            crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[i]) & 0xFF];
        }
        return (crc ^ 0xFFFFFFFF) >>> 0;
    }

    /**
     * Converte data JS para formato DOS (Time & Date) usado no cabeçalho ZIP
     */
    function getDosDateTime(date) {
        const year = Math.max(1980, date.getFullYear());
        const dosTime = ((date.getHours() & 0x1F) << 11) |
                        ((date.getMinutes() & 0x3F) << 5) |
                        ((Math.floor(date.getSeconds() / 2)) & 0x1F);
        const dosDate = (((year - 1980) & 0x7F) << 9) |
                        (((date.getMonth() + 1) & 0x0F) << 5) |
                        (date.getDate() & 0x1F);
        return { dosTime: dosTime, dosDate: dosDate };
    }

    /**
     * Garante que nomes duplicados na mesma fila não se sobrescrevam dentro do ZIP
     */
    function resolveUniqueFilename(desiredName, usedNamesMap) {
        if (!usedNamesMap[desiredName]) {
            usedNamesMap[desiredName] = 1;
            return desiredName;
        }
        const count = usedNamesMap[desiredName];
        usedNamesMap[desiredName] = count + 1;
        const dotIdx = desiredName.lastIndexOf('.');
        if (dotIdx === -1) {
            return `${desiredName} (${count})`;
        }
        const base = desiredName.slice(0, dotIdx);
        const ext = desiredName.slice(dotIdx);
        return `${base} (${count})${ext}`;
    }

    /**
     * Cria um Blob .zip a partir de uma lista de objetos { name: string, blob: Blob }
     */
    async function createZipBlob(files) {
        const encoder = new TextEncoder();
        const localParts = [];
        const centralDirectoryParts = [];
        const usedNamesMap = {};
        let currentOffset = 0;
        const now = getDosDateTime(new Date());

        for (let i = 0; i < files.length; i++) {
            const item = files[i];
            const safeName = resolveUniqueFilename(item.name, usedNamesMap);
            const nameBytes = encoder.encode(safeName);
            const arrayBuffer = await item.blob.arrayBuffer();
            const fileBytes = new Uint8Array(arrayBuffer);
            const fileCrc = crc32(fileBytes);
            const fileSize = fileBytes.byteLength;

            // Local File Header (30 bytes + nome do arquivo)
            const localHeader = new ArrayBuffer(30 + nameBytes.length);
            const localView = new DataView(localHeader);
            localView.setUint32(0, 0x04034b50, true); // Assinatura PK\x03\x04
            localView.setUint16(4, 20, true);         // Versão necessária (2.0)
            localView.setUint16(6, 0x0800, true);     // Bit 11 ativo: UTF-8 filename
            localView.setUint16(8, 0, true);          // Método: 0 (STORE - imagens já são comprimidas)
            localView.setUint16(10, now.dosTime, true);
            localView.setUint16(12, now.dosDate, true);
            localView.setUint32(14, fileCrc, true);
            localView.setUint32(18, fileSize, true);
            localView.setUint32(22, fileSize, true);
            localView.setUint16(26, nameBytes.length, true);
            localView.setUint16(28, 0, true);         // Extra field length
            new Uint8Array(localHeader, 30).set(nameBytes);

            localParts.push(localHeader);
            localParts.push(fileBytes);

            // Central Directory File Header (46 bytes + nome do arquivo)
            const centralHeader = new ArrayBuffer(46 + nameBytes.length);
            const centralView = new DataView(centralHeader);
            centralView.setUint32(0, 0x02014b50, true); // Assinatura PK\x01\x02
            centralView.setUint16(4, 20, true);         // Version made by
            centralView.setUint16(6, 20, true);         // Version needed
            centralView.setUint16(8, 0x0800, true);     // UTF-8 flag
            centralView.setUint16(10, 0, true);         // STORE
            centralView.setUint16(12, now.dosTime, true);
            centralView.setUint16(14, now.dosDate, true);
            centralView.setUint32(16, fileCrc, true);
            centralView.setUint32(20, fileSize, true);
            centralView.setUint32(24, fileSize, true);
            centralView.setUint16(28, nameBytes.length, true);
            centralView.setUint16(30, 0, true);         // Extra field length
            centralView.setUint16(32, 0, true);         // Comment length
            centralView.setUint16(34, 0, true);         // Disk number
            centralView.setUint16(36, 0, true);         // Internal attributes
            centralView.setUint32(38, 0, true);         // External attributes
            centralView.setUint32(42, currentOffset, true); // Offset do Local Header
            new Uint8Array(centralHeader, 46).set(nameBytes);

            centralDirectoryParts.push(centralHeader);
            currentOffset += localHeader.byteLength + fileSize;
        }

        let centralDirectorySize = 0;
        for (let i = 0; i < centralDirectoryParts.length; i++) {
            centralDirectorySize += centralDirectoryParts[i].byteLength;
        }

        // End of Central Directory Record (22 bytes)
        const eocd = new ArrayBuffer(22);
        const eocdView = new DataView(eocd);
        eocdView.setUint32(0, 0x06054b50, true); // Assinatura PK\x05\x06
        eocdView.setUint16(4, 0, true);
        eocdView.setUint16(6, 0, true);
        eocdView.setUint16(8, files.length, true);
        eocdView.setUint16(10, files.length, true);
        eocdView.setUint32(12, centralDirectorySize, true);
        eocdView.setUint32(16, currentOffset, true);
        eocdView.setUint16(20, 0, true);

        return new Blob([...localParts, ...centralDirectoryParts, eocd], {
            type: 'application/zip'
        });
    }

    return {
        createZipBlob: createZipBlob
    };
})();

