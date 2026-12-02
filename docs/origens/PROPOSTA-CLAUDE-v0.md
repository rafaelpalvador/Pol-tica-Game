# MANDATO — Proposta de Design (Claude) + Análise do GDD do Gemini

> Nome provisório: **MANDATO** (alternativas: *Poder & Legado*, *Res Publica*, *Bastidores*).
> Público-alvo: quem joga Victoria 3, Rulers of Nations, PM Simulator, Lawgivers e Democracy 4 e quer um jogo que una **vida pessoal (RPG)**, **política de bastidores** e **simulação de Estado**, do zero até a ONU.

---

## 0. Resumo em 30 segundos

| | Gemini | Claude | Juntos |
|---|---|---|---|
| Ponto forte | Arquitetura técnica, DNA de países, Pops, fila de atraso, grafo de corrupção | **Laço de jogo** (o que é divertido a cada minuto), economias de recurso novas, informação imperfeita, legado | Arquitetura do Gemini como **esqueleto**; mecânicas do Claude como **músculo** |
| Ponto fraco | É uma especificação de *simulação*, não de *jogo*: não define o que o jogador faz minuto a minuto nem por que é divertido; escopo total desde o início | Depende de uma base técnica sólida, que o Gemini já descreveu bem | Escopo: precisa de uma fatia vertical (Brasil, vereador → presidente) antes do mundo |

**Minha tese:** o jogo não deve ser "Democracy 4 com um personagem". O coração deve ser **"a diferença entre quem você é, quem você parece ser e o que você deve a quem"**. Toda mecânica gira em torno de três tensões:

1. **Persona × Registro** — o que você diz em público vs. o que você realmente fez (votos, contas, mensagens).
2. **Favores × Lealdade** — o poder é uma rede de dívidas pessoais, não uma barra de "capital político".
3. **Decidir × Executar** — aprovar uma lei é metade do caminho; o Estado precisa ter capacidade para cumpri-la, e cada atalho cria um precedente que os outros também vão usar.

---

## 1. Análise crítica do GDD do Gemini

### O que está muito bom (manter quase intacto)

- **Separação motor determinístico × IA narrativa.** Correto e essencial. A IA nunca decide números.
- **Dados em JSON / mods.** Países, cargos, leis e eventos fora do código.
- **DNA institucional por país** (regime, sistema eleitoral, freios e contrapesos, traços estruturais). É o que faz o Brasil jogar diferente do Reino Unido.
- **Pops + Grupos de Interesse** (Victoria 3 + Democracy 4). Influência × Lealdade com gatilhos de crise é ótimo.
- **Fila de atraso temporal.** É a mecânica que gera "consequências que voltam para te morder". Fundamental.
- **Grafo de evidências + delação.** Excelente: corrupção resolve problemas de verdade, mas deixa rastro e cúmplices.
- **Leis modulares com emendas e jabutis.**
- **IA utilitária para NPCs e países**, mundo que roda sem o jogador.
- **Desenvolvimento em fases com testes headless.**

### Lacunas e riscos

| # | Problema | Por que importa | Correção proposta |
|---|---|---|---|
| 1 | **Não há laço de jogo definido.** O documento descreve o mundo, não a sessão de jogo. | Simulações profundas morrem de tédio se a cada turno o jogador só olha gráficos. | Laço "Agenda → Bastidores → Palco → Consequência" (seção 2). |
| 2 | **1 turno = 1 semana fixo por 40 anos** = ~2.000 turnos. | Fadiga. Um vereador e um presidente não vivem no mesmo ritmo. | **Tempo elástico** (seção 3.7): dias em crise, semanas na carreira, meses nos anos calmos. |
| 3 | **Capital Político como moeda única.** | Achata a política. Na vida real você não tem "pontos", tem pessoas que te devem. | **Livro de Favores** (seção 3.2). Capital político vira consequência, não moeda. |
| 4 | **Pontos de Ação genéricos.** | Já visto em dezenas de jogos. | **Agenda com slots, deslocamento e pessoas** (seção 3.1). |
| 5 | **O jogador vê números reais.** | Política real é decidir sem saber. | **Névoa de informação**: pesquisas com margem de erro, dados revisados, assessores enviesados (seção 3.5). |
| 6 | **Lei aprovada = efeito aplicado.** | Ignora o maior gargalo de governos reais. | **Implementação e capacidade estatal** (seção 3.4). |
| 7 | **Resposta livre interpretada pela IA dá ±5.** | Explorável ("dou o melhor discurso da história"). Injeção de prompt. | A IA **classifica** a resposta em táticas predefinidas; o motor calcula o efeito a partir da tática + atributos + contexto. A IA nunca devolve números. |
| 8 | **Sem condição de vitória, derrota ou meta.** | Sem objetivo, sandbox vira passeio. | **Legado** + ambições pessoais + sucessão/dinastia (seção 3.8). |
| 9 | **IA generativa só na Fase 5.** | É um pilar do pedido ("IA que dá contexto"). | Interface narrativa desde a Fase 1 com **textos-modelo (fallback)**; a LLM entra plugando no mesmo contrato. |
| 10 | **Pessoas reais cometendo corrupção.** | Risco jurídico (difamação) e de distribuição em lojas. | Ver seção 6: pessoas reais só no **Ano 0 com dados públicos**; tudo o que fazem depois é **emergente da simulação**, com aviso de ficção, e modo "Mundo Inspirado" com nomes alterados como padrão distribuído. |
| 11 | **Fórmula de voto ficou em branco** no texto. | É a peça mais importante do Congresso. | Fórmula proposta na seção 4. |
| 12 | **Simular o mundo todo com o mesmo detalhe.** | Performance e equilíbrio impossíveis. | **Nível de detalhe (LOD)**: país do jogador completo; vizinhos/potências médio; resto agregado. |

