# MANDATO — Roadmap até a v1.0

Princípios:
- **Nada é cortado**: todos os países, regimes e sistemas da [`SPEC.md`](SPEC.md) entram na v1.0. Os módulos só definem a **ordem** de construção.
- **Cada módulo termina verde**: testes unitários + validação de dados + simulação headless longa sem quebrar invariantes. Um módulo não começa com o anterior vermelho.
- **Sistemas se somam, não se reescrevem**: cada módulo registra novos sistemas no pipeline (SPEC §3.5) e novos dados em `/data`.
- **Mundo inteiro desde o Módulo 1**: todos os países existem e rodam desde o início; cada módulo aprofunda o que todos eles simulam.
- **Observatório cedo, interface final tarde**: a partir do M3 existe uma tela de debug para ver o mundo rodando; a interface jogável completa vem depois dos sistemas estabilizarem.

Legenda: 🟢 concluído · 🟡 em andamento · ⚪ a fazer

---

## Fase I — Fundação

### M1 · Núcleo global 🟢
**Entrega:** esquema global, carregador de dados, motor de turnos.
- Esquemas `zod` para países, regimes, organizações, bens globais, configuração do mundo.
- Tabela mundial com **todos os Estados-membros da ONU** (LOD C), dados aprofundados dos países A, arquétipos de todos os regimes, organizações (ONU, OMC, FMI, BM, UE, Mercosul, OTAN, BRICS, UA, ASEAN, OEA, G7, G20).
- Carregador de dados (Node), validação por esquema + referências cruzadas, **geração estruturada** de campos ausentes por LOD.
- RNG determinístico com subfluxos e estado serializável; relógio semanal com calendário.
- Pipeline de fases + registro de sistemas + fila de atraso (`EffectSpec`) + log de eventos + Comandos.
- Sistemas-base: calendário institucional (próximas eleições por regime), demografia agregada, macro agregada provisória (substituída no M6).
- Snapshot JSON versionado + hash; persistência SQLite (`node:sqlite`).
- Testes: esquema/dados, RNG, fila, determinismo (replay), headless 260 turnos com invariantes, regra de arquitetura.

### M2 · Personagens, vida e demografia 🟢
- Entidade `Character` completa (atributos, recursos, traços, saúde, família, relações).
- Elenco inicial: chefes de Estado/governo e figuras-chave em dados (modo Inspirado por padrão), geração procedural para o resto.
- Envelhecimento, saúde, estresse, morte; nascimentos e "viveiros" de talentos (universidades, sindicatos, quartéis, empresas, igrejas, movimentos) com ideologia moldada pelas crises.
- Framework de **Utility AI** (considerações, pesos por traço, top-k).
- **Livro de Favores** (criação, esfriamento, cobrança, transferência).
- Testes: pirâmide etária estável em 50 anos, ninguém com idade negativa, favores esfriam corretamente.
- **Entregue:** ~9,8 mil personagens iniciais no mundo inteiro (densidade por LOD), 17 traços (com ocultos), 22 papéis com ranking, nomes de 21 culturas, famílias completas nos países A e em chefes de Estado, pacotes de elenco com modo Inspirado/Real; ciclo de vida (estresse, saúde, Gompertz, aposentadoria, nascimentos, maioridade), viveiros moldados pelo espírito do tempo de cada país, sucessão provisória por ranking (substituída pelas regras de cada regime no M3/M4); Utility AI com intervalos de decisão por LOD (A 2, B 4, C 8 semanas); Livro de Favores com meia-vida, cobrança, calote, repasse e anulação por morte. 50 anos: classe ativa estável (~5,6 mil vs alvo ~5,6 mil, idade média ~48), ~60–80 ms/turno.

