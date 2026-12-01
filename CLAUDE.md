# Tizen Retro Loader — resumo do projeto (leia antes de começar)

Projeto do Anderson. Responder sempre em **português**, um passo de cada vez,
devagar quando ele estiver na frente da TV. Atualizar este arquivo no fim de cada etapa.

## O que é
App web (.wgt) para TV Samsung Tizen que roda RetroArch (WebAssembly) com
biblioteca em cover flow. Fork de `Sype0/retroarch-tizen` (v0.3.2, RetroArch 1.22.2).
Nome na TV: **Tizen Retro Loader** · id `RtArchPls0.RetroArchPlus` · versão **0.4.0**.

## Ambiente do usuário
- TV **QN50Q60DAGXZD** (Q60D 2024), **Tizen 9.0 / Chromium 120**, IP **192.168.0.151**,
  1 GB livre. Modo desenvolvedor ativo; Host PC IP = celular Galaxy S26 (192.168.0.11, DHCP).
- Instalação: app **Apps2Samsung** no S26 → Instalar → *Arquivo WGT/TPK* (ele re-assina).
- Controles: DualSense (PS5) via Bluetooth; iPega (modelo não informado).
  Controle remoto SolarCell: botão ⚙/123 abre teclado com cores (vermelho/0 = menu RetroArch).
- Pendrive na USB de cima (5V 0.5A), exFAT, jogos em `roms/<console>`, BIOS em `/bios`.
- PC: Ryzen 5 (3200G/3400G, Vega), 2×8 GB DDR4 — opção futura para Moonlight/Batocera.

## Estrutura
- `app/app.js` — launcher original + [plus]: BIOS do pendrive (`/bios` → system/ e ROM dir),
  `.cue/.m3u/.ccd`, re-anúncio do gamepad (bug do rwebpad), Quit volta ao launcher,
  override cfg (system/saves/states/fps), API `window.RAPlus`.
- `app/library.js` — canais de console, cover flow, Atualizar capas (DAT libretro-database:
  CRC/nome/fuzzy), Identificar/renomear, busca, pasta e emulador por console.
  Dados no pendrive: `/retroarchplus/{covers,db,library}`.
- `tizen/config.xml` — privilégios (inclui filesystem.write).
- `tests/` — jsdom com filesystem Tizen simulado (`node tests/test-library.js`).
- CI herdado do upstream só roda manualmente (workflow_dispatch). Núcleos ainda vêm de
  `sype0.github.io/retroarch-tizen` (ASSET_BASE em app.js).

## O que foi validado na TV
- RetroArch roda; Gearsystem no Master System ok; DualSense funciona (no 0.3.x precisava
  desligar/ligar o controle com o jogo aberto — corrigido no código, falta confirmar).
- Áudio bom com: latency 256, resampler CC, rate control 0.010, Audio Sync ON.
- Velocidade: **Video → Vertical Sync OFF** levou a 60 fps; jogos europeus precisam de
  **PAL** (Quick Menu → Core Options → System → Refresh) + Save Game Overrides.
- Hotkey do menu: L3+R3 (salvo). Botão Share/Select do DualSense dá reset em alguns jogos.
- 0.4.0 na TV: canais e cover flow ok, identificação ok, **capas NÃO apareceram**.
  Diagnóstico: `thumbnails.libretro.com` dá *not found* na rede dele; GitHub abre.

## Pendências (próxima versão)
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

## Como publicar uma versão (padrão para os projetos)
- Claude altera o código, sobe a versão em `tizen/config.xml` e faz push no `main`.
- Esta sessão **não pode criar Releases** pela API → existe o fluxo
  `.github/workflows/release.yml`: Anderson abre **Actions → Publicar Release →
  Run workflow**, informa a versão e ele monta o `.wgt` e cria o Release sozinho
  (usa o token próprio do GitHub, sem segredos).

## Não fazer
- Não indicar sites de ROMs/BIOS. Não renomear zips de arcade.
- Não gastar tokens à toa: ele pediu economia — mudanças focadas, testes curtos.