---

## 2. O laço de jogo (o que o jogador faz de verdade)

Cada ciclo (uma semana, na escala padrão) tem quatro momentos:

```
┌──────────────┐   ┌──────────────┐   ┌──────────────┐   ┌──────────────────┐
│ 1. AGENDA    │ → │ 2. BASTIDORES│ → │ 3. PALCO     │ → │ 4. CONSEQUÊNCIA  │
│ Monto a      │   │ Reuniões,    │   │ Discursos,   │   │ Mundo avança,    │
│ semana:      │   │ favores,     │   │ votações,    │   │ notícias, pesquisa│
│ slots, viagem│   │ esquemas     │   │ entrevistas, │   │ fila de atraso,  │
│ família      │   │ (privado)    │   │ debates      │   │ escândalos       │
│              │   │              │   │ (público)    │   │                  │
└──────────────┘   └──────────────┘   └──────────────┘   └──────────────────┘
```

- **Bastidores** alimenta o **Registro** (o que é verdade).
- **Palco** alimenta a **Persona** (o que o público acredita).
- **Consequência** mede a distância entre os dois e cobra a conta.

Esse ritmo vale de vereador a Secretário-Geral da ONU; muda só a escala do que está em jogo.

---

## 3. Minhas mecânicas centrais

### 3.1 Agenda (substitui Pontos de Ação)

A semana tem **~20 slots** (manhã/tarde/noite × 7 dias, menos sono). Cada atividade ocupa slots e acontece **num lugar**:

- Estar na capital vs. na base eleitoral vs. no exterior. Viajar consome slots.
- Algumas pessoas só podem ser encontradas em certos lugares e horários (o líder da bancada só almoça às quartas em Brasília).
- **Slots de vida pessoal** (família, saúde, amigos) não são opcionais: ignorá-los gera estresse, crise conjugal, filho que vira problema.
- **Equipe/Gabinete** amplia a agenda: um chefe de gabinete bom faz reuniões menores por você; um assessor ruim faz besteira em seu nome.

> É a mecânica mais "RPG" e a que dá textura ao dia a dia: **seu recurso mais escasso é o tempo e o seu corpo**.

### 3.2 Livro de Favores (a moeda real)

Em vez de um número de "capital político", existe um **grafo de dívidas entre personagens**:

| Campo | Exemplo |
|---|---|
| Credor / Devedor | Você → Dep. Fulano |
| Peso | pequeno / médio / grande / de vida |
| Origem | "Liberei verba para a ponte em Itabuna" |
| Validade | Favores esfriam com o tempo |
| Visibilidade | Público, discreto ou secreto (secretos são Kompromat em potencial) |

- **Cobrar** um favor garante um voto, uma indicação, um silêncio.
- **Favores são transferíveis**: você pode "repassar" o que o governador te deve para um aliado (política de verdade).
- **Não pagar** um favor gera ressentimento, que vira traição na hora pior.
- Quem te deve muitos favores **também tem medo de você** — ou ressentimento.
- O "Capital Político" do Gemini continua existindo, mas como **indicador derivado** (soma ponderada de favores + popularidade + cargo), não como moeda gasta.

