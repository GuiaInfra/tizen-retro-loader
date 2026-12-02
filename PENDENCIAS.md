# Pendências: Tizen Retro Loader

Estado: versão 0.4.0 validada na TV, exceto capas. 0.4.1 (capas preparadas no PC) a testar.
Ler o `CLAUDE.md` antes.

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
2. **Vídeo pré-configurado**: `video_vsync = "false"` nos defaults.
3. **PAL/NTSC automático** pela região do nome identificado ((Europe) → PAL).
4. **Zip**: arcade sempre zip intacto; console → descompactar na memória antes do core
   (detectar extensão interna, ex. `.32x` dentro do zip). `.rar` precisa de lib extra.
5. 32X: PicoDrive trava ao iniciar ("unreachable").
6. Remover reset do botão Share/Select; sons/música estilo Wii opcionais.
7. Projeto futuro: remake do Kenseiden na Godot (só quando ele pedir).
