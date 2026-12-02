# Pendências: Tizen Retro Loader

Estado: versão 0.4.0 validada na TV, exceto capas. 0.4.1 (capas preparadas no PC) a testar.
Ler o `CLAUDE.md` antes.

## Interface nova (pedido de 02/12/2026)
- **Fase 1 (0.5.0, branch `claude/interface-gx`)**: tela estilo USB Loader GX, favoritos, trocar
  capa, relógio, configurações básicas. Falta testar na TV.
- **Fase 2**: tela própria de mapeamento do controle; Share+R1 salva / Share+L1 carrega estado
  (Share deixa de dar reset); menu continua L3+R3; V-Sync desligado por padrão (com opção);
  região automática PAL/NTSC pelo nome identificado (conferir as opções de cada core).

## Próxima versão
0. **Preparar pendrive no PC** (`tools/preparar-pendrive`, branch `claude/preparar-pendrive`):
   rodar `--simular` na pasta de jogos, revisar o relatório, rodar de verdade, instalar a
   tarefa; copiar para o pendrive e instalar o .wgt 0.4.1 na TV (capas devem aparecer sem
   precisar de "Atualizar capas").
1. **Capas**: corrigido (branch `claude/capas`, já no `main`). Se a gravação no
   pendrive falha, a capa aparece na hora (blob), a URL que funcionou fica em `meta.cu`, e o
   resumo de "Atualizar capas" mostra "N capas não gravadas no pendrive (erro)" com o erro
   de cada tentativa (openFile / resolveDir / createFile / openStream). Testes passando.
   **Falta na TV:** instalar, rodar Atualizar capas, anotar a mensagem de erro exibida e,
   com ela, corrigir a gravação de verdade (pasta `retroarchplus` ficou vazia).
4. **Zip**: arcade sempre zip intacto; console → descompactar na memória antes do core
   (detectar extensão interna, ex. `.32x` dentro do zip). `.rar` precisa de lib extra.
5. 32X: PicoDrive trava ao iniciar ("unreachable").
6. Remover reset do botão Share/Select; sons/música estilo Wii opcionais.
7. Projeto futuro: remake do Kenseiden na Godot (só quando ele pedir).