### 3.3 Persona × Registro (e a Lacuna de Coerência)

Todo personagem tem duas fichas:

- **Persona**: posições declaradas em ~15 temas (impostos, armas, aborto, privatização, meio ambiente, China, etc.), imagem (honesto, competente, próximo do povo, forte).
- **Registro**: votos, contas, doadores, mensagens, reuniões, EvidenceNodes.

A **Lacuna de Coerência** = distância entre os dois. Ela:

- Alimenta **perguntas de jornalistas e ataques de rivais** (a IA busca contradições reais no histórico).
- Aumenta o **"calor"** de investigações.
- Mas **mudar de posição tem custo** também: virar a casaca rápido demais = rótulo de "oportunista".

Isso transforma cada discurso numa aposta: prometer o que a plateia quer agora cria uma dívida com a coerência depois.

**Promessas** viram contratos rastreados: cada Pop lembra o que você prometeu a ela. Promessa cumprida = lealdade duradoura; quebrada = rejeição que não some.

### 3.4 Implementação e Capacidade Estatal

Aprovar ≠ acontecer. Cada política/lei passa por:

```
Aprovada → Regulamentação → Implementação → Efeito
             (ministério)     (capacidade estatal, orçamento,
                               burocracia, judicialização)
```

- **Capacidade Estatal** por área (saúde, segurança, arrecadação, infraestrutura…): define velocidade e eficiência.
- **Burocracia** é um ator: servidores de carreira resistem a reformas que os atingem.
- **Judicialização**: grupos prejudicados levam ao STF/Suprema Corte; a lei pode ser suspensa.
- **Nomeações importam**: um ministro técnico implementa bem e faz pouca política; um ministro político garante votos e implementa mal.

> Esse é o grande diferencial frente a Democracy 4: **governar é difícil mesmo depois de vencer a votação**.

### 3.5 Névoa de Informação

O jogador **nunca vê o valor real** de nada importante, vê **estimativas**:

- **Pesquisas** têm margem de erro, viés de instituto e podem ser encomendadas (e manipuladas).
- **Dados econômicos** chegam atrasados e são revisados (o PIB do trimestre muda depois).
- **Assessores** interpretam os dados com o próprio viés e interesses (o ministro da Fazenda minimiza o rombo que ele causou).
- **Inteligência**: serviços secretos, jornalistas aliados e "fontes" revelam partes do Registro dos outros.
- Quanto mais alto o cargo, **mais dados você tem e mais gente filtrando o que chega até você**.
- Governos autoritários podem maquiar estatísticas, e acabam se enganando também (o motor guarda o valor real).

### 3.6 Precedentes e Normas

Cada país tem um **estoque de Normas** (regras informais: "não se usa a PF contra adversários", "não se aumenta o número de ministros do Supremo", "o derrotado reconhece a derrota").

- Você pode **quebrar uma norma** para resolver um problema agora (decreto de emergência, adiar eleição, aparelhar órgão).
- Isso cria um **Precedente** permanente: **a partir daí, NPCs e sucessores também podem usar a mesma ação** com custo menor.
- Normas erodidas mudam o DNA institucional do país com o tempo (é assim que democracias viram autocracias competitivas na simulação, e não por script).
- Reconstruir normas é lento e caro.

> Gera dilemas morais com consequências sistêmicas reais, que é o "todas as coisas têm consequências" que você pediu.

### 3.7 Tempo Elástico

| Situação | Escala |
|---|---|
| Crise aguda, debate, votação decisiva, golpe | **Dias / horas** (cenas) |
| Carreira ativa, campanha, governo | **Semana** |
| Períodos calmos, início da vida, mandatos rotineiros | **Mês** (com resumo da IA) |

Com **pausa automática** configurável por tipo de evento. Isso torna viáveis 50 anos de partida.

### 3.8 Vida, Legado e Sucessão

**Vida (do zero):** você pode começar na **adolescência/juventude**, com escolhas formativas: família de origem (classe, região, religião), estudo, primeiro emprego, primeiros contatos. Cada escolha dá atributos, traços, contatos e *esqueletos no armário*.

**Ambições** (você escolhe 1–3, e podem mudar): Presidente, Dono do partido, Secretário-Geral da ONU, Enriquecer, Mudar uma pauta (ex.: legalizar X), Dinastia, Reformar o Estado.

**Legado** = pontuação final por eixos (o que mudou no país, quem você enriqueceu, quantas normas preservou ou quebrou, como a história te julga). A **Enciclopédia** escrita pela IA no fim é o "relatório de vitória".

