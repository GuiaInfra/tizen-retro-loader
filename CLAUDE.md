# Tizen Retro Loader — resumo do projeto (leia antes de começar)

Responder sempre em **português**, um passo de cada vez, devagar quando o usuário
estiver na frente da TV. Este arquivo guarda só o contexto do projeto; o estado e os
próximos passos ficam em `PENDENCIAS.md`, atualizado no fim de cada etapa.

## O que é
App web (.wgt) para TV Samsung Tizen que roda RetroArch (WebAssembly) com
biblioteca em cover flow. Fork de `Sype0/retroarch-tizen` (v0.3.2, RetroArch 1.22.2).
Nome na TV: **Tizen Retro Loader** · id `RtArchPls0.RetroArchPlus` · versão **0.5.1**.

## Ambiente do usuário
- TV **QN50Q60DAGXZD** (Q60D 2024), **Tizen 9.0 / Chromium 120**, 1 GB livre.
  Modo desenvolvedor ativo; o Host PC IP aponta para o celular Android usado na instalação.
  IPs e detalhes da rede local ficam só na memória local (`.claude/memory`), nunca aqui.
- Instalação: app **Apps2Samsung** no celular → Instalar → *Arquivo WGT/TPK* (ele re-assina).
- Controles: DualSense (PS5) via Bluetooth; iPega (modelo não informado).
  Controle remoto SolarCell: botão ⚙/123 abre teclado com cores (vermelho/0 = menu RetroArch).
- Pendrive na USB de cima (5V 0.5A), exFAT, jogos em `roms/<console>`, BIOS em `/bios`.
- PC com GPU integrada: opção futura para Moonlight/Batocera.

## Estrutura
- `app/app.js` — launcher original + [plus]: BIOS do pendrive (`/bios` → system/ e ROM dir),
  `.cue/.m3u/.ccd`, re-anúncio do gamepad (bug do rwebpad), Quit volta ao launcher,
  override cfg (system/saves/states/fps), API `window.RAPlus`.
- `app/library.js` — tela principal (0.5): abas dos consoles achados no pendrive, cover flow em arco,
  favoritos (`fav` no library/<console>.json), trocar capa (`ck`), configurações; abre no último
  console (`rap_lastConsole`, Arcade na primeira vez). Antes: canais de console, cover flow, Atualizar capas (DAT libretro-database:
  CRC/nome/fuzzy), Identificar/renomear, busca, pasta e emulador por console.
  Dados no pendrive: `/retroarchplus/{covers,db,library}`. `cv` relativo (`retroarchplus/...`)
  é resolvido para a raiz do pendrive ao carregar (capas preparadas no PC).
- `app/usbfs.js` — arquivos de jogo do pendrive acima de 16 MB viram nós do FS do núcleo lidos
  sob demanda (Tizen FileHandle seek+readData, cache de 512 KB) em `/content`, em vez de ir
  para a RAM (CDs de PS1 fechavam o app). Teste: `node tests/test-usbfs.js` (sql.js no NODE_PATH).
- `tools/preparar-pendrive/` — Node + 7-Zip no Windows: organiza a pasta de jogos do PC
  (roms/<console>, bios/, capas, library e db no formato do app) para copiar ao pendrive.
  Vigia `<pasta>/_entrada` por tarefa agendada (`instalar-tarefa.ps1`). Teste:
  `node tests/test-preparar.mjs` (precisa do `7z` no PATH).
- `tizen/config.xml` — privilégios (inclui filesystem.write).
- `tests/` — jsdom com filesystem Tizen simulado. O jsdom fica fora do projeto, em
  `D:\Ferramentas\node-tests` (instalar lá: `npm install jsdom`). Rodar os testes:
  `NODE_PATH="D:/Ferramentas/node-tests/node_modules" node tests/test-library.js`
  (idem `tests/test-bios.js`). As DATs de `tests/fixtures/` vêm de `sh tests/fetch-fixtures.sh`.
- CI herdado do upstream só roda manualmente (workflow_dispatch). Núcleos ainda vêm de
  `sype0.github.io/retroarch-tizen` (ASSET_BASE em app.js), exceto `OWN_CORES` (PicoDrive),
  servidos pelo GitHub Pages deste repositório (workflow Build, Pages = GitHub Actions).
- `extra-cores.yml` (entrada `core`) compila do fonte: N64 e PicoDrive (patches: mmap do
  memmap.h e dica de endereço no plat_mmap). `diagnostico.yml` roda um núcleo no Chromium sem
  tela com ROMs de teste geradas no workflow; resultado nas anotações do run.

## O que foi validado na TV
- RetroArch roda; Gearsystem no Master System ok; DualSense funciona (no 0.3.x precisava
  desligar/ligar o controle com o jogo aberto — corrigido no código, falta confirmar).
- Áudio bom com: latency 256, resampler CC, rate control 0.010, Audio Sync ON.
- Velocidade: **Video → Vertical Sync OFF** levou a 60 fps; jogos europeus precisam de
  **PAL** (Quick Menu → Core Options → System → Refresh) + Save Game Overrides.
- Hotkey do menu: L3+R3 (salvo). Botão Share/Select do DualSense dá reset em alguns jogos.
- 0.4.0 na TV: canais e cover flow ok, identificação ok, **capas NÃO apareceram**.
  Diagnóstico: `thumbnails.libretro.com` dá *not found* na rede dele; GitHub abre.

## Fluxo Git (repositório público)
- Ao começar: `git pull` no `main` antes de qualquer alteração.
- Trabalhar num branch `claude/<assunto>`; nunca commitar direto no `main`.
- Ao fechar a etapa: testes passando, conferir `git diff --cached` (nada pessoal: IPs,
  caminhos do PC, `.claude/memory`, `settings.local.json`), commit, push do branch.
- O usuário revisa e faz o merge no GitHub. Push só com o OK dele.

## Como publicar uma versão (padrão para os projetos)
- Claude altera o código e sobe a versão em `tizen/config.xml` num branch; o usuário
  faz o merge no `main`.
- Esta sessão **não pode criar Releases** pela API → existe o fluxo
  `.github/workflows/release.yml`: o usuário abre **Actions → Publicar Release →
  Run workflow**, informa a versão e ele monta o `.wgt` e cria o Release sozinho
  (usa o token próprio do GitHub, sem segredos).

## Não fazer
- Não indicar sites de ROMs/BIOS. Não renomear zips de arcade.
- Não gastar tokens à toa: o usuário pediu economia — mudanças focadas, testes curtos.
