# Privacidade

O PDF OTP não coleta, não envia e não vende dados. Não tem servidor, conta, anúncio nem estatística de uso.

**Seus arquivos.** PDFs, imagens e documentos são abertos e alterados dentro do navegador. Nada é enviado. O reconhecimento de texto (OCR) também roda no computador.

**O que fica salvo no navegador.** Preferências, lista dos últimos PDFs abertos (nome, endereço e página em que você parou), marcadores, sequências de ferramentas e assinaturas que você escolher guardar. Suas anotações sobre os destaques também ficam aqui.

**Mudanças não salvas.** Enquanto você altera um PDF, uma cópia temporária dele fica guardada no navegador, sem senha se você estiver editando o texto de um PDF aberto com senha. Ela é apagada quando você salva ou descarta, ou depois de 30 dias.

Remover a extensão apaga tudo isso.

**Por que cada permissão existe**

| Permissão | Uso |
|---|---|
| Acesso aos sites | Reconhecer quando a resposta de um endereço é um PDF, baixar esse PDF para o leitor e capturar ou imprimir a página quando você pede |
| Navegação (`webNavigation`) | Abrir no leitor os PDFs do computador e endereços terminados em .pdf. O navegador descreve isso como "ler seu histórico", mas a extensão não consulta nem guarda histórico |
| Redirecionamento (`declarativeNetRequest`) | Trocar o leitor padrão pelo PDF OTP |
| Armazenamento | Guardar os itens acima |
| Menu de contexto | Opções "Abrir no PDF OTP" e "Página da web para PDF" |
| Scripts (`scripting`) | Chamar a impressão da página quando você pede |

Dúvidas: [abra uma issue](https://github.com/duda-abreu/pdf-otp/issues).