**Sucessão:** ao morrer, ser preso ou se aposentar, você pode continuar com um **herdeiro político** (filho, protegido, vice) que herda parte dos favores, da reputação e dos inimigos. Dinastias tipo Crusader Kings, dentro da política moderna.

### 3.9 Escândalos como cascata (complemento ao grafo do Gemini)

O grafo de evidências do Gemini é ótimo; eu acrescento **o ciclo de vida do escândalo**:

```
Rumor → Reportagem → Repercussão → Investigação → Denúncia → Julgamento
```

Em cada fase você pode agir: negar, desviar a pauta (criar outra notícia), sacrificar um aliado ("ele agia sozinho"), atacar o mensageiro, negociar com a imprensa, renunciar estrategicamente. Cada ação tem custo e deixa novo rastro (obstrução de justiça é um EvidenceNode também).

### 3.10 Instituições internacionais como "países internos"

ONU, OMC, FMI, UE etc. têm **política interna própria**: estados-membros são os "eleitores", o secretariado é a "burocracia", o orçamento depende das potências.

- Carreira internacional tem trilha própria: diplomata de carreira → embaixador → representante permanente → cargo em agência → direção.
- Também dá para chegar lá como **ex-chefe de Estado** (caminho comum na vida real).
- Ações típicas: costurar maioria de votos na Assembleia, evitar veto do P5, negociar condicionalidades do FMI, arbitrar painel da OMC.
- Lá de cima você **afeta países inteiros**, inclusive o seu (e ex-rivais podem estar governando lá).

### 3.11 IA como Assessores (o "contexto" que você pediu)

Em vez de um narrador neutro, a IA fala **através de personagens com interesse próprio**:

- **Chefe de Gabinete** resume a semana.
- **Marqueteiro** lê pesquisas (e puxa para o que vende).
- **Assessor econômico** explica efeitos (e tem escola econômica própria).
- **Advogado** avalia o risco jurídico de cada esquema.
- **Velho mentor** (padrinho político) dá conselhos com 40 anos de vícios.

Cada um recebe o mesmo JSON do motor, mas com **viés e fidelidade diferentes**. Você aprende em quem confiar. Opção "Modo Didático" mostra o raciocínio real do motor (bom para aprender política).

---

## 4. Fórmula de voto do parlamentar (preenchendo a lacuna)

Para cada parlamentar *p* e projeto *b*:

```
U(p, b) =  w_ideo  · alinhamento(ideologia_p, conteúdo_b)
         + w_base  · efeito_esperado(b, eleitorado_p)
         + w_part  · orientação_partido_p · disciplina_p
         + w_grupo · Σ (apoio_grupo_g(b) · dependência_p(g))   // doadores, igrejas, agro…
         + w_fav   · favores_cobrados(p, autor)
         + w_gov   · (cargos + emendas recebidas do governo)
         + w_med   · pressão_midiática(b) · exposição_p
         − w_risco · risco_pessoal(p, b)                        // investigações, chantagem
         + ruído(traços_p)

Vota SIM se U > limiar_p ; ABSTÉM se |U| < margem ; NÃO caso contrário.
```

Os pesos `w_*` vêm dos **traços** (Ideológico pesa `w_ideo`; Pragmático pesa `w_gov` e `w_fav`; Corruptível pesa grupos e dinheiro) e do **país** (disciplina partidária alta no Reino Unido, baixa no Brasil). O placar projetado mostrado ao jogador passa pela névoa de informação: o líder da bancada pode mentir sobre quantos votos entrega.

---

## 5. Onde as duas propostas se completam

