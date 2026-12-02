# /ui — interface

A UI só lê o estado (via `engine/query`) e envia `Command`s ao motor; importa o motor apenas por `engine/index.ts`.

- `cli/` — jogo em texto (`npm run play`). Comandos em português: `mesa`, `fazer <ação> [alvo] [--delegar]`, `responder`, `ordem`, `ordens`, `revogar`, `modo cena|semana|mes|salto`, `pausas`, `avancar` (Enter), `pais`, `partidos [ISO3]`, `pessoa`, `eventos`, `congresso [ISO3] [tudo]`, `economia [ISO3] [tudo]`, `salvar`, `sair`. Legislativo: `fazer propose_bill <política> <delta>`, `fazer amend_bill <projeto> <política> <delta>`, `fazer negotiate_vote <projeto> <pessoa> <verba|cargo|favor|pressao> [sim|nao]`, `fazer bill_tactic <projeto> <tática> [política]`. Chefe de governo: `responder <cartão> austere|balanced|expansionary` (proposta orçamentária) e `responder <cartão> grant|refuse` (pedido de ministro). `--script arquivo` roda comandos em lote.
- `web/` — painel jogável no navegador (`npm run build:web` gera `dist/web`): mesa do jogador, agenda, cartões, partido/campanha, hemiciclo e pesquisas, Congresso (projetos, placar projetado, leis, unidade das bancadas), mundo e roteiro. É o que vai no artefato de acompanhamento.
- `observatory/` — Observatório de depuração (`npm run observatory`): resumo do mundo, países, cargos, pessoas (com traços ocultos), eventos e botão de avançar. Servido por `platform/node/observatory.ts`.

Interface jogável completa no Módulo 16 (`docs/SPEC.md` §29).
