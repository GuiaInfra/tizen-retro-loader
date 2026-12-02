# Pendências: Tizen Retro Loader

Estado: versão 0.4.0 validada na TV, exceto capas. 0.4.1 (capas preparadas no PC) a testar.
Ler o `CLAUDE.md` antes.

## Teste na TV da 0.4.1 (02/12/2026)
Funcionou: Neo Geo Double Dragon (FBA 2012) perfeito; Final Fight perfeito no FBA 2012 CPS-1.
Corrigido em `claude/correcoes-041` (entra na 0.5.0):
1. pasta salva errada (ex.: System Volume Information) é refeita pela detecção automática;
2. seletor e varredura escondem System Volume Information, $RECYCLE.BIN, found.000;
3. id do console também vale como pasta (roms/a2600 do Retro Loader Prep);
4. console sem pasta mostra "esperado em roms/<id>" em vez de abrir o seletor;
9. V-Sync desligado por padrão (opção em Configurações);
10. Retro Loader Prep: ISO de PSP vai para _revisar;
CPS-1 abre por padrão no FBA 2012 CPS-1 (lista do gamelist.txt do núcleo); Neo Geo já era FBA 2012.
Falta:
5. 32X: **corrigido no núcleo** (branch `claude/picodrive`): o PicoDrive web quebrava em qualquer
   ROM por (a) `mmap` com assinatura errada no memmap.h (trap "unreachable") e (b) dica de endereço
   recusada pelo Emscripten. Compilado no extra-cores.yml; diagnóstico mostra "32X startup" sem
   erro. App busca o PicoDrive no GitHub Pages do repositório (rodar Build no main). Testar na TV.
6. PS1 grande fecha o app / reiniciou a TV: o CD inteiro ia para a RAM. **Feito** em
   `claude/jogos-grandes` (app/usbfs.js): arquivos > 16 MB lidos do pendrive sob demanda.
   Testar na TV: Gran Turismo e Castlevania; também o KOF 2003 (item 7, zip de 80 MB).
7. KOF 2003 (80 MB) fecha o app nos dois núcleos (criptografado? romset?).
8. Áudio estourando no Neo Geo Cup 98 nos dois núcleos (driver de áudio web, buffer).
11. N64 (Star Fox 64): listras amarelas e lento; GLideN64 em GLES2; avaliar GLES3/WebGL2,
    -O3/-msimd128, padrões leves; smoke test 3D.
Anotado para depois: ao sair do jogo voltar à biblioteca do mesmo sistema com o jogo
selecionado; liberar memória e parar animações da biblioteca durante o jogo.
Já na TV: God of War (PSP) foi para roms/psx antes da correção; apagar à mão.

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
