# Pendências: Tizen Retro Loader

Estado: versão 0.4.0 validada na TV, exceto capas. Ler o `CLAUDE.md` antes.

## Próxima versão
1. **Capas** — o app JÁ baixa de `raw.githubusercontent.com/libretro-thumbnails/...`
   (não usa thumbnails.libretro.com). Pasta `retroarchplus` apareceu **vazia** no pendrive:
   `createDirectory` funcionou, mas a gravação de arquivos (`openFile(path,"w")`) deve ter
   falhado. Bug confirmado no código: quando a gravação falha, `fetchCover` devolve
   `{remote}` mas `updateCovers` não limpa `lib.urls[...]` → a capa remota só aparece ao
   reabrir a biblioteca. Corrigir: usar a URL remota/blob na hora, mostrar erro de gravação
   na tela, testar API de escrita alternativa (resolve "rw" + createFile/openStream).
2. **Vídeo pré-configurado**: `video_vsync = "false"` nos defaults.
3. **PAL/NTSC automático** pela região do nome identificado ((Europe) → PAL).
4. **Zip**: arcade sempre zip intacto; console → descompactar na memória antes do core
   (detectar extensão interna, ex. `.32x` dentro do zip). `.rar` precisa de lib extra.
5. 32X: PicoDrive trava ao iniciar ("unreachable").
6. Remover reset do botão Share/Select; sons/música estilo Wii opcionais.
7. Projeto futuro: remake do Kenseiden na Godot (só quando ele pedir).
