# MANDATO

Simulador político-RPG global: viva uma vida inteira, do anonimato à ONU, num mundo inteiro que não espera por você.

Junta a base sistêmica de **Victoria 3**, **Rulers of Nations**, **PM Simulator**, **Lawgivers** e **Democracy 4** com uma camada RPG de carreira: Livro de Favores, imagem × registro, implementação de leis, normas e precedentes, escândalos em etapas, herdeiros e assessores.

- Design completo: [`docs/SPEC.md`](docs/SPEC.md)
- Plano de construção até a v1.0: [`docs/ROADMAP.md`](docs/ROADMAP.md)

## Estado atual: Módulo 6 (Executivo e economia nacional) ✅

- **Mundo inteiro desde o início:** 197 países (os 193 membros da ONU + Taiwan, Palestina, Kosovo e Vaticano), em três níveis de detalhe: 12 países A com dados profundos, 34 B e 151 C gerados de forma determinística.
- **12 arquétipos de regime:** presidencialismo de coalizão, federal bipartidário, presidencialismo forte, Westminster, parlamentarismo de consenso, semipresidencialismo, autocracia competitiva, partido único, monarquia absoluta, monarquia híbrida, junta militar e híbrido teocrático.
- **14 organizações:** ONU (com P5 e veto), OMC, FMI, Banco Mundial, UE (com zona do euro), Mercosul, OTAN, BRICS, UA, ASEAN, OEA, G7, G20 e OPEP.
- **Motor de turnos semanal** com pipeline de 12 fases, fila de atraso de efeitos, comandos validados, calendário eleitoral do mundo inteiro e demografia.
- **Pessoas:** ~9,8 mil personagens no início (chefes de Estado e de governo, ministros, parlamentares, governadores, juízes, banqueiros centrais, diplomatas, empresários, sindicalistas, militares, estudantes…), com atributos, 17 traços (alguns ocultos), ideologia em 3 eixos, saúde, estresse, riqueza, notoriedade, famílias e relações. Nomes de 21 culturas.
- **O mundo envelhece:** estresse, doenças, mortalidade, aposentadoria, casamentos, nascimentos e maioridade; novas gerações saem de viveiros (universidades, sindicatos, quartéis, igrejas…) com ideologia moldada pelas crises do seu país; vagas são preenchidas por promoção.
- **Utility AI:** cada NPC escolhe o que fazer (trabalhar, descansar, cultivar contatos, fazer e cobrar favores, casar) conforme seus traços.
- **Livro de Favores:** favores com peso, meia-vida, cobrança, calote (que gera rancor e fama), repasse e anulação por morte; capital político derivado.
- **Pessoas reais (opcional):** pacotes de elenco só com dados públicos, nome inspirado por padrão ou real por opção, e traços ocultos sorteados a cada partida.
- **Cargos do mundo inteiro:** chefes de Estado e de governo, vices, ministros, parlamentares, governadores, juízes, banqueiros centrais e diplomatas ocupados desde o início, com posse, mandatos, reeleição, herdeiros e regências, vices que assumem, interinos, suplentes e nomeações; novos governos formam gabinetes.
- **Partidos e eleições reais:** partidos reais nos países principais e gerados nos demais; todos os sistemas eleitorais (distrital, dois turnos, voto preferencial, listas, mistos, colégio eleitoral); eleitorado por região e renda; campanhas com debates, fato novo, voto útil e alianças; pesquisas com margem de erro; coalizões parlamentares e coabitação.
- **Legislativo vivo:** 26 políticas por país (impostos, salário mínimo, previdência, gastos, tarifas, costumes, imigração…); governos e parlamentares propõem projetos que passam por comissão (relatores desidratam e penduram jabutis), plenário, câmara alta, sanção, veto e derrubada conforme o rito de cada regime. Cada parlamentar vota pela fórmula da SPEC §13.2 (ideologia, base, partido e disciplina, setores, favores, verba, mídia, risco); bancadas britânicas votam mais unidas que as brasileiras.
- **Economia nacional:** macroeconomia completa por país (produto potencial e hiato, inflação com expectativas, banco central pela regra de Taylor conforme a independência, risco-país, câmbio, comércio, desemprego, salários, Gini e pobreza); contas públicas com 5 tributos e 10 funções de despesa com rigidez, contingenciamento e Lei Orçamentária Anual votada no Legislativo; Pops (classe × setor) com satisfação que vira aprovação do governo; 12 Grupos de Interesse (mercado, agro, indústria, sindicatos, servidores, igrejas, militares, ambientalistas, big techs, mídia, estudantes, crime organizado) com influência, lealdade, demandas, linhas vermelhas e crises (fuga de capitais, greve geral, locaute…).
- **Você joga:** crie um personagem (pontos, traços, origem), comece jovem em modo Mês ou adulto, use 3–5 blocos de agenda por semana (estudar, articular, discursar, fazer favores, filiar-se ou fundar partido, candidatar-se, negociar alianças, pleitear cargos, propor e emendar leis, negociar votos com verba, cargos, favores ou pressão, manobrar a pauta, votar e vetar, viajar…); chefiando o governo, define a postura do orçamento e atende ou nega pedidos de ministros, delegue ao chefe de gabinete, responda cartões ou deixe ordens permanentes, e avance o tempo em Cena, Semana, Mês ou Salto com pausa automática.
- **Determinístico:** mesma semente ⇒ mesmo mundo; saves em JSON (hash canônico) e SQLite; salvar e continuar = rodar direto.
- **Testado:** 50 anos do mundo inteiro com ~10–14 mil personagens vivos, classe política estável e invariantes intactas; ~1 ano de jogo em ~4 s.

A interface final chega no M16. Hoje dá para jogar em texto no terminal e acompanhar o mundo pelo Observatório (página web de depuração).

## Rodar

Requer Node 22.5+.

```bash
npm install
npm run validate                 # valida /data e mostra o resumo do mundo
npm run sim -- --turns 260       # roda 5 anos do mundo inteiro
npm run sim -- --turns 2600 --watch BRA,PRT,USA --save mundo.sqlite
npm run play -- --nome "Ana Teixeira" --pais BRA --idade 17   # jogar em texto (digite ajuda)
npm run observatory -- --porta 8080 --anos 5                   # Observatório em http://localhost:8080
npm test                         # testes (MANDATO_LONG=1 npm test inclui 50 anos)
npm run check                    # typecheck + validação + testes
```

## Estrutura

```
engine/     lógica pura e determinística (sem I/O)
data/       países, regimes, organizações, bens, normas, balanceamento (JSON)
platform/   adaptadores (leitura de dados no Node, SQLite, servidor do Observatório)
tools/      CLIs
tests/      vitest
ai/         camada narrativa (a partir do M14)
ui/         CLI de texto e Observatório (M3); interface completa no M16
docs/       SPEC e ROADMAP
```

## Dados

Valores econômicos e demográficos são aproximações de 2025, arredondadas (FMI, Banco Mundial, ONU), para servir de ponto de partida de uma ficção — não de referência. Calendários eleitorais dos países A seguem as últimas eleições reais conhecidas; os demais são gerados.