### M3 · Regimes, cargos e carreira 🟢
- `OfficeDef` por regime/instituição; máquina de estados de carreira (Tier 0 → 3) e trilhas.
- Ocupação de todos os cargos obrigatórios do mundo (inclusive por NPCs), posses, mandatos, interinidade.
- **Agenda por blocos** (3–5), deslocamento só em viagens relevantes, **delegação** ao chefe de gabinete, ordens permanentes.
- **Tempo flexível** (Cena / Semana / Mês / Salto) e pausa automática.
- Criação de personagem e juventude jogável (modo Mês).
- **Observatório** (UI de debug) e CLI de jogo em texto.
- **Entregue:** 11 `OfficeDef` em dados (chefe de Estado/governo, vice, ministro, parlamentar, líder partidário, governador, político local, juiz, banqueiro central, diplomata) com forma de acesso e mandato resolvidos pelo regime de cada país; assentos para todos os 197 países, preenchidos desde o turno 0. Posse com prazo, mandatos escalonados, limites de reeleição, recondução, aposentadoria compulsória. Vacância por regra de cada regime: herdeiro (primogenitura/agnática, com regência), vice que completa o mandato, interino até eleição-tampão ou seleção, suplente, nomeação por quem tem a caneta (com prazo para o jogador nomear). Formação de governo na troca do chefe do Executivo, reformas ministeriais, desempenho por assento. Eleições **provisórias** (retenção por popularidade/economia/autoritarismo; renovação fixa do Legislativo) — substituídas pelos sistemas eleitorais reais no M4. Jogador: criação com pontos/traços/classe de origem, juventude em modo Mês (cartão de formatura), agenda de 3–5 blocos com 21 ações em dados, deslocamento por lugar/país/continente, delegação ao chefe de gabinete (sucesso/parcial/erro/vazamento/acordo por conta própria), cartões (convites, família, imprensa, pedidos de favor) e ordens permanentes, candidaturas e pleitos por nomeação, nomear/exonerar como chefe de Estado. Tempo flexível (Cena/Semana/Mês/Salto) com pausa automática por categoria; país C do jogador sobe para B. CLI em português (`npm run play`) e Observatório web (`npm run observatory`). Cena ainda é mínima (bloqueia o tempo e aceita decisões); crises em Cena chegam no M7.

---

## Fase II — Política

