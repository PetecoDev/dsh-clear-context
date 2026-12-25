# `/clear` para DeepSeek Harness

Limpa o histórico enviado ao modelo sem abrir outro chat. Ao executar `/clear`, o plugin grava um marcador vazio pelo mecanismo de substituição do `/compact`: não chama o modelo para resumir e não mantém mensagens anteriores no contexto da conversa. O histórico visual e o registro da sessão continuam intactos.

## Instalação

1. Clone este repositório ou baixe e extraia o ZIP pelo GitHub.
2. No DeepSeek Harness, abra **Plugins → Add plugin** e selecione a pasta que contém `package.json` e `cordis.patch.yml`.
3. Na conversa que você quer limpar, aguarde o fim do turno, digite `/clear` sem argumentos e envie.

Mantenha a pasta no lugar após a instalação: o DSH vincula o diretório local. O manifesto aceita o **DSH `0.2.2-rc.5`**; outras versões não foram validadas. Não é necessário compilar nem instalar dependências nesta pasta.

## O que não é limpo

O prompt de sistema e as definições de ferramentas continuam ocupando contexto. Por isso, o medidor pode continuar longe de 0% mesmo após o corte. O comando não apaga o chat do disco, não remove ferramentas e não desativa memória externa ou contexto que outros plugins possam acrescentar depois.

## Verificação

`node --check index.js` verifica a sintaxe. `verify.cjs` testa o comando e a reabertura de uma sessão sintética, usando os módulos reais do DSH sem fazer chamadas ao modelo. Execute-o com o runtime da instalação, com `DSH_INSTALL_DIR` apontando para o pacote `@deepseek-ai/dsh`. No Desktop, use o executável Electron correspondente com `ELECTRON_RUN_AS_NODE=1`.
