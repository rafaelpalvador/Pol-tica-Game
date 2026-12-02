# MANDATO — instruções para o Claude

Simulador político-RPG global. **Leia antes de mexer:** `docs/SPEC.md` (fonte da verdade do design) e `docs/ROADMAP.md` (módulo atual e próximos).

## Regras invioláveis
1. **Camadas:** `/engine` é lógica pura e determinística. Nunca importa `ai/`, `ui/`, `platform/`, `tools/` nem módulos `node:`. Nunca usa `Math.random`, `Date`, `performance`, `process`. (Há teste que garante.)
2. **Acaso:** só via `ctx.rng(...chaves)` (fluxo derivado da semente + turno + chaves). Nunca guarde RNG no estado.
3. **Conteúdo é dado:** países, regimes, organizações, bens, normas, traços, cargos, nomes e parâmetros de balanceamento ficam em `/data` (JSON), validados por esquemas `zod` em `engine/schema`. Nada de `if (país === 'BRA')` no motor.
4. **Mudanças de estado** só por sistemas do pipeline (`engine/sim/systems`) ou por `Command`s validados. Efeitos futuros são `EffectSpec` serializáveis na fila de atraso — nunca closures.
5. **Iteração estável:** percorra países via `ctx.countries()` (ordem por id). Mapas do estado (`characters`, `favors`, `relations`) são percorridos em ordem de inserção — por isso o save usa `JSON.stringify` (preserva a ordem) e só o hash é canônico. Nunca reordene chaves do estado ao carregar.
6. **Sistemas novos se somam:** registre em `engine/sim/systems/index.ts` com a fase certa (SPEC §5.3). Não reescreva sistemas de outros módulos sem atualizar a SPEC.
7. **IA generativa nunca decide números** (SPEC §26): devolve texto + classificação em enums; o motor calcula.
8. **Pessoas reais:** só dados públicos; traços ocultos sorteados por partida; nada de crimes roteirizados (SPEC §27).

## Antes de cada commit
```bash
npm run check        # typecheck + validação de /data + testes
npm run sim -- --turns 2600   # 50 anos do mundo inteiro, invariantes no fim
```
Um módulo só termina com tudo verde e com a seção correspondente do ROADMAP marcada.

## Mapa do código
- `engine/core` — rng, tempo, hash, matemática
- `engine/schema` — esquemas zod (dados) e tipos resolvidos
- `engine/data` — registro: valida, cruza referências, gera campos B/C (`generate.ts`)
- `engine/state` — estado de runtime, criação do mundo, saves
- `engine/sim` — pipeline, fila de atraso, comandos, invariantes, sistemas
- `engine/social` — personagens, famílias, relações, Livro de Favores, elenco inicial
- `engine/npc` — Utility AI (considerações, pesos por traço, top-k) e ações dos NPCs
- `engine/offices` — assentos, acesso/mandato por regime, vacância, sucessão, gabinete (eleições populares delegadas a `engine/elections`)
- `engine/elections` — sistemas eleitorais puros (`systems.ts`), modelo de voto (`vote.ts`), partidos vivos (`parties.ts`), eleições e coalizões (`run.ts`), campanhas e pesquisas (`campaign.ts`)
- `engine/legislature` — políticas e posição do país (`policy.ts`), fórmula de voto §13.2 pura (`formula.ts`), câmaras, orientação e apuração (`chamber.ts`), tramitação/rito/veto (`bills.ts`), ações do jogador (`player.ts`)
- `engine/economy` — macro completa como passo puro (`macro.ts`), contas públicas e LOA (`budget.ts`, `budgetLaw.ts`), Pops (`pops.ts`), Grupos de Interesse (`groups.ts`), gabinete e cartões do Executivo (`cabinet.ts`)
- `engine/player` — criação do personagem, agenda por blocos, ações, delegação, cartões e ordens permanentes
- `engine/session` — `GameSession`: tempo flexível (Cena/Semana/Mês/Salto) e pausa automática
- `engine/query` — visões somente leitura para CLI/Observatório (escondem traços ocultos do jogador)
- `ui/cli`, `ui/observatory` — CLI de texto e página do Observatório (só importam `engine/index.ts`; há teste)
- `platform/node` — leitura de `/data`, persistência SQLite (`node:sqlite`), servidor HTTP do Observatório
- `tools` — CLIs (`validate`, `sim`, `play`, `observatory`)
- `tests` — vitest (headless longo com `MANDATO_LONG=1`)

## Idioma
Código e identificadores em inglês; textos do jogo, comentários de design e docs em português do Brasil.