### M4 · Partidos e eleições 🟢
- Partidos (dados nos A; gerados nos B/C), facções, regras internas, fundar/trocar de partido.
- Todos os sistemas eleitorais da SPEC §12.2 como funções puras testadas.
- Modelo de voto por Pop e região; comparecimento; pesquisas com margem (base do M11).
- Campanha (coligações, mapa de redutos, debate com munição, fato novo, voto útil, lista proporcional).
- Seletorado partidário e sucessão em regimes não eleitorais.
- Testes: propriedades de cada sistema (D'Hondt, colégio eleitoral etc.), eleições do mundo inteiro por 50 anos sem cargo vago.
- **Entregue:** sistemas eleitorais como funções puras testadas (maioria simples, dois turnos, voto preferencial, D'Hondt/Sainte-Laguë com cláusula, maiores restos, lista aberta/fechada, distrital em dois turnos, misto compensatório com ou sem excedentes, misto paralelo, colégio eleitoral com desempate na Câmara, coalizão mínima conexa de Axelrod, seletorado; índices de Laakso–Taagepera e Gallagher). Partidos reais com votação aproximada nos 12 países A (com cordão sanitário onde existe) e ~840 gerados por espectro nos B/C; regiões reais (os 50 estados + DC dos EUA com 538 delegados). Modelo de voto por segmento região × renda (substituto dos Pops até o M6), marcas calibradas, economia premiando/punindo o governo, imagem do líder, ruído eleitoral. Câmaras iniciais pelo próprio sistema do país; governos parlamentares por coalizão, coabitação no semipresidencialismo, base presidencial. Campanhas de 12 semanas com candidatos escolhidos pela regra interna (primária, convenção, cúpula, politburo), embalo semanal, debates, fato novo, desistências por voto útil e alianças que viram favores; pesquisas com efeito de instituto e margem de erro (erro médio pesquisa × urna ~2 p.p.), ausentes em autocracias fechadas. Partidos vivos: deriva do eleitorado, troca e renovação de líderes, trocas de legenda, filiação de novos políticos. Jogador: filiar-se, trocar, desfiliar, fundar partido, negociar aliança, preparar debate, fazer campanha (embalo para o partido); candidatura exige legenda. Visões `politicsView` (câmaras, governo, pesquisas, campanhas, resultados), comando `partidos` na CLI e hemiciclo/pesquisas no painel web.

### M5 · Legislativo 🟢
- Projetos com cláusulas, emendas e jabutis; etapas por regime; sanção, veto, derrubada.
- **Fórmula de voto** completa (SPEC §13.2) com parlamentares individuais/representativos.
- Negociação pré-votação (cargos, verbas, emendas, favores, Kompromat, pressão).
- Testes: fórmula com casos de borda; disciplina UK > BRA medida em simulação.
- **Entregue:** catálogo de 26 políticas em dados (tributos, trabalho, previdência, gasto social, defesa, comércio, Estado, costumes, imigração, governança), com eixo ideológico, saliência, setores afetados e marca de constitucional; níveis iniciais de cada país derivados do eleitorado. Rito por regime em dados (câmara alta plena/revisora/inexistente, veto total/parcial/nenhum, maioria para derrubar, quórum constitucional, comissão). Fórmula §13.2 pura: ideologia espacial (com escala de "reforma grande"), base eleitoral com proximidade da eleição, orientação do partido × lealdade ao líder × expectativa de punição, peso do partido pela disciplina do país (expoente), setores, favores cobrados, verba/cargo do governo, mídia/pressão, risco; ruído e pesos por traço; θ por tipo de maioria, faixa de abstenção e ausência. Parlamentares nomeados representam frações da bancada (maiores restos); bancadas sem nomes e a câmara alta votam em bloco; placares somam o total da câmara. Tramitação: projetos do governo (articulação prévia — desidrata ou engaveta se não tem votos) e de parlamentares; relator que desidrata e pendura jabutis; plenário, câmara alta, volta à câmara baixa por maioria absoluta, sanção, veto total/parcial e derrubada; urgência, arquivamento por decurso. Lei aplicada muda a política, a popularidade do Executivo e a marca do partido. O governo libera verba a indecisos quando o placar aperta. Jogador: propor projeto (do governo, se chefia o Executivo), emendar, negociar voto (verba, cargo, cobrança de favor com compromisso de voto, pressão pública), manobras (adiar, desidratar, retirar, urgência, orientar a bancada), votar e sancionar/vetar por cartão; placar projetado com incerteza por relação e líderes que podem mentir; pausa automática nos desfechos dos seus projetos. Índice de Rice por bancada (UK > BRA medido em teste). Visão `legislatureView`, comando `congresso` na CLI e Congresso no painel web. **Substitutos provisórios:** setores no lugar dos Grupos de Interesse (M6); risco por traço × fiscalização no lugar de investigações (M12); coerção/Kompromat = 0 até o M12; efeito econômico das leis chega no M6/M7.

### M6 · Executivo e economia nacional 🟢
- Ministérios, orçamento granular com rigidez, proposta orçamentária anual.
- Macro completa (produto, inflação, BC, fiscal, câmbio, risco) substituindo a provisória do M1.
- Pops (por LOD) e renda; Grupos de Interesse com influência, lealdade, demandas e linhas vermelhas.
- Testes: 50 anos sem explosão em todos os países; respostas de sinal correto (choque de juros reduz inflação etc.).
- **Entregue:** macro completa como passo puro (`macroStep`): potencial (instituições, educação, infraestrutura, risco) + hiato movido por impulso fiscal, juro real vs. neutro, câmbio e confiança empresarial; Phillips com expectativas ancoradas pela independência do BC, repasse cambial e choque de impostos sobre consumo; Taylor ponderada pela independência; prêmio de risco (dívida, inflação, déficit, instituições, credibilidade da Fazenda); câmbio real, saldo comercial, reservas; desemprego (Okun + flexibilidade + salário mínimo), salário real, Gini e pobreza; dívida com taxa implícita lenta. A provisória do M1 foi removida. Contas públicas: 5 tributos com curva de Laffer suave e bases calibradas para fechar o primário observado; 10 funções de despesa com rigidez (folha e previdência obrigatórias, envelhecimento, reforços temporários); contingenciamento quando o primário fica abaixo da regra fiscal (Bohn + prêmio de risco, âncora que converge ao primário que estabiliza a dívida). Lei Orçamentária Anual: na semana do orçamento o Executivo manda ao Legislativo (M5) um pacote misto escolhido pela ideologia (esquerda tributa primeiro, direita corta primeiro), dimensionado pelo ganho fiscal de cada passo, com teto de ajuste anual e cortes limitados pela rigidez; sem Legislativo, decreto. Governos com rombo não mandam projetos que pioram as contas, e com folga grande não mandam os que apertam ainda mais; sob estresse de dívida a Fazenda pode contingenciar mais. Em 50 anos do mundo inteiro, a mediana da dívida fica estável (~50% do PIB), nenhum país passa de 300% e uns poucos quitam a dívida (piso físico, sem dívida líquida negativa no modelo). 16 ministérios em dados (assento i chefia a pasta i). Pops classe × setor por ajuste proporcional iterativo (países C só classes), satisfação por políticas (mudança desde o início pesa mais), renda, inflação, desemprego e alinhamento ideológico; radicalização; aprovação do governo = satisfação média, que entra no voto. 12 Grupos de Interesse em dados com influência (regime + Pops representados), lealdade (políticas, macro, ideologia, linhas vermelhas), demanda principal e crise (`influência > 60 e lealdade < −50`) com efeitos agendados na fila de atraso e queda de popularidade do chefe do Executivo; o peso de cada grupo no voto parlamentar (`F_group`) é sua influência. Jogador chefe de governo: cartão de proposta orçamentária (austera/equilibrada/expansionista) e pedidos de reforço dos ministros. Visão `economyView`, comando `economia` na CLI e painel de economia na web. **Substitutos provisórios:** termos de troca e contágio ficam para o M10 (§18); escolaridade, religiosidade e região dos Pops chegam com a rede causal (M7) e a mídia (M9); fritura e reforma ministerial no M7.

### M7 · Rede causal, fila de atraso e implementação ⚪
- Catálogo de políticas parametrizadas e a rede causal (SPEC §16) com atrasos.
- Funil decisão → regulamentação → implementação; capacidade estatal por área; judicialização; federalismo.
- Gabinete: cartões de pressão cotidiana, reforma ministerial, fritura.
- Sobrevivência: moção de desconfiança, eleição antecipada, impeachment, desafio de liderança, golpe palaciano.
- Crises imediatas em modo Cena.

---

## Fase III — Mundo

### M8 · Mercado global e contágio ⚪
- Bens globais, produção/consumo por país, preços, comércio bilateral agregado, tarifas, sanções.
- Contágio financeiro e de demanda; choques globais.

### M9 · Geopolítica, inteligência e guerra ⚪
- Relações, tratados, ajuda, sanções, reconhecimento, financiamento de oposições.
- Agências de inteligência e operações; contrainteligência.
- Guerra por teatros; refugiados; efeitos econômicos e políticos.
- Utility AI de países.

### M10 · Instituições supranacionais ⚪
- ONU (AG, CS com veto do P5, SG, agências), OMC (rodadas e painéis), FMI (programas e condicionalidades), BM, blocos (UE completa, Mercosul, OTAN, BRICS, UA, ASEAN, OEA, G7/G20).
- Carreira supranacional e campanha entre Estados-membros.

---

## Fase IV — Bastidores e percepção

### M11 · Informação imperfeita, mídia e Holofote ⚪
- Camada `information`: `Estimate` por ator, revisões, fontes com viés, investimento em precisão.
- Veículos, jornalistas, Holofote, "o outro lado", termômetro digital, institutos de pesquisa.

### M12 · Corrupção, escândalos e justiça ⚪
- `EvidenceNode`, ações ilícitas, escândalo em etapas, delação, instituições de controle, CPIs em turnos.
- Imagem × Registro, Lacuna de Coerência, Promessas.

### M13 · Normas e precedentes ⚪
- Estoque de normas por país, quebra, precedentes liberados para NPCs, erosão de `checks`, transições de regime, reconstrução.

---

## Fase V — Narrativa, interface e conteúdo

### M14 · Camada narrativa (templates) ⚪
- Templates determinísticos para todo texto do jogo; assessores com viés; Modo Didático.
- Enciclopédia histórica por template.

### M15 · IA generativa híbrida ⚪
- Adaptador LLM (Claude e outros provedores, como no v1.3), roteador por tipo, orçamento de chamadas, cache, contrato JSON estrito e fallback.
- Entrevistas/CPIs com memória, reuniões de bastidores, crises, verbetes.

### M16 · Interface jogável ⚪
- Todas as telas da SPEC §29; mapa mundial; hemiciclo; rede causal; grafo de pessoas.

### M17 · Conteúdo e profundidade ⚪
- Aprofundar países A (partidos reais, regiões, mídia, normas), ampliar o grupo A, eventos históricos plausíveis, pacote `real-names`, cenários.

### M18 · Legado, sucessão, calibragem e lançamento ⚪
- Ambições, legado, herdeiros, Veredito da História.
- Calibragem estatística em massa; desempenho (meta: 1 ano de jogo do mundo inteiro em < 5 s no desktop).
- Saves com migração, mods, empacotamento web/Android/desktop.
- **v1.0**.

---

## Dependências

```
M1 → M2 → M3 → M4 → M5 → M6 → M7 ──┐
                         M6 → M8 → M9 → M10
                                M7 → M11 → M12 → M13
           M3..M13 → M14 → M15
                     M14 → M16 → M17 → M18
```
