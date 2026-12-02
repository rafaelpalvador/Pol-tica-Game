# MANDATO

Simulador político-RPG global: viva uma vida inteira, do anonimato à ONU, num mundo inteiro que não espera por você.

Junta a base sistêmica de **Victoria 3**, **Rulers of Nations**, **PM Simulator**, **Lawgivers** e **Democracy 4** com uma camada RPG de carreira: Livro de Favores, imagem × registro, implementação de leis, normas e precedentes, escândalos em etapas, herdeiros e assessores.

- Design completo: [`docs/SPEC.md`](docs/SPEC.md)
- Plano de construção até a v1.0: [`docs/ROADMAP.md`](docs/ROADMAP.md)

## Estado atual: Módulo 1 (Núcleo global) ✅

- **Mundo inteiro desde o início:** 197 países (os 193 membros da ONU + Taiwan, Palestina, Kosovo e Vaticano), em três níveis de detalhe: 12 países A com dados profundos, 34 B e 151 C gerados de forma determinística.
- **12 arquétipos de regime:** presidencialismo de coalizão, federal bipartidário, presidencialismo forte, Westminster, parlamentarismo de consenso, semipresidencialismo, autocracia competitiva, partido único, monarquia absoluta, monarquia híbrida, junta militar e híbrido teocrático.
- **14 organizações:** ONU (com P5 e veto), OMC, FMI, Banco Mundial, UE (com zona do euro), Mercosul, OTAN, BRICS, UA, ASEAN, OEA, G7, G20 e OPEP.
- **Motor de turnos semanal** com pipeline de 12 fases, fila de atraso de efeitos, comandos validados, calendário eleitoral do mundo inteiro, demografia e macroeconomia provisória.
- **Determinístico:** mesma semente ⇒ mesmo mundo; saves em JSON canônico e SQLite.
- **Testado:** 5 anos do mundo inteiro em ~65 ms; 50 anos em ~0,6 s, sem violar invariantes.

Ainda não há interface jogável: ela chega depois que os sistemas estabilizarem (ver roadmap). Hoje dá para validar os dados e rodar o mundo pelo terminal.

## Rodar

Requer Node 22.5+.

```bash
npm install
npm run validate                 # valida /data e mostra o resumo do mundo
npm run sim -- --turns 260       # roda 5 anos do mundo inteiro
npm run sim -- --turns 2600 --watch BRA,PRT,USA --save mundo.sqlite
npm test                         # testes (MANDATO_LONG=1 npm test inclui 50 anos)
npm run check                    # typecheck + validação + testes
```

## Estrutura

```
engine/     lógica pura e determinística (sem I/O)
data/       países, regimes, organizações, bens, normas, balanceamento (JSON)
platform/   adaptadores (leitura de dados no Node, SQLite)
tools/      CLIs
tests/      vitest
ai/         camada narrativa (a partir do M14)
ui/         interface (a partir do M3 para depuração, M16 completa)
docs/       SPEC e ROADMAP
```

## Dados

Valores econômicos e demográficos são aproximações de 2025, arredondadas (FMI, Banco Mundial, ONU), para servir de ponto de partida de uma ficção — não de referência. Calendários eleitorais dos países A seguem as últimas eleições reais conhecidas; os demais são gerados.
