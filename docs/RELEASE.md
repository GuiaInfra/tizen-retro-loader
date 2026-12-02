## Tizen Retro Loader {V}

Jogos retrô na TV Samsung (Tizen 6.5+, 2022 ou mais nova) com RetroArch, biblioteca em
cover flow por console, capas automáticas, BIOS do pendrive e correção do controle.

**Baixar:** [TizenRetroLoader-{V}.wgt](https://github.com/GuiaInfra/tizen-retro-loader/releases/download/v{V}/TizenRetroLoader-{V}.wgt) (app da TV) ·
[RetroLoaderPrep-{V}.zip](https://github.com/GuiaInfra/tizen-retro-loader/releases/download/v{V}/RetroLoaderPrep-{V}.zip) (opcional, PC).
Os mesmos arquivos estão em **Assets**, no fim desta página.

Este Release tem dois arquivos:

| Arquivo | Para quê |
|---|---|
| `TizenRetroLoader-{V}.wgt` | o app da TV |
| `RetroLoaderPrep-{V}.zip` | **Retro Loader Prep**: ferramenta opcional para o PC que prepara o pendrive |

### 1. Instalar o app na TV

1. **Modo desenvolvedor na TV:** abra **Apps** e digite `12345` no controle →
   ligue o *Developer mode* → informe o IP do celular ou PC que vai instalar →
   reinicie a TV (segure o botão de ligar por 2 s).
2. **Instale o Apps2Samsung v3.3.1** (programa oficial de terceiros, licença MIT) no
   celular ou no PC:

   | Sistema | Download oficial |
   |---|---|
   | Windows | [Apps2Samsung-v3.3.1-win-x64.msi](https://github.com/Apps2Samsung/Apps2Samsung/releases/download/v3.3.1/Apps2Samsung-v3.3.1-win-x64.msi) ou `winget install -e --id Apps2Samsung.Apps2Samsung` |
   | Android | [Apps2Samsung-v3.3.1-android.apk](https://github.com/Apps2Samsung/Apps2Samsung/releases/download/v3.3.1/Apps2Samsung-v3.3.1-android.apk) |
   | macOS (Apple Silicon / Intel) | [arm64.dmg](https://github.com/Apps2Samsung/Apps2Samsung/releases/download/v3.3.1/Apps2Samsung-v3.3.1-macos-arm64.dmg) · [x64.dmg](https://github.com/Apps2Samsung/Apps2Samsung/releases/download/v3.3.1/Apps2Samsung-v3.3.1-macos-x64.dmg) |
   | Linux | [x64.AppImage](https://github.com/Apps2Samsung/Apps2Samsung/releases/download/v3.3.1/Apps2Samsung-v3.3.1-linux-x64.AppImage) · [arm64.AppImage](https://github.com/Apps2Samsung/Apps2Samsung/releases/download/v3.3.1/Apps2Samsung-v3.3.1-linux-arm64.AppImage) |

   Outras versões: [página oficial do Apps2Samsung v3.3.1](https://github.com/Apps2Samsung/Apps2Samsung/releases/tag/v3.3.1).
3. Baixe o `TizenRetroLoader-{V}.wgt` deste Release.
4. No Apps2Samsung: **Instalar → Arquivo WGT/TPK** → escolha o `.wgt` → selecione a TV.
   Ele assina o app com o seu certificado e instala. Se já houver uma versão com o mesmo
   número, desinstale da TV antes (os dados ficam no pendrive).

### 2. Montar o pendrive

```
/bios/            BIOS (neogeo.zip, scph1001.bin…)
/roms/<console>/  jogos: sms, md, snes, psx, neogeo, arcade… (o app acha a pasta pelo nome)
/retroarchplus/   criada pelo app: capas, biblioteca e cache dos bancos de dados
```

Na TV, abra o console e use **Atualizar capas**: o app identifica cada jogo e baixa as capas.
A TV precisa de internet (núcleos, capas e bancos de dados são baixados na hora).

### 3. Opcional: Retro Loader Prep (Windows)

Organiza no PC uma pasta de jogos baixados, para copiar direto para a raiz do pendrive:
identifica cada ROM por CRC nas DATs da libretro, renomeia com o nome oficial, extrai
pacotes `.zip/.7z/.rar` de console, mantém zips de arcade intactos, valida e renomeia BIOS
por MD5, baixa as capas e já grava a biblioteca no formato do app. Duplicados e o que não
roda no app vão para a Lixeira; o relatório explica cada arquivo.

Requisitos: [Node.js 18+](https://nodejs.org/) e [7-Zip](https://www.7-zip.org/).

1. Extraia o `RetroLoaderPrep-{V}.zip` (por exemplo em `C:\RetroLoaderPrep`).
2. Simule primeiro (não altera nada, gera `relatorio-simulacao.txt`):
   ```powershell
   cd C:\RetroLoaderPrep
   node tools\preparar-pendrive\preparar.mjs "D:\Jogos" --simular
   ```
3. Execute de verdade: o mesmo comando sem `--simular`.
4. Automático: solte os jogos em `D:\Jogos\_entrada` e deixe uma tarefa do Windows processar:
   ```powershell
   powershell -ExecutionPolicy Bypass -File tools\preparar-pendrive\instalar-tarefa.ps1 -Pasta "D:\Jogos"
   ```
5. Copie o conteúdo de `D:\Jogos` para a raiz do pendrive.

Detalhes em `tools/preparar-pendrive/LEIAME.md`.

### Novidades

- Nova tela principal inspirada no USB Loader GX: barra de consoles no topo, capas em arco,
  relógio, barra inferior com Configurações, Favorito, Trocar capa, Atualizar capas,
  Identificar, Emulador, Pasta e Sair. Abre no último console usado (Arcade na primeira vez).
- Favoritos (★ ou botão Share no menu) com filtro só de favoritos.
- Trocar capa: caixa do jogo, tela de título ou imagem do jogo.
- Configurações (botão Voltar): FPS, atalhos, todos os consoles, restaurar padrão, sair para a TV.
- DualSense no menu: L2/R2 trocam de console, Share marca favorito.

Use só jogos e BIOS que você possui. Este projeto não distribui jogos, BIOS nem núcleos.
