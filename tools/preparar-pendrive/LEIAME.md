# Retro Loader Prep (preparar pendrive)

Organiza uma pasta do PC para que o conteúdo dela possa ser copiado direto para
a raiz do pendrive do Tizen Retro Loader. A TV não precisa baixar capas nem bancos de dados.

Requisitos: **Node.js 18+** e **7-Zip** instalados no Windows.

## Uso

```powershell
cd <repositório>\tools\preparar-pendrive
node preparar.mjs "X:\Emuladores" --simular   # só gera relatorio-simulacao.txt
node preparar.mjs "X:\Emuladores"             # executa
```

Automático (vigia `X:\Emuladores\_entrada` a partir do logon):

```powershell
powershell -ExecutionPolicy Bypass -File instalar-tarefa.ps1 -Pasta "X:\Emuladores"
powershell -ExecutionPolicy Bypass -File instalar-tarefa.ps1 -Remover
```

## O que faz

| Entrada | Resultado |
|---|---|
| Pacotes `.zip/.7z/.rar` de console | extraídos, conferidos pelo CRC do próprio pacote, conteúdo processado |
| ROM de console | identificada por CRC na DAT No-Intro da libretro, renomeada para o nome oficial, em `roms/<console>/` |
| Jogo em CD (`.cue` + `.bin`) | identificado na DAT Redump, faixas e `.cue` renomeados juntos, em `roms/psx/<jogo>/` |
| Romset de arcade/Neo Geo | **zip intacto**, nome curto do FBNeo, conferido pelo CRC do zip |
| BIOS | validada por MD5 (System.dat da libretro) e renomeada como o emulador exige, em `bios/` |
| Capas | baixadas do libretro-thumbnails para `retroarchplus/covers/` |
| Duplicados, lixo e BIOS que o emulador não usa | Lixeira do Windows (disco sem Lixeira: `<pasta>_originais`) |
| Incompatível: extensão que nenhum console do app usa, arcade fora da DAT do FBNeo (Atomiswave, Naomi…), pacote corrompido | Lixeira, marcado `INCOMPAT` no relatório |
| Download em andamento (`.crdownload`, `.part`…) ou arquivo alterado há menos de 2 min | não é tocado; entra na próxima rodada (a tarefa tenta a cada minuto) |
| BIOS de sistema que o app não roda (Intellivision, Coleco, 32X…) | Lixeira (`INCOMPAT`) |
| Indeciso: CRC desconhecido e extensão de mais de um console, `.cue` sem as faixas | `_revisar/` (nunca é apagado) |

Pastas geradas: `roms/`, `bios/`, `retroarchplus/{covers,library,db}`, `_entrada/`, `_revisar/`.
Detalhes de cada arquivo ficam em `relatorio-preparacao.txt`. Pacote com algum item indeciso vai inteiro para `_revisar/`. Jogo colocado à mão em `roms/` entra na biblioteca na próxima rodada.

Use só jogos e BIOS que você possui.
