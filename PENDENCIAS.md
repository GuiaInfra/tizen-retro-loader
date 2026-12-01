# Pendências: Tizen Retro Loader

Estado: versão 0.4.0 validada na TV, exceto capas. Ler o `CLAUDE.md` antes.

## Próxima versão
1. **Capas**: corrigido no branch `claude/capas` (sem commit ainda). Se a gravação no
   pendrive falha, a capa aparece na hora (blob), a URL que funcionou fica em `meta.cu`, e o
   resumo de "Atualizar capas" mostra "N capas não gravadas no pendrive (erro)" com o erro
   de cada tentativa (openFile / resolveDir / createFile / openStream). Testes passando.
   **Falta na TV:** instalar, rodar Atualizar capas, anotar a mensagem de erro exibida e,
   com ela, corrigir a gravação de verdade (pasta `retroarchplus` ficou vazia).
1b. `tests/test-bios.js` falha já no `main` (`summary`: `w.__core` indefinido); investigar.
2. **Vídeo pré-configurado**: `video_vsync = "false"` nos defaults.
3. **PAL/NTSC automático** pela região do nome identificado ((Europe) → PAL).
4. **Zip**: arcade sempre zip intacto; console → descompactar na memória antes do core
   (detectar extensão interna, ex. `.32x` dentro do zip). `.rar` precisa de lib extra.
5. 32X: PicoDrive trava ao iniciar ("unreachable").
6. Remover reset do botão Share/Select; sons/música estilo Wii opcionais.
7. Projeto futuro: remake do Kenseiden na Godot (só quando ele pedir).
