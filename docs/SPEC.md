# MANDATO — Especificação Unificada v1.0

> Simulador político-RPG global. Junção do GDD do Gemini (base sistêmica, econômica e geopolítica) com o laço de jogo do MANDATO (favores, implementação, imagem × registro, normas e precedentes, tempo flexível, escândalo em etapas, herdeiros e assessores), com os 4 ajustes obrigatórios incorporados.
>
> Este documento é a **fonte da verdade** do design. Mudanças de regra entram aqui antes de entrar no código. O plano de construção está em [`ROADMAP.md`](ROADMAP.md).

**Convenções do documento**
- `MUST` = obrigatório para a v1.0. `SHOULD` = desejável. `MAY` = opcional/mod.
- Valores numéricos são **padrões de partida** e moram em `/data/balance/*.json`, nunca fixos no código.
- "Turno" = 1 semana de jogo (seção 5).

---

## Índice

1. [Visão e pilares](#1-visão-e-pilares)
2. [Fusão das referências](#2-fusão-das-referências)
3. [Arquitetura técnica](#3-arquitetura-técnica)
4. [Modelo do mundo e níveis de detalhe (LOD)](#4-modelo-do-mundo-e-níveis-de-detalhe-lod)
5. [Tempo e loop de simulação](#5-tempo-e-loop-de-simulação)
6. [Personagem (camada RPG)](#6-personagem-camada-rpg)
7. [Agenda e delegação](#7-agenda-e-delegação)
8. [Livro de Favores](#8-livro-de-favores)
9. [Imagem × Registro e Promessas](#9-imagem--registro-e-promessas)
10. [Carreira e cargos](#10-carreira-e-cargos)
11. [Regimes e DNA institucional](#11-regimes-e-dna-institucional)
12. [Partidos e eleições](#12-partidos-e-eleições)
13. [Legislativo e fórmula de voto](#13-legislativo-e-fórmula-de-voto)
14. [Executivo, gabinete e sobrevivência](#14-executivo-gabinete-e-sobrevivência)
15. [Economia nacional, Pops e Grupos de Interesse](#15-economia-nacional-pops-e-grupos-de-interesse)
16. [Rede causal de políticas e fila de atraso](#16-rede-causal-de-políticas-e-fila-de-atraso)
17. [Implementação e capacidade estatal](#17-implementação-e-capacidade-estatal)
18. [Mercado global e contágio](#18-mercado-global-e-contágio)
19. [Corrupção, evidências e escândalos](#19-corrupção-evidências-e-escândalos)
20. [Normas e precedentes](#20-normas-e-precedentes)
21. [Geopolítica, inteligência e guerra](#21-geopolítica-inteligência-e-guerra)
22. [Instituições supranacionais](#22-instituições-supranacionais)
23. [Informação imperfeita](#23-informação-imperfeita)
24. [Mídia, opinião e Holofote](#24-mídia-opinião-e-holofote)
25. [IA de NPCs (Utility AI)](#25-ia-de-npcs-utility-ai)
26. [IA generativa híbrida](#26-ia-generativa-híbrida)
27. [Pessoas reais e transição geracional](#27-pessoas-reais-e-transição-geracional)
28. [Ambições, legado e sucessão](#28-ambições-legado-e-sucessão)
29. [Interface](#29-interface)
30. [Testes, invariantes e equilíbrio](#30-testes-invariantes-e-equilíbrio)
31. [Modding e dados](#31-modding-e-dados)
32. [Glossário](#32-glossário)

---

## 1. Visão e pilares

**Uma frase:** você vive uma vida inteira, do anonimato à ONU, num mundo inteiro que não espera por você; o poder é feito de pessoas que te devem, promessas que te cobram e regras que você pode quebrar, mas que depois quebram por você.

### Pilares (critério para aceitar ou cortar qualquer feature)

| # | Pilar | Pergunta de teste |
|---|---|---|
| P1 | **Tudo tem consequência, inclusive tardia** | A ação gera efeito imediato *e* um efeito agendado na fila de atraso? |
| P2 | **O mundo é vivo** | Isso acontece mesmo se o jogador não estiver envolvido? |
| P3 | **Poder é relacional** | Envolve pessoas concretas (favores, lealdade, traição) e não só números abstratos? |
| P4 | **Governar ≠ decidir** | Há atrito entre decidir, aprovar e implementar? |
| P5 | **Quem você parece × quem você é** | Afeta a imagem, o registro ou a distância entre eles? |
| P6 | **Profundidade legível** | O jogador consegue entender *por que* algo aconteceu (rede causal, assessores, modo didático)? |
| P7 | **Universal e orientado a dados** | Funciona para qualquer país/regime sem `if (país === 'BRA')`? |

### Escopo da v1.0
- Mundo inteiro (todos os ~193 Estados-membros da ONU + territórios relevantes), todos jogáveis.
- Todos os regimes da seção 11.
- Instituições: ONU (AG, CS com P5, agências), OMC, FMI, Banco Mundial, blocos (UE, Mercosul, OTAN, BRICS, UA, ASEAN, OEA, G7, G20 e outros por dados).
- Carreira do Tier 0 ao Tier 3, vida pessoal, sucessão.
- Jogável 100% sem IA generativa (modo fallback).

---

## 2. Fusão das referências

| Origem | O que entra | Onde na SPEC |
|---|---|---|
| **Victoria 3** | Pops estratificados (classe × setor × região), Grupos de Interesse com Influência/Lealdade, mercado global de bens, cadeias produtivas, leis com etapas de tramitação e resistência | §15, §18, §13 |
| **Rulers of Nations** | Mapa mundial completo, ministérios e orçamento granular, inteligência e espionagem, diplomacia ativa, sanções, guerra, ONU/OMC/FMI | §14, §21, §22 |
| **PM Simulator** | Pressão cotidiana do gabinete, crises imediatas, sobrevivência parlamentar, mídia, moção de desconfiança e impeachment | §14, §24 |
| **Lawgivers** | Sistemas eleitorais detalhados, vida interna dos partidos, coalizões, votação nominal, emendas | §12, §13 |
| **Democracy 4** | Rede causal visível de políticas → efeitos → grupos, com atraso temporal; dilemas e crises emergentes | §16 |
| **RPG (MANDATO)** | Vida, atributos, traços, família e saúde; carreira Tier 0 → Tier 3; Livro de Favores; Kompromat e delação; imagem × registro; normas e precedentes; herdeiros; assessores | §6–§10, §19, §20, §28 |
| **Mandato v1.3** (jogo anterior) | Holofote, "o outro lado" (direito de resposta), jornalistas fictícios, rivais ativos, linhas vermelhas, duelo de pretendentes, CPI em turnos, Veredito da História, calibragem por simulação em massa | §24, §19, §12, §28, §30 |

---

## 3. Arquitetura técnica

### 3.1 Camadas e pastas (MUST)

```
/engine     Lógica pura e determinística. Sem I/O, sem relógio do sistema, sem Math.random, sem rede, sem DOM.
/data       Conteúdo: países, regimes, instituições, cargos, leis, políticas, eventos, balanceamento (JSON).
/ai         Adaptador narrativo: templates determinísticos + cliente LLM opcional. Lê snapshots, devolve texto e classificações.
/ui         Interface (web). Só lê estado e envia Comandos. Nunca altera estado direto.
/platform   Adaptadores de ambiente: leitura de /data no Node, persistência SQLite, armazenamento no navegador.
/tools      CLIs: validação de dados, simulação headless, calibragem.
/tests      Testes automatizados (unitários, propriedades, headless de longa duração).
/docs       SPEC, ROADMAP, decisões de design (ADRs).
```

Regra de dependência (verificada em teste): `engine` não importa nada de `ai`, `ui`, `platform`, `tools`. `ai` e `ui` importam só os **tipos públicos** do `engine`.

### 3.2 Stack
- **TypeScript** estrito, ESM. Roda em Node 22+, navegador e testes.
- **Validação de dados:** `zod` (esquemas em `/engine/schema`, que também geram os tipos).
- **Testes:** `vitest`. **CLIs:** `tsx`.
- **Persistência:** SQLite (`node:sqlite` no desktop/Node; SQLite WASM ou IndexedDB no navegador/Android) com **snapshot JSON versionado** como formato canônico.
- **Empacotamento** (Módulo final): mesmo pipeline do Mandato v1.3 (web estático + Capacitor Android + Electron Linux/Windows).

### 3.3 Determinismo (MUST)
- Todo acaso vem de `Rng` semeado e serializado no estado. Subfluxos nomeados (`rng.fork('eleicoes')`) para que adicionar um sistema não mude os sorteios dos outros.
- Mesma semente + mesmos comandos = **mesmo hash de estado**, turno a turno (teste de replay).
- Iteração sempre em ordem estável (arrays ordenados por id; nunca depender da ordem de `Object.keys` de objetos construídos dinamicamente sem ordenar).
- Efeitos agendados são **dados serializáveis** (`EffectSpec`), nunca closures.

### 3.4 Comandos e eventos
- O jogador e os NPCs alteram o mundo **só** por `Command` (serializável, validado).
- Sistemas emitem `GameEvent` para o log (consumido por UI, IA narrativa, Enciclopédia e assessores).
- Cada evento tem `salience` (0–1). Só eventos acima do limiar da camada narrativa viram texto.

### 3.5 Registro de sistemas
Cada sistema declara: `id`, `phase` (seção 5.3), `lod` (em quais níveis de detalhe roda), `run(ctx)`. A ordem é determinada por `phase` e, dentro dela, pela ordem de registro. Novos módulos **adicionam sistemas** sem editar os existentes.

---

## 4. Modelo do mundo e níveis de detalhe (LOD)

### 4.1 Entidades principais

| Entidade | Definição (dados) | Estado (runtime) |
|---|---|---|
| `Country` | DNA institucional, economia inicial, traços estruturais, regiões, nível de detalhe | Indicadores, governo atual, normas, capacidade estatal, relações |
| `Regime` | Arquétipo: cargos, câmaras, sistema eleitoral, regras de confiança/impeachment, limites | — (o país pode mudar de regime em jogo) |
| `Region` | Subdivisão (estados, províncias) com população, economia e tendência política | Satisfação, governador, eleições |
| `Office` | Cargo: nível (tier), forma de acesso, mandato, poderes (ações liberadas) | Ocupante, data de posse |
| `Institution` | Câmara, corte, banco central, agência, organização internacional | Composição, agenda, decisões |
| `Party` | Ideologia, facções, regras internas | Filiados, líderes, caixa, bancadas |
| `Character` | Todo humano relevante (jogador, reais, fictícios) | Atributos, recursos, traços, relações, carreira |
| `Pop` | Classe × setor × região | Tamanho, renda, ideologia, satisfação, consumo de mídia |
| `InterestGroup` | Tipo de grupo e base social | Influência, lealdade, demandas, linhas vermelhas |
| `Policy` / `Law` | Política parametrizada ou lei com cláusulas | Estágio de implementação, efeitos ativos |
| `Good` | Commodity/bem global | Preço, oferta, demanda |
| `Organization` | ONU, OMC, FMI, blocos | Membros, cargos, decisões, orçamento |
| `Favor`, `EvidenceNode`, `Promise`, `Norm`, `Precedent` | — | Registros do grafo social e institucional |

### 4.2 Níveis de detalhe (LOD) — mesmo esquema, fidelidade diferente

O mundo inteiro existe e é jogável desde a fundação. A diferença está em **quanto conteúdo foi escrito à mão** e **quão fina é a simulação** de cada país.

| Nível | Conteúdo (dados) | Simulação | Exemplos de partida |
|---|---|---|---|
| **A — Profundo** | Escrito à mão: partidos reais, regiões, instituições nomeadas, câmaras com composição real, Pops e grupos calibrados, mídia | Completa: parlamentares individuais (ou representativos), Pops, grupos, rede causal | Potências e países-chave (G20 + Portugal e outros por demanda) |
| **B — Médio** | Arquétipo do regime + dados nacionais reais (PIB, população, dívida, inflação) + partidos gerados por espectro ideológico | Completa, porém com Pops agregados (menos segmentos) e parlamento representativo menor | Economias médias |
| **C — Agregado** | Linha da tabela mundial (ISO3, nome, região, população, PIB, regime) + **geração estruturada** determinística | Macro agregada, opinião agregada, eleições por bloco; sobe para B quando o jogador se envolve | Restante do mundo |

**Promoção dinâmica (MUST):** quando o jogador nasce, se muda, ganha cargo, faz negócios ou trava guerra com um país C, ele é **promovido** a B (expansão determinística com a semente do país). Nada se perde; a fidelidade aumenta. País do jogador é sempre ≥ B.

**Geração estruturada:** campos ausentes num país B/C são derivados do arquétipo do regime + médias regionais + semente do país (ex.: número de partidos efetivos a partir do sistema eleitoral; Pops a partir do PIB per capita e da estrutura setorial regional). A geração é determinística: o mesmo país gera o mesmo conteúdo em qualquer partida com a mesma semente de mundo.

---

## 5. Tempo e loop de simulação

### 5.1 Unidade
- **Turno base = 1 semana.** O motor *sempre* avança semana a semana (determinismo e fila de atraso simples).
- Data inicial padrão: **1ª semana de janeiro de 2027** (configurável em `/data/world.json`).

### 5.2 Tempo flexível (o que muda é o ponto de decisão, não o motor)

| Modo | Pontos de decisão | Uso |
|---|---|---|
| **Cena** | Várias decisões *dentro* de uma semana (sub-passos) | Crise aguda, debate, votação decisiva, golpe, negociação |
| **Semana** | 1 por turno | Campanha, governo, carreira ativa |
| **Mês** | 1 a cada 4 turnos (o motor roda os 4) | Períodos calmos, juventude, mandatos rotineiros |
| **Salto** | Até um evento de interesse | "Avançar até a próxima eleição/votação/crise" |

**Pausa automática** configurável por categoria de evento (eleição, votação, crise, convite, escândalo, morte, guerra). O jogador pode escolher modos diferentes por fase da vida.

### 5.3 Pipeline do turno (`processTurn`) — ordem fixa

| Fase | Nome | O que faz |
|---|---|---|
| 0 | `commands` | Aplica Comandos do jogador e decisões pendentes de cenas |
| 1 | `lagQueue` | Aplica efeitos agendados que vencem neste turno |
| 2 | `actors` | Utility AI de personagens, partidos, grupos e países (gera Comandos de NPC e os aplica) |
| 3 | `institutions` | Tramitação de leis, votações, cortes, organizações internacionais |
| 4 | `implementation` | Avança o funil decisão → regulamentação → implementação |
| 5 | `economy` | Mercado global → macro nacional → renda de Pops → contas públicas |
| 6 | `society` | Satisfação de Pops, lealdade de grupos, opinião, pesquisas |
| 7 | `risk` | Evidências, investigações, escândalos, saúde, desastres, eventos aleatórios |
| 8 | `calendar` | Eleições, posses, mandatos, cúpulas, aniversários, aposentadorias, mortes |
| 9 | `information` | Atualiza as *estimativas* que cada ator enxerga (seção 23) |
| 10 | `narrative` | Seleciona eventos por saliência e pede textos à camada de IA (assíncrono, fora do motor) |
| 11 | `bookkeeping` | Avança o relógio, verifica invariantes (modo debug), compacta logs |

Países LOD C rodam versões agregadas das fases 2–8 (sistemas declaram em quais LODs rodam).

---

## 6. Personagem (camada RPG)

Todos os humanos relevantes usam a mesma entidade `Character`.

### 6.1 Atributos (0–100)
| Atributo | Afeta |
|---|---|
| Oratória | Discursos, debates, entrevistas, campanha |
| Articulação | Negociação, coalizões, cobrança de favores |
| Gestão técnica | Eficiência de pastas, implementação, orçamento |
| Inteligência emocional | Leitura de pessoas, lealdade da equipe, resistência a provocação |
| Frieza (maquiavelismo) | Esquemas, chantagem, sangue-frio em crise, resistência em CPI |
| Intelecto | Velocidade de aprendizado, qualidade de decisões em áreas técnicas |
| Carisma | Popularidade base, alcance nas redes |

Atributos crescem com uso e formação (curva com retorno decrescente) e caem com idade avançada, doença e esgotamento.

### 6.2 Recursos
- **Patrimônio lícito**, **recursos ilícitos** (caixa 2, offshore — cada real ilícito gera rastro).
- **Energia** (semanal), **Saúde mental** (estresse acumulado), **Saúde física**.
- **Popularidade** e **Rejeição** separadas (rejeição alta = teto eleitoral, como no v1.3).
- **Credibilidade internacional**, **Notoriedade**.
- **Capital político** existe **como indicador derivado** (soma ponderada de favores a receber, popularidade, cargo e controle partidário), não como moeda gasta.

### 6.3 Traços
Visíveis ou ocultos (descobertos por convivência, inteligência ou escândalo): Ambicioso, Ideológico, Pragmático, Corruptível, Impulsivo, Paranoico, Carismático, Leal, Vingativo, Vaidoso, Workaholic, Religioso, Cauteloso. Traços alteram pesos da Utility AI e da fórmula de voto.

### 6.4 Vida
- **Origem:** classe, região, religião, família (pais influentes ou não), educação.
- **Juventude jogável (opcional):** escolhas formativas a partir dos ~16 anos em modo Mês.
- **Família:** cônjuge, filhos, pais; cada um é um `Character` com necessidades, traços e potencial de escândalo (nepotismo, contratos) ou de herança política.
- **Saúde:** envelhecimento, estresse crônico → erros, doença, infarto. Morte e incapacidade retiram o personagem.
- **Relações:** opinião mútua (−100 a +100), confiança, medo, rancor, histórico compartilhado.

---

## 7. Agenda e delegação

> **Ajuste obrigatório 1:** sem microgerenciamento de horários.

### 7.1 Blocos de decisão
- Cada ciclo de decisão (semana ou mês, conforme o modo) tem **3 a 5 Blocos**:
  - Base 3; +1 com equipe montada; +1 com saúde/energia altas; −1 com estresse alto ou crise familiar.
- Cada **ação** custa 1–3 blocos (reunião = 1; costurar coalizão = 2; campanha regional = 2; viagem de Estado = 3).
- **Deslocamento** só é cobrado em viagens relevantes: outra região/estado (+1 bloco) ou outro país (+1, +2 intercontinental). Dentro da sua base, não há custo.
- **Localização importa só onde gera jogo:** algumas pessoas e eventos só são acessíveis na capital, na sua base ou numa cúpula.

### 7.2 Delegação
- A partir do **Tier 1**, o **Chefe de Gabinete** recebe ações delegadas (sem custo de bloco): rotina de gabinete, reuniões menores, respostas à imprensa, cobrança de favores pequenos.
- O resultado depende da **competência e lealdade** do delegado; um delegado ruim erra, vaza ou faz acordos em seu nome (que viram favores e registros seus).
- **Ordens permanentes:** regras do tipo "sempre aceitar convites de prefeitos da base", "nunca comentar processo judicial", executadas automaticamente.
- Com o cargo, crescem a equipe e a delegação; o jogador passa a decidir o **estratégico**.

### 7.3 Vida pessoal
Família e saúde não ocupam blocos obrigatórios; são **demandas** que aparecem como cartões. Ignorar demandas acumula consequências (estresse, crise conjugal, filho envolvido em problema).

---

## 8. Livro de Favores

A moeda real da política: um **grafo de dívidas entre personagens** (herdado e expandido do Livro de Dívidas do v1.3).

```ts
Favor {
  id, credor: CharacterId, devedor: CharacterId,
  peso: 'pequeno' | 'medio' | 'grande' | 'de_vida',
  origem: { tipo, descricao, turno },     // "liberou verba para a ponte"
  visibilidade: 'publico' | 'discreto' | 'secreto',
  calor: number,                          // esfria com o tempo
  transferivel: boolean,
  status: 'aberto' | 'cobrado' | 'pago' | 'recusado' | 'expirado'
}
```

**Regras**
- Favores nascem de acordos, ajudas, nomeações, liberação de verbas, silêncios.
- **Cobrar** um favor: o devedor decide (Utility AI) entre pagar, pagar parcialmente ou recusar. Recusar um favor cobrado gera rancor e reputação de "caloteiro".
- **Esfriamento:** o peso efetivo decai com o tempo (meia-vida por peso, em `/data/balance`).
- **Transferência:** o credor pode repassar um favor a um aliado (o devedor pode se ressentir).
- **Favores secretos** são potenciais `EvidenceNode` (seção 19) e munição de chantagem.
- **Dívidas do jogador**: credores cobram na pior hora (véspera de votação, reta final de campanha), como no v1.3.
- **Capital político** (indicador) = Σ favores a receber × peso efetivo + componentes de popularidade, cargo e partido.

---

## 9. Imagem × Registro e Promessas

### 9.1 Duas fichas
- **Imagem:** posições declaradas em ~20 temas + percepções (honesto, competente, forte, próximo do povo), *por público* (cada Pop percebe diferente, conforme a mídia que consome).
- **Registro:** fatos — votos nominais, leis, nomeações, doadores, reuniões, mensagens, patrimônio, `EvidenceNode`s.

### 9.2 Lacuna de Coerência
`lacuna(tema) = distância(posição declarada atual, posição revelada pelo registro)` e `distância(posição declarada atual, posições declaradas anteriores)`.
- Alimenta perguntas de jornalistas, ataques de rivais e CPIs (a IA recebe as contradições reais).
- Mudar de posição custa: rápido demais = rótulo de **oportunista**; nunca mudar = rótulo de **dogmático** em crises.

### 9.3 Promessas
- Promessas são registros estruturados: `{tema, direção, magnitude, prazo, público, citação}`.
- Cada Pop/grupo lembra das promessas feitas a ele. Cumprida → lealdade duradoura. Quebrada → rejeição persistente e citação literal na imprensa ("estelionato eleitoral").

---

## 10. Carreira e cargos

Cargos são **dados** (`OfficeDef`) ligados ao regime e às instituições; nada de lista fixa no código.

| Tier | Exemplos | Acesso típico |
|---|---|---|
| **0 — Sociedade civil** | Advogado, jornalista, empresário, sindicalista, militar, acadêmico, ativista/influenciador, servidor, religioso | Origem do personagem |
| **1 — Local/regional** | Vereador, prefeito, secretário, deputado estadual, governador, assessor parlamentar | Eleição, nomeação |
| **2 — Nacional** | Deputado, senador, ministro, presidente do BC, juiz da corte suprema, embaixador, PM, presidente | Eleição, nomeação, indicação, voto parlamentar, seleção partidária (autocracias) |
| **3 — Supranacional** | Representante na ONU, comissário da UE, diretor de agência, DG da OMC, diretor do FMI, Secretário-Geral da ONU/OTAN | Indicação nacional + campanha entre Estados-membros |

**Formas de acesso (enum de dados):** `eleicao_direta`, `eleicao_indireta`, `nomeacao`, `indicacao_com_sabatina`, `voto_parlamentar`, `selecao_partidaria`, `heranca` (monarquias), `cooptacao` (juntas), `eleicao_por_estados` (organizações internacionais).

**Trilhas paralelas:** política eleitoral, partidária, burocrática/técnica, diplomática, judicial, militar, empresarial. Pode-se trocar de trilha (com custo).

A **névoa sobre dados do Estado** diminui conforme o cargo (seção 23): um vereador vê estimativas grosseiras do PIB; o ministro da Fazenda vê o rombo real (filtrado pela própria equipe).

---

## 11. Regimes e DNA institucional

### 11.1 Arquétipos de regime (cada um é um arquivo em `/data/regimes`)

| Id | Exemplos | Mecânicas distintivas |
|---|---|---|
| `presidential_coalition` | Brasil, Chile, Colômbia | Mandato fixo, congresso fragmentado, ministérios e emendas como moeda, impeachment se a base ruir |
| `presidential_bipartisan_federal` | EUA | Colégio eleitoral, estados-pêndulo, primárias, lobby legal (PACs), bipartidarismo, judiciário forte |
| `presidential_dominant` | México, Argentina | Presidente forte, decretos, federalismo com governadores poderosos |
| `parliamentary_westminster` | Reino Unido, Canadá, Austrália, Índia | Maioria simples, disciplina alta, moção de desconfiança, eleição antecipada, oposição oficial |
| `parliamentary_consensus` | Alemanha, Países Baixos, Itália, Espanha | Proporcional, coalizões negociadas com contrato, desconfiança construtiva (DE) |
| `semi_presidential` | França, Portugal, Polônia | Presidente eleito + PM responsável perante o parlamento, coabitação, dissolução |
| `competitive_autocracy` | Rússia, Turquia, Venezuela | Eleições com campo inclinado, controle de mídia, cooptação, risco de protestos e golpe palaciano |
| `one_party_state` | China, Vietnã, Cuba | Sem eleição competitiva; promoção por facções, seletorado, desempenho e lealdade; expurgos |
| `absolute_monarchy` | Arábia Saudita, Emirados | Sucessão dinástica, família real como seletorado, rentismo |
| `constitutional_monarchy_hybrid` | Marrocos, Jordânia | Rei com poderes reais + parlamento eleito |
| `military_junta` | Mianmar, Sahel | Conselho militar, promessa de transição, facções nas Forças Armadas |
| `theocratic_hybrid` | Irã | Autoridade religiosa suprema + presidente/parlamento eleitos com filtro de candidaturas |

### 11.2 DNA do país (formato, estendendo o do Gemini)

```json
{
  "id": "BRA",
  "regime": "presidential_coalition",
  "electoral": { "executive": "two_round", "lower": "open_list_pr", "upper": "plurality_staggered", "termYears": 4, "reelectionLimit": 1 },
  "checks": { "centralBankIndependence": 0.75, "judiciaryAutonomy": 0.8, "pressFreedom": 0.7, "militaryCivilianControl": 0.75, "federalism": 0.65, "partyDiscipline": 0.35 },
  "norms": ["peaceful_transfer", "court_size_fixed", "police_not_partisan", "..."],
  "structuralTraits": ["commodity_export_dependent", "fragmented_multiparty_congress", "high_regional_inequality", "complex_tax_system"],
  "economy": { "gdpUsdBn": 2170, "debtToGdp": 0.78, "inflation": 0.05, "policyRate": 0.15, "unemployment": 0.06, "gini": 0.516 }
}
```

`checks` são **estado**, não constantes: mudam com normas quebradas (§20), reformas e golpes. O regime também pode mudar (democracia → autocracia competitiva, junta → transição), sempre por mecânica, nunca por script.

---

## 12. Partidos e eleições

### 12.1 Partidos (Lawgivers)
- **Ideologia** em 3 eixos (econômico, social, nacional/globalista) + temas de saliência.
- **Facções internas** (pragmática, ideológica, fisiológica, + facções nomeadas nos países A) com peso no diretório.
- **Regras internas:** como se escolhe o líder e candidatos (primária, convenção, diretório, cúpula), fidelidade partidária, punições.
- **Caixa:** fundo público, doações, filiados. **Fundar partido** e **trocar de partido** são ações com regras do país (assinaturas, janela, cláusula de barreira).

### 12.2 Sistemas eleitorais (MUST, todos como funções puras do motor)
`plurality` (FPTP), `two_round`, `instant_runoff`, `open_list_pr`, `closed_list_pr` (D'Hondt / Sainte-Laguë, cláusula de barreira), `mixed_member_proportional`, `parallel_mixed`, `electoral_college`, `indirect_parliamentary`, `party_selectorate` (autocracias), `royal_succession`, `junta_cooptation`.

### 12.3 Modelo de voto do eleitor
Intenção de voto de cada Pop em cada candidato:
```
v(pop, cand) = a1·proximidade_ideologica + a2·Δrenda_real_12m(pop) · incumbência(cand)
             + a3·imagem_percebida(pop, cand) − a4·rejeição + a5·mídia_consumida(pop, cand)
             + a6·máquina_local(cand, região) + a7·promessas_cumpridas_quebradas
```
→ softmax por região → agregação conforme o sistema eleitoral. Comparecimento depende de mobilização e obrigatoriedade.

> **Implementação provisória (M4, até o M6):** sem Pops ainda, o eleitorado de cada país é dividido em segmentos região × renda (baixa/média/alta), com ideologia derivada do eleitorado nacional, da inclinação da região e da classe. Cada partido tem uma *marca* (intercepto) calibrada no início para que a votação esperada reproduza os dados; a economia (crescimento e desemprego vs. potencial) pesa para quem governa; a imagem do líder entra centrada num político típico; o embalo de campanha decai semanalmente. a5 (mídia) e a7 (promessas) entram no M9/M11. Quando os Pops chegarem (M6), os segmentos são trocados por eles sem mudar a interface `partyVotesByRegion`.

### 12.4 Campanha (herdada do v1.3)
Coligações com conta para a posse, mapa de redutos/pêndulos/base adversária, debate com munição, fato novo na reta final, voto útil negociado, lista proporcional com rival do próprio partido.

---

## 13. Legislativo e fórmula de voto

### 13.1 Projetos modulares
- Um projeto é um **conjunto de cláusulas**; cada cláusula é uma `PolicyChange` parametrizada (ex.: alíquota +5 pp; isenção X; fim do subsídio Y).
- **Emendas** adicionam, removem ou alteram cláusulas; "jabutis" são cláusulas fora do tema que beneficiam grupos específicos.
- **Etapas** (definidas pelo regime): apresentação → comissão(ões) → relator/parecer → plenário casa 1 → casa 2 → sanção/veto → derrubada de veto → controle judicial.
- **Resistência** (Victoria 3): grupos afetados reagem durante a tramitação (lobby, greve, editorial) e podem travar etapas.

### 13.2 Fórmula de voto do parlamentar (Ajuste obrigatório 4)

Para cada parlamentar *i* e o texto final *b* em votação:

```
U_i(b) = w_ideo(i)  · F_ideo(i,b)       // ideologia
       + w_base(i)  · F_base(i,b)       // base eleitoral
       + w_party(i) · F_party(i,b)      // orientação e disciplina partidária
       + w_group(i) · F_group(i,b)      // grupos de interesse e doadores
       + w_favor(i) · F_favor(i,b)      // Livro de Favores
       + w_gov(i)   · F_gov(i,b)        // patronagem do governo (cargos, emendas)
       + w_media(i) · F_media(i,b)      // pressão de opinião pública
       − w_risk(i)  · F_risk(i,b)       // risco de escândalo / investigação
       + C_i(b)                          // coerção (Kompromat) — termo fora da soma ponderada
       + ε_i                             // ruído por traço
```

Todos os `F` ∈ [−1, +1]. Definições:

| Termo | Definição |
|---|---|
| `F_ideo` | `1 − 2·dist(ideal_i, posição_b)/dist_max`, distância ponderada pelos eixos salientes do projeto |
| `F_base` | Efeito *esperado* do projeto sobre os Pops do distrito/base de *i* (usa a estimativa que *i* enxerga, não o valor real), multiplicado por `proximidade_eleitoral ∈ [1, 1.5]` (cresce perto da eleição) |
| `F_party` | `orientação_partido ∈ {−1, 0, +1}` × `disciplina_efetiva` (disciplina do país × lealdade de *i* ao líder × expectativa de punição) |
| `F_group` | `Σ_g dependência_i(g) · posição_g(b)`, normalizado. Dependência vem de doações, base social e carreira pós-mandato |
| `F_favor` | `Σ favores cobrados de i para este voto × peso_efetivo × (1 − rancor_i(credor))`, saturado em 1 |
| `F_gov` | Cargos e emendas recebidos do governo × orientação do governo, com decaimento |
| `F_media` | `saliência_b · opinião_pública_b · exposição_i` (exposição alta para líderes e cadeiras disputadas) |
| `F_risk` | `Σ calor(EvidenceNodes de i) · efeito_do_projeto_na_fiscalização` (projeto que aumenta investigação → negativo para quem tem rabo preso; anistia → positivo) |
| `C_i` | Chantagem ativa: `força_kompromat × direção_exigida`, cap em ±1.5; usar gera rancor e risco de vazamento |
| `ε_i` | `Normal(0, σ_i)`; σ maior para Impulsivo, menor para Cauteloso |

**Pesos.** Base por país (`/data/balance/legislature.json`, ex.: disciplina UK alta, BRA baixa), modificados por traços e renormalizados para somar 1:

| Traço | Modificador |
|---|---|
| Ideológico | `w_ideo ×1.6`, `w_gov ×0.5`, `w_favor ×0.7` |
| Pragmático | `w_gov ×1.5`, `w_favor ×1.3`, `w_ideo ×0.7` |
| Corruptível | `w_group ×1.4`, `w_gov ×1.3`, `w_risk ×1.2` |
| Leal | `w_party ×1.5` |
| Ambicioso | `w_media ×1.3`, `w_base ×1.2` |
| Cauteloso | `w_risk ×1.4`, `σ ×0.6` |

**Decisão.**
```
P(sim) = sigmoid((U_i − θ_i) / τ)
abstém se |U_i − θ_i| < banda_abstenção_i;  ausente com P(ausência_i)
```
`θ_i` (limiar) depende do tipo de votação: maioria simples, absoluta, qualificada (emenda constitucional) elevam `θ` para quem é indiferente.

**Placar projetado.** O jogador vê o placar via informação imperfeita (§23): faixa (ex.: `248–271 SIM`), lista de indecisos e o que cada líder *declara* entregar — líderes podem mentir (traço, lealdade).

**Negociação antes do voto:** oferecer cargo, liberar verba, aceitar emenda, cobrar favor, ameaçar com Kompromat, pressionar via base/mídia, adiar, desidratar o texto, retirar.

**Parlamentos grandes:** países A usam parlamentares individuais; quando há centenas, parlamentares **representativos** com peso (cada um vale N cadeiras) e os relevantes (líderes, relatores, presidentes de comissão) sempre individuais.

**Notas de implementação (M5).**
- `F_ideo` é ganho espacial: `(dist(ideal, status quo) − dist(ideal, status quo + projeto)) / max(deslocamento, escala)`, onde a escala é o deslocamento de uma "reforma grande" (`policy.shiftScale`); projetos pequenos pesam pouco. A posição do país sai das 26 políticas do catálogo (`/data/policies/catalog.json`).
- `F_base` usa o ideal misto partido/eleitorado do país (substituto dos Pops até o M6) × proximidade da eleição.
- A disciplina do país entra **só** no peso: `w_party × (disciplina/referência)^expoente`; `F_party` = orientação × lealdade ao líder × expectativa de punição.
- `F_group` usa os **Grupos de Interesse** (§15.2): a posição de cada grupo no projeto é multiplicada pela sua influência atual (M6); a dependência do parlamentar vem da carreira e de um grupo patrono sorteado.
- `F_risk` = exposição por traço (corruptível/honesto) × efeito do projeto na fiscalização, até as investigações do M12; `C_i` = 0 até o Kompromat (M12).
- Câmara alta e bancadas sem parlamentares nomeados votam em bloco representativo; cada cadeira representada sorteia seu voto.
- O governo conta votos antes de propor (projeção da câmara baixa): desidrata para um passo por cláusula e, se ainda não passa, costuma engavetar.

---

## 14. Executivo, gabinete e sobrevivência

### 14.1 Ministérios e orçamento (Rulers of Nations)
- Ministérios são dados por país (ou gerados pelo arquétipo). Cada um tem orçamento, ministro, capacidade e políticas sob sua pasta.
- Orçamento granular por função (saúde, educação, defesa, previdência, infraestrutura, segurança, juros da dívida…), com rigidez (vinculações e despesas obrigatórias).
- Proposta orçamentária anual passa pelo Legislativo (§13).

### 14.2 Gabinete (PM Simulator)
- **Pressão cotidiana:** a cada ciclo, o gabinete gera cartões (pedidos de ministros, conflitos entre pastas, vazamentos, crises).
- **Ministros** têm competência, lealdade, ambição; ministro que ofusca o chefe pode ser "fritado" (v1.3); ministro fraco implementa mal.
- **Reforma ministerial** como ferramenta de coalizão (custa favores e lealdade).

### 14.3 Sobrevivência
- **Parlamentarismo:** moção de desconfiança (votação pela fórmula §13.2), desconfiança construtiva onde houver, convocação de eleição antecipada, rebelião de bancada, desafio à liderança do partido.
- **Presidencialismo:** impeachment (etapas por regime), CPIs, base que se esfarela, crise com o Judiciário.
- **Autocracias:** golpe palaciano, desafio de facção, protestos massivos, deserção militar.

### 14.4 Crises imediatas
Desastres, greves, ataques, crises bancárias, epidemias. Crises abrem o modo **Cena** e têm árvore de decisões encadeadas, com efeitos imediatos e atrasados.

---

## 15. Economia nacional, Pops e Grupos de Interesse

### 15.1 Pops (Victoria 3)
- Segmento = **classe** (extrema pobreza, trabalhadora, média, alta) × **setor** (agro, indústria, serviços, tecnologia, setor público, informal, aposentados) × **região**.
- Atributos: tamanho, renda média, escolaridade, ideologia (3 eixos), religiosidade, consumo de mídia, satisfação, mobilização, radicalização.
- LOD: A até ~120 Pops por país; B ~24; C ~6 (agregados por classe).

### 15.2 Grupos de Interesse
- Tipos: mercado financeiro, agronegócio, indústria, sindicatos, Forças Armadas, igrejas, mídia tradicional, big techs, movimentos estudantis, servidores, crime organizado, ambientalistas, etc. (lista por dados).
- **Influência** (0–100) e **Lealdade ao governo** (−100 a +100), **demandas** e **linhas vermelhas** (v1.3).
- Gatilho de crise: `Influência > 60 e Lealdade < −50` → evento por tipo de grupo (locaute, fuga de capitais, editoriais diários, greve geral, quartelada).

### 15.3 Macroeconomia
Variáveis por país: PIB real e nominal, PIB potencial, hiato, inflação e expectativas, juros, câmbio, desemprego, salários reais, resultado primário e nominal, dívida/PIB, prêmio de risco, reservas, balança comercial, Gini, pobreza.

Modelo (resumo; detalhes no Módulo 6):
- **Produto:** crescimento potencial (demografia, capital, produtividade, instituições) + hiato (demanda: gasto, juros reais, câmbio, termos de troca, confiança).
- **Inflação:** Phillips com expectativas ancoradas pela credibilidade do BC + repasse cambial + choques de commodities.
- **BC:** regra de Taylor com independência como peso (BC capturado segue o governo).
- **Fiscal:** receitas por base tributária, despesas por função, dinâmica da dívida `Δd = (r − g)/(1 + g) · d − superávit_primário`.
- **Câmbio e risco:** prêmio de risco por dívida, inflação, instituições e contágio (§18).
- **Implementação (M6):** `engine/economy/macro.ts` (passo puro, choques vêm de fora), `budget.ts` (contas e LOA), `pops.ts`, `groups.ts`, `cabinet.ts`, `budgetLaw.ts`; parâmetros em `data/balance/economy.json`, Pops/grupos/orçamento em `data/economy/`. A âncora fiscal (`baselinePrimaryBalance`) parte do primário observado e converge, em anos, ao primário que estabiliza a dívida no potencial e na meta; o impulso de demanda mede o primário estrutural contra sua própria média móvel.
- **Estabilidade (MUST):** respostas por funções saturantes (`tanh`), reversão à média, limites físicos (desemprego ∈ [0, 0.6], etc.). Crises extremas (hiperinflação, calote) **existem**, mas acontecem por trajetória mecânica explícita (emissão, calote declarado), nunca por instabilidade numérica.

---

## 16. Rede causal de políticas e fila de atraso

### 16.1 Rede causal (Democracy 4)
- **Nós:** políticas (com intensidade), indicadores (macro, sociais), Pops, grupos, situações (ex.: "crise de segurança", "bolha imobiliária").
- **Arestas** (dados): `origem → destino`, `forma` (linear, saturante, limiar), `força`, `atraso` (turnos), `meia-vida`.
- O motor avalia a rede a cada turno; a UI mostra a rede filtrada (por que a inflação subiu? → setas com contribuição de cada nó).

### 16.2 Fila de atraso (Time-Lag Queue)
- Toda decisão gera **efeito imediato** + **efeitos agendados** (`EffectSpec` serializáveis) com turno de vencimento.
- Exemplo (do Gemini) — "Subsídio aos combustíveis financiado por dívida":
  - T+1: +popularidade (classe trabalhadora), −inflação aparente.
  - T+12: −lealdade do mercado financeiro, +prêmio de risco.
  - T+36: BC sobe juros → investimento cai.
  - T+72: estouro fiscal → corte forçado ou recessão.
- Efeitos agendados podem ser **cancelados ou modificados** por decisões posteriores (revogar a política cancela os que ainda não venceram, se fizer sentido).

---

## 17. Implementação e capacidade estatal

```
Aprovada → Regulamentação → Implementação → Efeito pleno
             (ministério,     (capacidade estatal, orçamento, burocracia,
              prazo legal)      judicialização, governos subnacionais)
```

- **Capacidade estatal** por área (arrecadação, saúde, educação, segurança, infraestrutura, regulação, estatística, diplomacia, defesa) — 0 a 1, muda devagar (investimento, concurso, corrupção, fuga de quadros).
- **Velocidade e fidelidade:** a política produz `efeito × grau_implementação(t)`, onde o grau cresce com capacidade, orçamento e competência do ministro, e cai com resistência burocrática e judicialização.
- **Judicialização:** grupos prejudicados acionam a corte; liminares suspendem cláusulas.
- **Federalismo:** em países federais, governadores/prefeitos podem acelerar, sabotar ou negociar.
- **Nomeações técnicas × políticas:** técnico implementa bem e garante poucos votos; político garante votos e implementa mal.

---

## 18. Mercado global e contágio

- **Bens globais** (dados): petróleo, gás, carvão, grãos, soja, carne, minério de ferro, cobre, lítio, ouro, semicondutores, fertilizantes, manufaturados, serviços.
- Cada país tem produção/consumo por bem (derivado de dados + estrutura setorial). Preço global por oferta/demanda com elasticidades e estoques.
- **Comércio bilateral agregado**, tarifas, cotas, sanções, acordos (OMC e blocos).
- **Contágio:** juros da potência emissora da moeda de reserva → fluxo de capitais → câmbio dos emergentes → inflação e dívida externa. Recessão de grandes parceiros reduz exportações.
- Choques: guerra em região produtora, sanções, bloqueio de rota marítima, quebra de safra, descoberta tecnológica.

---

## 19. Corrupção, evidências e escândalos

### 19.1 Ações ilícitas
Superfaturamento, caixa 2, venda de decisões/MPs, insider trading, laranjas, compra de dossiês, nepotismo, obstrução de justiça. Resolvem problemas reais (dinheiro, votos, silêncio).

### 19.2 Grafo de evidências
```ts
EvidenceNode {
  id, tipo, gravidade, participantes: CharacterId[], beneficiarios,
  ocultacao: number,   // dinheiro vivo < conta de laranja < offshore complexa
  calor: number,       // sobe com investigação, vazamentos, erros de cúmplices
  descobertoPor: ActorId[], provas: number, turno
}
```

### 19.3 Escândalo em etapas (cascata jogável)
`Rumor → Reportagem → Repercussão → Investigação → Denúncia → Julgamento`

Em cada etapa: negar, desviar a pauta, sacrificar um aliado, atacar o mensageiro, negociar com a imprensa ("o outro lado", v1.3), contratar defesa, renunciar estrategicamente. Obstruir é **novo** `EvidenceNode`.

### 19.4 Delação
Quando um cúmplice é investigado, seu **pânico** sobe. `P(delação) = f(pânico, lealdade, autopreservação, oferta_da_acusação, medo_de_você)`. Delação expõe todos os nós ligados ao delator.

### 19.5 Instituições de controle
Polícia, Ministério Público, tribunais de contas, imprensa investigativa, CPIs (com turnos táticos do v1.3) — todos atores com recursos, independência (de `checks`) e chefias nomeáveis.

---

## 20. Normas e precedentes

- Cada país tem um **estoque de Normas** (`/data/norms`): regras informais com `força` (0–1).
- **Quebrar uma norma** é uma ação disponível quando o cargo permite (decreto de emergência, aumentar a corte, usar a polícia contra adversários, adiar eleição, não reconhecer derrota, aparelhar órgão de controle).
- Efeitos:
  1. Resolve o problema imediato.
  2. Cria um **Precedente**: a mesma ação fica disponível para **NPCs e sucessores**, com custo menor.
  3. Reduz a força da norma e altera `checks` do país.
  4. Abaixo de limiares, o regime pode transitar (democracia → autocracia competitiva).
- **Reconstruir normas** é lento, caro e exige coalizões amplas.

---

## 21. Geopolítica, inteligência e guerra

- **Relações bilaterais** (−100 a +100), confiança, dependência comercial, alianças, rivalidades históricas (dados).
- **Ações diplomáticas:** visitas, tratados (comércio, defesa, migração, clima), sanções, ajuda externa, embaixadores, financiar oposição estrangeira, reconhecimento de governos.
- **Inteligência (Rulers of Nations):** agência com orçamento e capacidade; operações (coleta, contrainteligência, influência, sabotagem, desinformação); risco de exposição gera crise diplomática. Inteligência também melhora a **precisão** das estimativas (§23).
- **Guerra:** modelo abstrato de teatros (força militar, logística, moral, apoio externo, terreno), sem microgestão de unidades. Efeitos em economia, popularidade (efeito bandeira e desgaste), refugiados, sanções, ONU.
- **IA de países** (§25) persegue segurança, prosperidade, prestígio e sobrevivência do regime.

---

## 22. Instituições supranacionais

Cada organização é um **"país interno"**: membros = eleitores, secretariado = burocracia, orçamento = contribuições.

| Organização | Órgãos e mecânicas |
|---|---|
| **ONU** | Assembleia Geral (1 país = 1 voto, resoluções não vinculantes), Conselho de Segurança (15 membros, P5 com veto, resoluções vinculantes, missões de paz, sanções), Secretário-Geral (bons ofícios, art. 99, convenção de não ser do P5), agências (OMS, ACNUR, PNUD…) |
| **OMC** | Rodadas de negociação (consenso), painéis de disputa, Órgão de Apelação, retaliação autorizada |
| **FMI** | Programas com condicionalidades, cotas e votos ponderados, missões de avaliação |
| **Banco Mundial** | Empréstimos para projetos com efeito em capacidade estatal |
| **Blocos** | UE (Comissão, Conselho, Parlamento, BCE, regras fiscais), Mercosul, OTAN (art. 5, gasto em defesa), BRICS (NDB), UA, ASEAN, OEA, G7/G20 (cúpulas) |

**Carreira supranacional:** diplomata → embaixador → representante permanente → cargo em agência → direção; ou ex-chefe de governo indicado. Campanha = costurar votos de Estados-membros (Livro de Favores entre países e pessoas).

---

## 23. Informação imperfeita

> **Ajuste obrigatório 2:** a incerteza é **sempre visível**. Nada some silenciosamente.

```ts
Estimate<number> {
  value: number,          // o que o ator vê
  margin: number,         // ± (95%)
  status: 'preliminar' | 'revisado' | 'final' | 'desconhecido',
  source: string,         // "IBGE", "Datafolha", "assessor econômico", "inteligência"
  asOfTurn: number
}
```

Regras de UI (MUST):
- Todo número incerto aparece com margem e status: **aprovação `43% ± 3%`**, **PIB 2T `+0,8%` (preliminar, sujeito a revisão)**.
- Revisões geram nota explícita ("PIB do 2T revisado de +0,8% para +0,3%").
- Valor desconhecido aparece como **"desconhecido"** com o caminho para descobrir ("encomendar pesquisa", "pedir relatório à inteligência").
- **Investir em precisão:** encomendar pesquisas melhores, fortalecer o instituto de estatística (capacidade estatal), usar inteligência, contratar analistas. Cada investimento reduz `margin`.
- Fontes têm **viés** declarado na ficha (instituto X tende a superestimar o governo em ~2 pp).
- Assessores (§26) interpretam as estimativas com viés próprio, mas os números exibidos são os da fonte, com a fonte indicada.
- O motor mantém o valor real; a camada `information` gera as estimativas por ator.

---

## 24. Mídia, opinião e Holofote

- **Veículos** por país (dados para A; arquétipos gerados para B/C): jornal de referência, jornal econômico, tabloide, telejornal, portal progressista/conservador, redes sociais. Cada um com viés, alcance por Pop e credibilidade.
- **Holofote (v1.3):** os 3 assuntos dominantes do país; cada pauta tem temperatura (suspeita → vazamento → editorial → crise), esquenta sozinha e empurra pautas menores.
- **"O outro lado":** antes de uma matéria contra você, a redação pede posicionamento.
- **Jornalistas fictícios** com confiança em você; **termômetro digital** cujo peso cresce com os anos.
- **Pesquisas** de opinião por institutos (com viés e margem, §23).

---

## 25. IA de NPCs (Utility AI)

- **Personagens:** a cada ciclo avaliam ações candidatas por `utilidade = Σ considerações × pesos(traços, ambições)`; escolhem com aleatoriedade controlada (top-k). Objetivos: sobreviver no cargo, subir, enriquecer, avançar a ideologia, proteger aliados/família.
- **Partidos:** posicionamento, alianças, candidaturas, punições.
- **Grupos:** pressão, financiamento, mobilização, ruptura.
- **Países:** segurança, prosperidade, prestígio, sobrevivência do regime; diplomacia, sanções, guerra, votos em organizações.
- NPCs **erram sozinhos** (traços Impulsivo, Corruptível, Vaidoso), gerando crises mesmo sendo aliados.
- **Orçamento de CPU:** NPCs de LOD C decidem com menos frequência e com menos ações candidatas.

---

## 26. IA generativa híbrida

> **Ajuste obrigatório 3:** rotina por regras/templates; LLM só quando vale a pena; 100% jogável sem LLM.

### 26.1 Roteamento

| Tipo de texto | Motor padrão | LLM (quando ligada) |
|---|---|---|
| Resumo semanal, manchetes rotineiras, falas de assessores em rotina, notificações | **Templates determinísticos** com variações e dados do motor | Não |
| **Crises** (abertura e desenrolar de cenas) | Template | **Sim** |
| **Entrevistas, debates e CPIs com memória histórica** | Template com perguntas geradas das contradições reais do registro | **Sim** |
| **Reuniões de bastidores e negociações** | Menu de táticas com respostas por template | **Sim** (conversa livre) |
| **Verbetes da Enciclopédia histórica** | Template de verbete | **Sim** |

Limites: orçamento de chamadas por ano de jogo e por sessão, cache por evento, fila assíncrona (o jogo nunca espera a LLM para avançar o motor; texto de template aparece e é substituído se a LLM responder a tempo).

### 26.2 Contrato (a IA nunca decide números)
- **Entrada:** snapshot JSON compacto e relevante (fatos, registro, contradições, objetivos do NPC e linhas vermelhas).
- **Saída (JSON estrito, validada por esquema):** `texto`, `tatica` (enum fechado: ex. `negar`, `assumir`, `atacar`, `desviar`, `conceder`, `ameaçar`, `prometer`), `promessas[]` (enum de temas + direção), `tom`.
- O **motor** calcula os efeitos a partir da tática + atributos + contexto. Texto livre do jogador é **classificado** em tática; nunca convertido diretamente em números (resiste a "faço o melhor discurso da história").
- Falha, timeout ou saída inválida → fallback de template, silencioso para o jogador.

### 26.3 Assessores
Chefe de Gabinete, Marqueteiro, Economista e Jurídico/Inteligência (v1.3). Recebem o mesmo snapshot com **viés e lealdade** diferentes; o jogador aprende em quem confiar. **Modo Didático** mostra o raciocínio real do motor (contribuições da rede causal).

---

## 27. Pessoas reais e transição geracional

- **Ano 0:** personagens reais apenas com **dados públicos** (nome, cargo, partido, idade, posições públicas).
- **Traços ocultos sorteados por partida** — o jogo nunca atribui traço fixo (ex.: Corruptível) a uma pessoa real; tudo que ela fizer na partida é **emergente**.
- **Modos:** *Mundo Inspirado* (padrão: nomes alterados) e *Mundo Real* (pacote opcional de nomes reais em `/data/packs/real-names`), com aviso de ficção.
- **Transição geracional:** envelhecimento, aposentadoria, morte; universidades, sindicatos, quartéis, empresas, igrejas e movimentos geram jovens NPCs fictícios cuja ideologia reflete as crises da partida (hiperinflação em 2030 → geração de 2040 com mais ortodoxos ou populistas radicais).

---

## 28. Ambições, legado e sucessão

- **Ambições** (1–3, mutáveis): chefe de governo, controlar o partido, cargo internacional, enriquecer, aprovar uma pauta, dinastia, reformar o Estado, sobreviver.
- **Legado** por eixos: mudanças duradouras (leis que sobrevivem 20 anos), economia, normas preservadas/quebradas, riqueza pessoal, julgamento histórico; classificação final (Estadista, Reformista, Populista, Sobrevivente, Pária — v1.3) e **obituário/verbete** escrito pela IA (ou template).
- **Sucessão:** ao morrer, ser preso, se aposentar ou se incapacitar, o jogador continua com um **herdeiro** (filho, protegido, vice) que herda parte dos favores, da reputação e dos inimigos.

---

## 29. Interface

- **Telas:** Mesa (resumo do ciclo + cartões), Agenda (blocos), Pessoas (grafo de relações e Livro de Favores), Plenário (hemiciclo e placar com faixa), Economia (indicadores com margem), Rede Causal, Mapa Mundial, Organizações, Mídia/Holofote, Ficha (personagem, família, saúde), Enciclopédia.
- A UI nunca muda estado diretamente: envia `Command`s e lê o estado público.
- **Observatório de desenvolvimento** (desde os primeiros módulos): visualizador do mundo em modo debug para checar a simulação.

---

## 30. Testes, invariantes e equilíbrio

**MUST**
- **Unitários** por sistema (funções puras).
- **Validação de dados:** esquema + referências cruzadas (todo id citado existe; P5 ⊂ membros da ONU; regime existe; somas de composição de câmaras batem).
- **Determinismo/replay:** mesma semente + comandos ⇒ mesmo hash após N turnos.
- **Headless de longa duração:** simulação mundial de **≥ 260 turnos** (5 anos) em CI, e de 2.600 turnos (50 anos) em execução noturna/manual, verificando invariantes:
  - Nenhum `NaN`/`Infinity` em qualquer número do estado.
  - Inflação ∈ [−0.2, 50] (anual, exceto trajetória de hiperinflação explicitamente ativada), desemprego ∈ [0, 0.6], dívida/PIB ∈ [0, 5], população > 0 e variação anual ∈ [−10%, +10%].
  - Datas monotônicas; fila de atraso sem itens vencidos pendentes.
  - Todo cargo obrigatório ocupado (ou interinidade registrada).
- **Arquitetura:** teste que impede `engine` de importar `ai/ui/platform/tools` e de usar `Math.random`/`Date.now`.
- **Calibragem estatística** (v1.3): N carreiras simuladas com estratégias (aleatória, simples, esperta) → taxas-alvo (ex.: chegar a chefe de governo 5–35% conforme estratégia).

---

## 31. Modding e dados

- Todo conteúdo em `/data` (JSON), validado por esquema; mods são diretórios sobrepostos com a mesma estrutura (`/mods/<nome>/data/...`) e regras de *merge* por id.
- Pacotes: `real-names`, cenários (data inicial diferente), países extras, eventos.
- Versão de esquema nos saves; migrações explícitas.

---

## 32. Glossário

| Termo | Significado |
|---|---|
| Bloco | Unidade de decisão da agenda (3–5 por ciclo) |
| Capital político | Indicador derivado (não é moeda) |
| Cena | Modo de tempo com várias decisões dentro de uma semana |
| EffectSpec | Efeito agendado serializável da fila de atraso |
| EvidenceNode | Registro oculto de ato ilícito |
| Estimate | Valor que um ator enxerga, com margem e status |
| Holofote | As 3 pautas dominantes de um país |
| LOD | Nível de detalhe da simulação de um país (A/B/C) |
| Norma / Precedente | Regra informal / ação liberada após quebra da norma |
| Pop | Segmento da população (classe × setor × região) |
| Promoção | Subida de LOD de um país quando o jogador se envolve |
