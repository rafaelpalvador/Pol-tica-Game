# /ui — interface

A UI só lê o estado (via `engine/query`) e envia `Command`s ao motor; importa o motor apenas por `engine/index.ts`.

- `cli/` — jogo em texto (`npm run play`). Comandos em português: `mesa`, `fazer <ação> [alvo] [--delegar]`, `responder`, `ordem`, `ordens`, `revogar`, `modo cena|semana|mes|salto`, `pausas`, `avancar` (Enter), `pais`, `pessoa`, `eventos`, `salvar`, `sair`. `--script arquivo` roda comandos em lote.
- `observatory/` — Observatório de depuração (`npm run observatory`): resumo do mundo, países, cargos, pessoas (com traços ocultos), eventos e botão de avançar. Servido por `platform/node/observatory.ts`.

Interface jogável completa no Módulo 16 (`docs/SPEC.md` §29).