| Camada | Do Gemini | Do Claude | Resultado |
|---|---|---|---|
| Arquitetura | Motor / Banco / IA / UI desacoplados, JSON, testes headless | IA via contrato de "táticas", fallback desde a Fase 1 | Igual ao Gemini, com IA plugável desde o início |
| Personagem | Atributos, recursos, traços, vida privada | Agenda com slots e lugar; Persona × Registro; ambições | Ficha do Gemini + duas fichas (persona/registro) |
| Moeda política | Capital Político | Livro de Favores | Favores como moeda; capital como indicador |
| Carreira | Tiers 0–3 | Início na juventude; trilha diplomática; sucessão | Tiers do Gemini com começo mais cedo e fim com herdeiro |
| Países | DNA institucional | Normas e Precedentes que **mudam** o DNA | DNA dinâmico |
| Economia/Sociedade | Pops, Grupos, Fila de atraso | Promessas por Pop; implementação e capacidade estatal | Políticas passam por um funil antes de virar efeito |
| Informação | (dados exatos) | Névoa, assessores enviesados | Dados reais no motor, estimativas na tela |
| Corrupção | Grafo de evidências, delação | Ciclo de vida do escândalo, obstrução como novo rastro | Grafo + cascata jogável |
| Mundo | IA utilitária, mercado global | LOD de simulação, instituições com política interna | Mundo vivo e viável |
| Tempo | 1 semana fixa | Tempo elástico | Semana padrão, com zoom |
| IA narrativa | Mídia enviesada, debates, reuniões, wiki | Assessores com interesse, classificação de táticas | Os 4 módulos do Gemini + assessores |
| Objetivo | — | Ambições, Legado, Dinastia | Meta clara e rejogabilidade |

**Conclusão:** não são propostas concorrentes. O Gemini fez a **planta do prédio**; eu proponho **o que acontece dentro dele**. Recomendo **juntar**, usando a estrutura de arquitetura e fases do Gemini e trocando/adicionando as mecânicas das seções 3 e 4.

---

## 6. Pessoas reais: como fazer sem dor de cabeça

Você pediu pessoas reais que cometam erros e corrupção. Dá para ter, com cuidado:

1. **Ano 0 com dados públicos apenas**: cargo, partido, idade, posições públicas conhecidas. Traços ocultos (Corruptível, etc.) são **sorteados por partida**, não atribuídos a pessoas reais de forma fixa.
2. **Nada é roteirizado**: se um líder real for preso na sua partida, foi a simulação, e na próxima partida pode ser outro.
3. **Aviso de ficção** claro e **dois modos**:
   - *Mundo Inspirado* (padrão distribuído): nomes e rostos alterados, mesmas posições/cargos.
   - *Mundo Real* (pacote de mod carregado pelo jogador): nomes reais.
4. Com o tempo, a geração procedural substitui naturalmente as figuras reais (como o Gemini já previu).

Isso preserva a graça (o mundo começa reconhecível e "sai dos trilhos") e reduz risco legal e de loja.

---

## 7. Escopo: a fatia vertical que eu construiria primeiro

Não dá para construir o "mais completo já feito" de uma vez. Proposta de **MVP jogável** (Fase 1 + 2 do Gemini, adaptadas):

**"Brasil, de vereador a presidente"**

- 1 país (Brasil), 5 regiões abstratas em vez de 27 estados.
- Começo aos 22 anos, 4 origens (advogado, sindicalista, empresário, influenciador).
- Agenda semanal, Livro de Favores, Persona × Registro.
- Eleições: vereador, deputado, governador, presidente.
- Congresso com ~80 parlamentares representativos (cada um "vale" N cadeiras) usando a fórmula da seção 4.
- 8 Grupos de Interesse, 10 Pops, 6 indicadores econômicos, fila de atraso.
- Corrupção: 5 tipos de esquema, grafo de evidências, ciclo de escândalo.
- Resto do mundo como 3 "choques externos" (commodity, juros dos EUA, crise regional).
- IA: assessores com textos-modelo; LLM opcional.

Depois: Fase 3 (economia completa + implementação), Fase 4 (mais países + LOD + ONU/OMC/FMI), Fase 5 (IA completa: debates, reuniões livres, enciclopédia).

### Stack sugerida

Concordo com o Gemini, com um ajuste para caber no que já existe neste repositório (que já gera Android/Windows/Linux via Capacitor/Electron):

- **Motor**: TypeScript puro, sem dependência de UI (`/engine`), roda em navegador, Node e testes.
- **Estado**: SQLite (já usado no app, via WASM) ou IndexedDB; snapshots em JSON.
- **UI**: web (React ou JS puro), empacotada com o mesmo pipeline Electron/Capacitor.
- **IA**: adaptador com contrato JSON estrito; modo sem IA sempre disponível.

---

## 8. Próximos passos (para você decidir)

1. **Escolher**: proposta do Gemini, minha, ou a **junção** (recomendada).
2. **Nome** do jogo.
3. **Repositório**: novo repositório só para o jogo (recomendado, porque este é o app Datum) ou uma pasta aqui.
4. Eu escrevo o `CLAUDE.md` + `SPEC.md` unificados e começo a Fase 1 (motor + personagem + agenda + favores + 1 ano rodando em teste headless).
