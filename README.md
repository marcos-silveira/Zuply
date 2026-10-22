# Zuply Squoosh — Conversor e Otimizador de Imagens em Lote

Aplicação web **100% Frontend (Client-Side)** inspirada no [Squoosh.app](https://squoosh.app/), projetada para converter, redimensionar e comprimir **múltiplas imagens simultaneamente** sem envio para servidor, sem necessidade de login, **persistindo todas as suas configurações no `localStorage`** e **salvando com 100% do nome original de cada arquivo**.

---

## Principais Recursos

1. **Card Flutuante Idêntico ao Squoosh (`Edit` / `Compress` / `Advanced settings`):**
   - **Edit:**
     - **Orientação Rápida:** Girar `-90°`, `+90°`, espelhar horizontalmente (`Flip H`), espelhar verticalmente (`Flip V`) e botão de restaurar padrão.
     - **Resize:** Métodos `Lanczos3`, `Mitchell`, `Catmull-Rom`, `Triangle (Bilinear)` e `Nearest Neighbor (Pixelado)`, Presets (`100%`, `75%`, `50%`, `25%`, `Full HD 1920px`, `HD 1280px`, `Web 800px` ou `Personalizado`), `Width`, `Height`, `Maintain aspect ratio` e `Fit method` (`Stretch`, `Contain`, `Cover`).
     - **Reduce palette:** Quantização de `2` a `256` cores com **Floyd-Steinberg Dithering** (`0%` a `100%`).
   - **Compress:**
     - Seleção de formato/codec: `MozJPEG (.jpg)`, `WebP (.webp)`, `AVIF (.avif)`, `OxiPNG (.png)`, `Browser JPEG`, `Browser WebP`, `Browser PNG` e `Manter Formato Original`.
     - Controle `Quality` (`1` a `100`) e modo `Lossless (Sem perda)`.
     - Gaveta expansível **`> Advanced settings`** com `Channels` (`YCbCr`, `RGB`, `Grayscale`), `Effort` (`0–9`), `Smoothing` (`0–100`), `Sharpness` (`0–100`), `Alpha quality` (`0–100`), `Subsample chroma` (`4:2:0`, `4:2:2`, `4:4:4`), `Quantization table` (`JPEG Annex K`, `Flat`, `MSSIM Kodak`, `ImageMagick`, `PSNR-HVS`), `Progressive rendering`, `Optimize Huffman tables` e cor `Matte` para transparência em JPEG.
   - **Badge Squoosh `[ ↓ 81% | 12.0 kB ]` + Botão Orgânico Azul de Download:** Exibe claramente o percentual poupado, tamanho final, dimensões, formato e o nome exato do arquivo que será salvo.

2. **Persistência Automática no `localStorage` (`zuply_squoosh_preferences_v2`):**
   - Qualquer configuração escolhida (formato, qualidade, redimensionamento, paleta, opções avançadas e estado do menu avançado) é salva instantaneamente no `localStorage`.
   - Ao recarregar a página ou abrir novamente depois, a aplicação já nasce configurada exatamente como você deixou — inclusive exibindo a **Barra de Configuração Padrão** já na tela inicial antes mesmo de soltar as imagens.

3. **Clareza Total do que será Baixado + Nome Original Preservado:**
   - Tanto na tela inicial quanto dentro do editor e nos botões do topo (`Salvar X (.jpg) na Pasta`, `Baixar .ZIP (X .jpg)`), o sistema informa explicitamente a extensão, o formato, a qualidade e o nome exato de saída (`nome-original.ext`).

---

## Estrutura de Pastas e Arquivos

```text
Zuply/
├── index.html                   # Interface principal SPA (Dropzone + Painel Squoosh + Fila em Lote)
├── manifest.json                # Manifesto Progressive Web App (PWA) com ícones oficiais
├── sw.js                        # Service Worker para instalação como App e funcionamento offline
├── favicon.ico                  # Favicon clássico em formato ICO
├── README.md                    # Documentação técnica e operacional do projeto
├── images/
│   ├── logo.jpeg                # Arte original da logo Zuply Squoosh (2048x2048)
│   ├── icon-512.png             # Ícone PWA de alta resolução (512x512)
│   ├── icon-192.png             # Ícone PWA padrão (192x192)
│   ├── apple-touch-icon.png     # Ícone dedicado para iOS / Apple (180x180)
│   ├── favicon-64.png           # Favicon PNG 64x64
│   └── favicon-32.png           # Favicon PNG 32x32
└── assets/
    ├── css/
    │   └── styles.css           # Cabeçalhos Squoosh (#009dff), badge seta, botão blob duplo e xadrez
    └── js/
        ├── ui.js                # Sistema de Toasts, Modal de Confirmação e formatadores de bytes
        ├── zip-builder.js       # Gerador nativo de arquivos .ZIP em memória (CRC32 + UTF-8)
        ├── image-processor.js   # Engine Canvas (Lanczos3, Floyd-Steinberg Dithering, Sharpen, Codecs)
        ├── viewport.js          # Controlador de Zoom, Pan e Divisor Antes/Depois sincronizado
        └── app.js               # Persistência localStorage, fila em lote e salvamento com nome original
```

---

## Como Executar

1. **Abrir diretamente no navegador:**
   Abra o arquivo `index.html` no navegador.
2. **Ou rodar com servidor PHP embutido:**
   ```bash
   cd /Users/marcossilveira/projetos-web/Zuply
   php -S localhost:8085
   ```
   E acesse `http://localhost:8085`.
