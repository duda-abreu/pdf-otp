# PDF OTP

Extensão para Opera GX, Chrome e Edge que abre PDFs num leitor próprio. Dá para ler, reescrever o texto do arquivo, folhear como livro e usar mais de 50 ferramentas. Tudo roda no computador, sem conta e sem enviar arquivo.

![Edição de texto](docs/editar.png)

## Instalar

1. Baixe o ZIP da versão mais nova em [Releases](https://github.com/duda-abreu/pdf-otp/releases) e extraia numa pasta fixa.
2. Abra `opera://extensions` (ou `chrome://extensions`).
3. Ligue o **Modo do desenvolvedor**.
4. Clique em **Carregar sem compactação** e escolha a pasta.
5. Para abrir PDFs baixados, entre em **Detalhes** e ligue **Permitir acesso a URLs de arquivos**.

Se tiver outra extensão de PDF, desligue para as duas não brigarem.

## O que faz

**Ler.** Zoom, duas páginas, rolagem horizontal, busca, miniaturas, sumário, marcadores, leitura em voz alta, apresentação. Volta na página onde você parou. Marca-texto, desenho, texto e imagem por cima da página.

Pare o mouse em “Figura 3”, “Tabela 1”, “Equação (2)”, “[12]” ou “Silva (2020)” e o trecho aparece numa janelinha, sem sair da página. O painel **Destaques** reúne tudo que você marcou, aceita anotações suas e vira resumo para copiar, Word ou Markdown.

**Texto.** O conteúdo sem a diagramação do PDF, ajustado à janela, com tamanho de letra, largura e espaço entre linhas.

**Editar.** Clique num parágrafo e continue escrevendo. A fonte, o tamanho, a cor e o alinhamento são os do próprio PDF, e a linha quebra sozinha. O texto é trocado dentro do arquivo, não coberto. Se o PDF não traz uma letra, ela vem da mesma fonte instalada no computador ou da mais parecida. Também move blocos, troca imagens, assina, cria links, campos e tarjas.

**Escaneado.** PDF feito de imagem ganha o botão **Tornar escaneado editável**: reconhece as letras, endireita a página e troca a imagem por texto. Também dá para só deixar pesquisável, sem mudar a aparência.

**Livro.** Livro aberto em 3D, com página que vira ao clicar ou arrastar, para frente e para trás, seis luzes, cor de papel, mesa e capa, lupa, caneta, lápis e marcadores que seguem a linha do texto. O que você desenha fica salvo no PDF.

**Tarja automática.** Informe nomes, documentos ou palavras e marque CPF, CNPJ, RG, e-mail, telefone, cartão e CEP. A ferramenta mostra tudo que achou, você confere, e as letras cobertas são apagadas do arquivo, também de campos, links, marcadores e metadados. Antes de baixar, o PDF é reaberto e conferido; se sobrar algo, nada é baixado.

**Recuperação.** Se a aba cair antes de salvar, o PDF OTP oferece as mudanças de volta quando você abrir o arquivo ou a estante.

![Modo livro](docs/livro.png)

**Ferramentas.**

| Grupo | Exemplos |
|---|---|
| Organizar | juntar, dividir, reordenar, girar, recortar, tirar páginas vazias, intercalar frente e verso |
| Converter para PDF | imagens, câmera, Word, Excel, PowerPoint, HTML, texto |
| Converter de PDF | Word, Excel, PowerPoint, JPG, PNG, TIFF, HTML, TXT, RTF, XML, Markdown |
| Padronizar | numeração, Bates, cabeçalho, marca d'água, livreto, várias por folha, pôster |
| Otimizar e proteger | comprimir, reparar, senha, limpar metadados, tarja automática |
| Extrair e revisar | OCR, imagens, tabelas, comentários, busca em vários, comparação |
| Formulários | criar campos, exportar respostas, preencher com CSV |
| Automatizar | encadear ações e rodar em lote |

## Limites

- OCR em português e inglês. Erra em foto ruim e quase não lê letra de mão. A fonte do texto reconhecido é a mais parecida entre Times, Helvetica e Courier.
- A prévia depende de o PDF ter texto e legendas no formato comum. O modo Texto pode embaralhar fórmulas e páginas muito diagramadas; use **Ver original**.
- PDF protegido contra edição aceita marcações, mas para mudar o texto é preciso tirar a senha.
- A tarja automática acha texto e página escaneada lida por OCR. Texto dentro de foto numa página comum precisa ser coberto à mão. Confira a lista: nenhum detector acha tudo.
- Não assina com certificado digital nem emite PDF/A ou PDF/X certificado.
- Word, Excel e PowerPoint para PDF passam pela janela de impressão. Arquivos com layout complexo podem mudar um pouco.
- PDF para Word recria parágrafos, tabelas simples e imagens. Páginas muito diagramadas pedem ajuste.

## Permissões

O acesso aos sites serve para reconhecer quando um endereço é PDF e abrir no leitor. Preferências, marcadores e assinaturas salvas ficam só no navegador. Detalhes em [PRIVACY.md](PRIVACY.md).

## Estrutura

```
background.js   redireciona PDFs para o leitor
src/app.js      leitor
src/engine.js   lê e reescreve o conteúdo da página
src/editor.js   tela de edição
src/book.js     modo livro (WebGL)
src/flow.js     modo texto
src/peek.js     prévia de figuras e referências
src/notes.js    painel de destaques e resumo
src/draft.js    recuperação de mudanças não salvas
src/catalog.js  lista de ferramentas
src/ops.js      operações em PDF
src/ocr.js      reconhecimento de texto (com ocr-worker.js)
src/office.js   Word, Excel, PowerPoint e afins
vendor/         PDF.js, pdf-lib e Tesseract
```

Não tem build. Mudou o código, clique em recarregar na página de extensões.

## Licença

MIT. As bibliotecas em `vendor/` têm as próprias licenças.
