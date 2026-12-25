# Bibliotecas de terceiros

| Arquivos | Projeto | Versão | Licença |
|---|---|---|---|
| `pdfjs/` | [PDF.js](https://github.com/mozilla/pdf.js) (`pdfjs-dist`) | 5.4.530 | Apache 2.0, em `pdfjs/LICENSE.txt` |
| `pdfjs/standard_fonts/` | Foxit e Liberation | | nos arquivos `LICENSE_*.txt` da pasta |
| `pdfjs/wasm/` | OpenJPEG | | nos arquivos `LICENSE_*.txt` da pasta |
| `pdf-lib.js` | [@cantoo/pdf-lib](https://github.com/cantoo-scribe/pdf-lib) (`dist/pdf-lib.esm.min.js`) | 2.6.5 | MIT, em `pdf-lib.LICENSE.txt` |
| `tesseract/tesseract.esm.min.js`, `tesseract/worker.min.js` | [Tesseract.js](https://github.com/naptha/tesseract.js) | 7.0.0 | Apache 2.0, em `tesseract/LICENSE.txt` |
| `tesseract/tesseract-core-simd-lstm.wasm.js` | [Tesseract.js-core](https://github.com/naptha/tesseract.js-core) | 7.0.0 | Apache 2.0, em `tesseract/LICENSE.txt` |
| `tesseract/*.traineddata.gz.json` | [tessdata](https://github.com/naptha/tessdata), português e inglês | 1.0.0 | MIT no pacote; modelos originais do Tesseract em Apache 2.0 |

O código é o publicado no npm, sem mudança. A loja da Opera só aceita alguns tipos de arquivo, por isso:

- `.mjs` virou `.js` e as licenças ganharam `.txt`, com o mesmo conteúdo;
- `.bcmap`, `.pfb`, `.ttf`, `.wasm` e `.gz` viraram `.json`, com os mesmos bytes em base64. `src/util.js` e `src/ocr-worker.js` desfazem isso ao carregar.
