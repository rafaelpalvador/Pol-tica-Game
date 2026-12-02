/**
 * Interface de texto (CLI) do MANDATO: renderização e interpretação de linhas.
 * Puro: recebe visões do motor e devolve texto/comandos. O laço de leitura
 * fica em tools/play.ts.
 */
import {
  characterView, countryView, economyView, legislatureView, playerDesk, politicsView, recentEvents, type Registry, type WorldState, type CommandInput, type TimeMode,
} from '../../engine/index.ts';

type Desk = NonNullable<ReturnType<typeof playerDesk>>;
type CountryV = NonNullable<ReturnType<typeof countryView>>;
type CharacterV = NonNullable<ReturnType<typeof characterView>>;
type PoliticsV = NonNullable<ReturnType<typeof politicsView>>;
type LegV = NonNullable<ReturnType<typeof legislatureView>>;
type EcoV = NonNullable<ReturnType<typeof economyView>>;
const CYCLE_PT: Record<string, string> = { executive: 'presidencial', headOfState: 'chefe de Estado', lower: 'câmara baixa', upper: 'câmara alta' };
const pc = (x: number) => `${(x * 100).toFixed(1)}%`;

const ATTR_PT: Record<string, string> = {
  oratory: 'Oratória', articulation: 'Articulação', management: 'Gestão', emotionalIntelligence: 'Int. emocional',
  coldness: 'Frieza', intellect: 'Intelecto', charisma: 'Carisma',
};
const MODE_PT: Record<TimeMode, string> = { scene: 'Cena', week: 'Semana', month: 'Mês', leap: 'Salto' };
const CARD_PT: Record<string, string> = {
  invitation: 'Convite', family_demand: 'Família', press_question: 'Imprensa', favor_request: 'Pedido de favor', graduation: 'Formatura',
  bill_vote: 'Votação', bill_sanction: 'Sanção', budget_proposal: 'Proposta orçamentária', minister_request: 'Pedido de ministro',
};
const OPTION_PT: Record<string, string> = {
  accept: 'aceitar (1 bloco)', decline: 'recusar', attend: 'atender (1 bloco)', ignore: 'ignorar', answer: 'responder (1 bloco)',
  no_comment: 'sem comentários', grant: 'atender (1 bloco)', refuse: 'negar',
  balanced: 'equilibrado', austere: 'austero', expansionary: 'expansionista', follow: 'seguir a orientação', yes: 'sim', no: 'não', abstain: 'abster-se', sign: 'sancionar', veto: 'vetar', veto_partial: 'vetar em parte',
};

const bar = (v: number, w = 10) => '█'.repeat(Math.round((v / 100) * w)).padEnd(w, '·');
const signed = (x: number) => (x >= 0 ? `+${x.toFixed(2)}` : x.toFixed(2));

export function renderDesk(d: Desk, registry: Registry): string {
  const me = d.me;
  const L: string[] = [];
  L.push(`══ ${d.date} · modo ${MODE_PT[d.mode]} ══════════════════════════════════════`);
  L.push(`${me.name}, ${me.age} anos — ${me.seat ? me.seat.title : me.roleName} (${d.location.countryName}${d.location.place === 'capital' ? ', na capital' : ''})`);
  L.push(`Saúde ${bar(me.health)} ${me.health}  Estresse ${bar(me.stress)} ${me.stress}  Popularidade ${me.popularity}  Rejeição ${me.rejection}  Notoriedade ${me.notoriety}  Patrimônio US$${me.wealthK} mil`);
  L.push(`Atributos: ${Object.entries(me.attributes).map(([k, v]) => `${ATTR_PT[k] ?? k} ${v}`).join(' · ')}`);
  L.push(`Traços: ${me.traits.map((t) => t.name + (t.hidden ? '*' : '')).join(', ') || '—'}   Ideologia: econ ${signed(me.ideology.economic)} soc ${signed(me.ideology.social)} nac ${signed(me.ideology.national)}`);
  L.push(`Partido: ${d.party ? `${d.party.name} (${d.party.short})${d.party.iAmLeader ? ' — você lidera' : d.party.leader ? ` — líder: ${d.party.leader.name}` : ''}` : 'sem filiação'}`);
  if (d.myCampaign) {
    const c = d.myCampaign;
    L.push(`CAMPANHA (${CYCLE_PT[c.cycle] ?? c.cycle}): eleição em ${c.election} (${c.weeksLeft} sem.) · debate ${c.debatePrepared ? 'preparado' : 'sem preparo'} · rivais: ${c.rivals.map((r) => `${r.person?.name ?? '?'} (${r.short})`).join(', ')}`);
  }
  const a = d.agenda;
  L.push('');
  L.push(`AGENDA: ${a.blocksLeft}/${a.blocksTotal} blocos livres até ${a.cycleEnds}` +
    (a.delegation.chiefOfStaff ? ` · chefe de gabinete: ${a.delegation.chiefOfStaff.name} (${a.delegation.used}/${a.delegation.capacity} delegações)` : ''));
  for (const act of d.actions) {
    const mark = act.available ? '•' : '×';
    L.push(`  ${mark} ${act.id.padEnd(20)} ${act.blocks}b ${act.name}${act.delegable ? ' [delegável]' : ''}${act.available ? '' : ` — ${act.reason}`}`);
  }
  if (a.log.length) {
    L.push('Últimas ações:');
    for (const l of a.log.slice(-5)) L.push(`  - ${l.actionId}${l.delegated ? ' (delegada)' : ''}: ${l.summary}`);
  }
  L.push('');
  L.push(`CARTÕES (${d.cards.length}):`);
  for (const c of d.cards) {
    const desc = c.kind === 'graduation' ? 'escolha sua profissão' : Object.values(c.data).join(' · ');
    L.push(`  [${c.id}] ${CARD_PT[c.kind] ?? c.kind}${c.from ? ` de ${c.from.name} (${c.from.roleName})` : ''}: ${desc} — vence ${c.expires}`);
    L.push(`        opções: ${c.options.map((o) => `${o}${OPTION_PT[o] ? ` = ${OPTION_PT[o]}` : registry.roles.get(o) ? ` = ${registry.roles.get(o)!.name}` : ''}`).join(' | ')}`);
  }
  if (d.candidacies.length || d.bids.length) {
    L.push('');
    for (const c of d.candidacies) L.push(`  Candidatura: ${registry.offices.get(c.officeId)?.name ?? c.officeId}`);
    for (const b of d.bids) L.push(`  Pleito: ${registry.offices.get(b.officeId)?.name ?? b.officeId} (força ${b.strength.toFixed(1)}, até ${b.until})`);
  }
  if (d.appointable.length) {
    L.push('');
    L.push('CARGOS QUE VOCÊ PROVÊ:');
    for (const s of d.appointable) L.push(`  ${s.seatId.padEnd(24)} ${s.title}: ${s.holder ? `${s.holder.name} (${s.holder.id})` : 'VAGO'}`);
  }
  L.push('');
  L.push('CARREIRA:');
  L.push('  ' + d.careerOptions.filter((o) => o.eligible).map((o) => `${o.officeId} (${o.popular ? 'eleição' : 'indicação'})`).join(' · '));
  return L.join('\n');
}

export function renderCountry(v: CountryV): string {
  const L: string[] = [];
  const e = v.economy;
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  L.push(`══ ${v.name} (${v.id}) · LOD ${v.lod} · ${v.regime}`);
  L.push(`PIB US$${Math.round(e.gdpRealUsdBn)} bi · cresc. ${pct(e.growth)} · inflação ${pct(e.inflation)} · juros ${pct(e.policyRate)} · desemprego ${pct(e.unemployment)} · dívida ${pct(e.debtToGdp)} · pop ${v.populationM.toFixed(1)} mi`);
  L.push(`Próximos pleitos: ${v.elections.map((x) => `${x.id} ${x.next}`).join(' · ') || '—'}`);
  L.push('Cargos:');
  for (const s of v.seats) {
    if (s.officeId === 'legislator' && s.seatId.endsWith('.legislator.' + String(Number(s.seatId.split('.').pop())))) {
      if (Number(s.seatId.split('.').pop()) >= 3) continue; // poupa a tela: só os 3 primeiros
    }
    const who = s.holder ? `${s.holder.name} (${s.holder.age})` : s.acting ? `${s.acting.name} — interino(a) até ${s.interimUntil ?? 'a posse'}` : 'VAGO';
    const extra = [s.consecutiveTerms > 1 ? `${s.consecutiveTerms}º mandato` : '', s.termEnds ? `até ${s.termEnds}` : '', s.elect ? `eleito(a): ${s.elect.name}, posse ${s.inauguration}` : ''].filter(Boolean).join(', ');
    L.push(`  ${s.title.padEnd(40)} ${who}${extra ? ` [${extra}]` : ''}  ‹${s.seatId}›`);
  }
  if (v.politics && v.politics.parties.length) L.push('', renderPolitics(v.politics));
  return L.join('\n');
}

/** Partidos, câmaras, governo, campanhas e pesquisas de um país. */
export function renderPolitics(p: PoliticsV): string {
  const L: string[] = [];
  L.push(`Governo: ${p.government.parties.map((x) => x.short).join(' + ') || '—'}${p.government.majority ? ' (maioria)' : ' (minoria)'}`);
  for (const [nm, ch] of [['Câmara baixa', p.chambers.lower], ['Câmara alta', p.chambers.upper]] as const) {
    if (!ch) continue;
    L.push(`${nm} (${ch.total}, eleita em ${ch.elected}; governo ${ch.governmentSeats}): ${ch.seats.map((x) => `${x.short} ${x.seats}${x.inGovernment ? '*' : ''}`).join(' · ')}`);
  }
  L.push('Partidos:');
  for (const x of p.parties.slice(0, 10)) L.push(`  ${x.short.padEnd(10)} ${x.name.padEnd(36)} ${pc(x.lastShare).padStart(6)}  líder: ${x.leader?.name ?? '—'}${x.isolated ? ' [isolado]' : ''}  ‹${x.id}›`);
  for (const c of p.campaigns) {
    L.push(`Campanha ${CYCLE_PT[c.cycle] ?? c.cycle}: eleição em ${c.election} (${c.weeksLeft} sem.), ${c.debates} debate(s)`);
    for (const n of c.nominees) L.push(`  ${n.short.padEnd(10)} ${n.person?.name ?? '—'}${n.withdrawnFor ? ` → retirou-se, apoia ${n.withdrawnFor}` : ''}`);
  }
  if (p.polls.executive) L.push(`Pesquisas (Executivo, média de ${p.polls.executive.polls}, ±${pc(p.polls.executive.margin)}): ${Object.entries(p.polls.executive.shares).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${p.polls.executive!.names[k]} ${pc(v)}`).join(' · ')}`);
  if (p.polls.party) L.push(`Pesquisas (partidos, ±${pc(p.polls.party.margin)}): ${Object.entries(p.polls.party.shares).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${p.parties.find((x) => x.id === k)?.short ?? k} ${pc(v)}`).join(' · ')}`);
  for (const r of p.results.slice(0, 2)) {
    L.push(`Resultado ${CYCLE_PT[r.cycle] ?? r.cycle} (${r.date}, ${r.system}, comparecimento ${pc(r.turnout)}): ${Object.entries(r.shares).slice(0, 6).map(([k, v]) => `${r.names[k]} ${pc(v)}`).join(' · ')}${r.winner ? ` → ${r.winner}${r.winnerParty ? ` (${r.winnerParty})` : ''}` : ''}`);
  }
  return L.join('\n');
}

const ORIENT = (o: number) => (o > 0 ? 'SIM' : o < 0 ? 'NÃO' : 'livre');
const sd = (x: number) => (x > 0 ? `+${x}` : `${x}`);

/** Legislativo: políticas, projetos com placar projetado, leis e unidade das bancadas. */
export function renderLegislature(v: LegV, full = false): string {
  const L: string[] = [];
  const pr = v.procedure;
  L.push(`Rito: câmara alta ${pr.upperRole === 'full' ? 'plena' : pr.upperRole === 'revising' ? 'revisora' : 'inexistente'} · veto ${pr.veto === 'none' ? 'não há' : pr.veto === 'partial' ? 'parcial' : 'total'}${pr.overrideMajority ? ` (derrubada com ${pc(pr.overrideMajority)})` : ''} · emenda constitucional ${pc(pr.qualifiedMajority)} · verba de emendas ${v.verbaPool}`);
  L.push(`PROJETOS EM TRAMITAÇÃO (${v.bills.length}):`);
  for (const b of v.bills) {
    L.push(`  ${b.id.padEnd(7)} ${b.title}${b.government ? ' [governo]' : ''}${b.urgency ? ' [urgência]' : ''}${b.mine ? ' [seu]' : ''} — ${b.stageLabel} até ${b.next}`);
    L.push(`          autor: ${b.sponsor ? `${b.sponsor.name} (${b.sponsor.party ?? 's/p'})` : '—'}${b.rapporteur ? ` · relator: ${b.rapporteur.name}` : ''}`);
    for (const c of b.clauses) L.push(`          · ${c.name} ${c.current} → ${c.after} ${c.unit}${c.jabuti ? ` [jabuti: ${c.jabuti}]` : ''}${c.constitutional ? ' [constitucional]' : ''}`);
    const s = b.scoreboard;
    if (s) L.push(`          placar projetado: ${s.range[0]}–${s.range[1]} sim de ${s.total}${s.required ? ` (precisa ${s.required})` : ' (maioria dos presentes)'} · contra ${s.likelyNo} · indecisos ${s.undecided} · líderes: ${s.declarations.map((d) => `${d.short} ${ORIENT(d.declared)}`).join(', ')}`);
    if (full && s?.swing.length) L.push(`          indecisos: ${s.swing.map((x) => `${x.person.name} ‹${x.person.id}›`).join(', ')}`);
    for (const vt of b.votes) L.push(`          votação ${vt.chamber === 'upper' ? 'alta' : 'baixa'} ${vt.date}: ${vt.yes}–${vt.no} (abst. ${vt.abstain}, aus. ${vt.absent}) ${vt.passed ? 'aprovado' : 'rejeitado'}`);
  }
  L.push('ÚLTIMOS DESFECHOS:');
  for (const r of v.record.slice(0, full ? 15 : 6)) {
    L.push(`  ${r.date}  ${r.outcomeLabel.padEnd(10)} ${r.title}${r.government ? ' [governo]' : ''}${r.lastVote ? ` (${r.lastVote.yes}–${r.lastVote.no})` : ''}${r.enacted.length ? ': ' + r.enacted.map((c) => `${c.name} ${sd(c.delta)}`).join('; ') : ''}`);
  }
  if (v.unity.length) L.push(`Unidade das bancadas (Rice): ${v.unity.filter((u) => u.votes >= 3).map((u) => `${u.short} ${u.rice.toFixed(2)}`).join(' · ')}`);
  if (full) {
    L.push('POLÍTICAS VIGENTES:');
    for (const p of v.policies) L.push(`  ${p.id.padEnd(26)} ${String(p.value).padStart(7)} ${p.unit.padEnd(10)} ${p.name}${p.constitutional ? ' [const.]' : ''}`);
  }
  return L.join('\n');
}

export function renderEconomy(v: EcoV, full = false): string {
  const m = v.macro, f = v.fiscal;
  const p = (x: number) => `${x.toFixed(1)}%`;
  const L: string[] = [];
  L.push(`══ Economia — ${v.countryId} ══ aprovação do governo ${(v.approval * 100).toFixed(0)}%`);
  L.push(`PIB US$ ${m.gdpUsdBn} bi · crescimento ${p(m.growth)} (potencial ${p(m.potentialGrowth)}, hiato ${p(m.outputGap)})`);
  L.push(`Inflação ${p(m.inflation)} (meta ${p(m.inflationTarget)}, expectativa ${p(m.expectedInflation)}) · juros ${p(m.policyRate)} · risco-país ${p(m.riskPremium)}`);
  L.push(`Desemprego ${p(m.unemployment)} · salário real ${m.realWageIndex.toFixed(2)} · Gini ${m.gini.toFixed(3)} · pobreza extrema ${p(m.poverty)}`);
  L.push(`Câmbio real ${m.exchangeRate.toFixed(2)} · saldo comercial ${p(m.tradeBalance)} · reservas ${m.reservesMonths} meses · dívida ${p(m.debtToGdp)} do PIB`);
  L.push('');
  L.push(`Contas (% do PIB): receita ${p(f.revenue)} · despesa ${p(f.spending)} · primário ${p(f.primary)} · juros ${p(f.interest)} · nominal ${p(f.nominalBalance)}`);
  L.push(`  regra fiscal pede primário de ${p(f.desiredPrimary)} (estabiliza a dívida: ${p(f.stabilizingPrimary)}) · execução ${(f.execution * 100).toFixed(0)}%`);
  if (f.budgetBill) L.push(`  LOA em tramitação: ${f.budgetBill.id} (${f.budgetBill.stage})`);
  L.push(`  Receitas: ${f.revenues.filter((r) => r.value > 0).map((r) => `${r.name} ${p(r.value)}`).join(' · ')}`);
  L.push(`  Despesas: ${f.functions.map((x) => `${x.name} ${p(x.value)}${x.supplement ? ` (+${p(x.supplement)})` : ''}`).join(' · ')}`);
  L.push('');
  L.push('Grupos de interesse (influência · lealdade):');
  for (const g of v.groups.slice(0, full ? 99 : 8)) {
    L.push(`  ${g.name.padEnd(26)} ${String(g.influence.toFixed(0)).padStart(3)} · ${signed(g.loyalty / 100)}${g.demand ? ` — quer ${g.demand}` : ''}${g.redLine ? ` ⚠ linha vermelha: ${g.redLine}` : ''}`);
  }
  L.push('');
  L.push('Pops (participação · satisfação):');
  for (const pop of v.pops.slice(0, full ? 99 : 8)) L.push(`  ${pop.name.padEnd(34)} ${p(pop.share).padStart(6)} · ${(pop.satisfaction * 100).toFixed(0)}%${pop.radicalization > 0.2 ? ' · radicalizando' : ''}`);
  if (full) {
    L.push('');
    L.push(`Ministérios: ${v.ministries.map((x) => `${x.name}: ${x.minister ? x.minister.name : '(vago)'}`).join(' · ')}`);
  }
  return L.join('\n');
}

export function renderCharacter(v: CharacterV): string {
  const L: string[] = [];
  L.push(`══ ${v.name} (${v.id}) · ${v.age} anos · ${v.seat ? v.seat.title : v.roleName} · ${v.countryId}${v.alive ? '' : ` · morto(a) em ${v.death?.date} (${v.death?.cause})`}`);
  L.push(`Atributos: ${Object.entries(v.attributes).map(([k, x]) => `${ATTR_PT[k] ?? k} ${x}`).join(' · ')}`);
  L.push(`Traços: ${v.traits.map((t) => t.name).join(', ') || '—'}${v.hiddenTraitsUnknown ? ` (+${v.hiddenTraitsUnknown} desconhecido(s))` : ''}`);
  L.push(`Saúde ${v.health} · Estresse ${v.stress} · Popularidade ${v.popularity} · Notoriedade ${v.notoriety} · Cred. internacional ${v.intlCredibility}`);
  if (v.spouse || v.children.length || v.parents.length) L.push(`Família: ${[v.spouse ? `cônjuge ${v.spouse.name}` : '', ...v.children.map((c) => `filho(a) ${c!.name}`), ...v.parents.map((p) => `pai/mãe ${p!.name}`)].filter(Boolean).join(', ')}`);
  if (v.relations.length) L.push(`Relações: ${v.relations.slice(0, 8).map((r) => `${r.person!.name} ${r.opinion > 0 ? '+' : ''}${Math.round(r.opinion)}`).join(' · ')}`);
  if (v.favors.length) L.push(`Favores: ${v.favors.map((f) => `${f.id} ${f.owedToMe ? 'a receber de' : 'deve a'} ${f.other?.name} (${f.weight})`).join(' · ')}`);
  L.push(`Carreira: ${v.career.map((c) => `${c.role} ${c.from}${c.to ? `–${c.to}` : '–'}`).join(' → ')}`);
  return L.join('\n');
}

export function renderEvents(world: WorldState, registry: Registry, countryId?: string, limit = 25): string {
  const ev = recentEvents(world, registry, { minSalience: 0.3, limit, ...(countryId ? { countryId } : {}) });
  return ev.map((e) => `  ${e.date}  ${e.countryId ?? '   '}  ${e.type}  ${JSON.stringify(e.data).slice(0, 110)}`).join('\n');
}

export const HELP = `Comandos:
  mesa                         mostra sua situação, agenda e cartões
  fazer <ação> [alvo...] [--delegar]
      ex.: fazer study oratory · fazer meet c123 · fazer declare_candidacy legislator
           fazer seek_office minister · fazer appoint BRA.minister.2 c55 · fazer dismiss BRA.minister.2
           fazer state_trip USA · fazer call_favor f12 · fazer change_track journalist
           fazer hire_chief_of_staff c77 · fazer press_response --delegar
           fazer join_party PT · fazer leave_party · fazer found_party Movimento Amanhã
           fazer negotiate_alliance PSB · fazer debate_prep · fazer campaign
  responder <cartão> <opção>   ex.: responder k3 accept
  ordem <tipo> <opção> [papéis]  ordem permanente, ex.: ordem invitation accept local_politician
  ordens · revogar <id>
  modo <cena|semana|mes|salto>  · pausas <cat,...>
  avancar (ou Enter)           anda até o próximo ponto de decisão
  pais <ISO3> · partidos [ISO3] · pessoa <id> · eventos [ISO3]
  congresso [ISO3] [tudo]       projetos, placar projetado, leis e políticas vigentes
  economia [ISO3] [tudo]        macro, contas públicas, grupos de interesse, Pops e ministérios
  Legislativo: fazer propose_bill <política> <delta> · fazer amend_bill <projeto> <política> <delta>
           fazer negotiate_vote <projeto> <pessoa> <verba|cargo|favor|pressao> [sim|nao]
           fazer bill_tactic <projeto> <adiar|desidratar|retirar|urgencia|orientar_sim|orientar_nao|liberar> [política]
  salvar · sair`;

export type Parsed =
  | { kind: 'commands'; commands: CommandInput[] }
  | { kind: 'advance' }
  | { kind: 'text'; text: string }
  | { kind: 'mode'; mode: TimeMode }
  | { kind: 'save' }
  | { kind: 'quit' }
  | { kind: 'error'; message: string };

const MODES: Record<string, TimeMode> = { cena: 'scene', semana: 'week', mes: 'month', 'mês': 'month', salto: 'leap', scene: 'scene', week: 'week', month: 'month', leap: 'leap' };

export function parseLine(line: string, world: WorldState, registry: Registry): Parsed {
  const parts = line.trim().split(/\s+/).filter(Boolean);
  const cmd = (parts[0] ?? '').toLowerCase();
  const args = parts.slice(1);
  switch (cmd) {
    case '': case 'avancar': case 'avançar': case 'a': return { kind: 'advance' };
    case 'sair': case 'quit': return { kind: 'quit' };
    case 'salvar': return { kind: 'save' };
    case 'ajuda': case 'help': case '?': return { kind: 'text', text: HELP };
    case 'mesa': {
      const d = playerDesk(world, registry);
      return d ? { kind: 'text', text: renderDesk(d, registry) } : { kind: 'error', message: 'sem personagem' };
    }
    case 'pais': case 'país': {
      const v = countryView(world, registry, (args[0] ?? '').toUpperCase());
      return v ? { kind: 'text', text: renderCountry(v) } : { kind: 'error', message: 'país desconhecido' };
    }
    case 'partidos': {
      const me = world.playerId ? world.characters[world.playerId] : undefined;
      const v = politicsView(world, registry, (args[0] ?? me?.countryId ?? '').toUpperCase());
      return v && v.parties.length ? { kind: 'text', text: renderPolitics(v) } : { kind: 'error', message: 'país sem partidos (ou desconhecido)' };
    }
    case 'pessoa': {
      const v = characterView(world, registry, args[0] ?? '');
      return v ? { kind: 'text', text: renderCharacter(v) } : { kind: 'error', message: 'pessoa desconhecida' };
    }
    case 'congresso': case 'leis': {
      const me = world.playerId ? world.characters[world.playerId] : undefined;
      const iso = args.find((a) => /^[A-Za-z]{3}$/.test(a) && a.toLowerCase() !== 'tudo')?.toUpperCase() ?? me?.countryId ?? '';
      const v = legislatureView(world, registry, iso);
      return v ? { kind: 'text', text: renderLegislature(v, args.includes('tudo')) } : { kind: 'error', message: 'país sem Legislativo (ou desconhecido)' };
    }
    case 'economia': case 'eco': {
      const me = world.playerId ? world.characters[world.playerId] : undefined;
      const iso = args.find((a) => /^[A-Za-z]{3}$/.test(a))?.toUpperCase() ?? me?.countryId ?? '';
      const v = economyView(world, registry, iso);
      return v ? { kind: 'text', text: renderEconomy(v, args.includes('tudo')) } : { kind: 'error', message: 'país desconhecido' };
    }
    case 'eventos': return { kind: 'text', text: renderEvents(world, registry, args[0]?.toUpperCase()) || '(nada relevante)' };
    case 'modo': {
      const m = MODES[(args[0] ?? '').toLowerCase()];
      return m ? { kind: 'mode', mode: m } : { kind: 'error', message: 'modos: cena, semana, mes, salto' };
    }
    case 'pausas': return { kind: 'commands', commands: [{ type: 'time.setAutoPause', categories: (args[0] ?? '').split(',').filter(Boolean) }] };
    case 'responder': {
      if (args.length < 2) return { kind: 'error', message: 'uso: responder <cartão> <opção>' };
      return { kind: 'commands', commands: [{ type: 'card.resolve', cardId: args[0]!, option: args[1]! }] };
    }
    case 'ordem': {
      if (args.length < 2) return { kind: 'error', message: 'uso: ordem <tipo> <opção> [papéis...]' };
      return { kind: 'commands', commands: [{ type: 'order.add', cardKind: args[0] as never, option: args[1]!, fromRoles: args.slice(2), sameCountryOnly: false }] };
    }
    case 'ordens': {
      const os = world.player?.standingOrders ?? [];
      return { kind: 'text', text: os.map((o) => `  ${o.id}: ${o.cardKind} → ${o.option}${o.fromRoles.length ? ` (de ${o.fromRoles.join(', ')})` : ''}`).join('\n') || '(nenhuma)' };
    }
    case 'revogar': return { kind: 'commands', commands: [{ type: 'order.remove', orderId: args[0] ?? '' }] };
    case 'fazer': {
      const delegate = args.includes('--delegar');
      const rest = args.filter((a) => a !== '--delegar');
      const actionId = rest[0];
      const def = actionId ? registry.agendaActions.get(actionId) : undefined;
      if (!def) return { kind: 'error', message: `ação desconhecida. Ações: ${[...registry.agendaActions.keys()].join(', ')}` };
      const a = rest.slice(1);
      const input: Record<string, unknown> = { type: 'agenda.do', actionId: def.id, delegate };
      switch (def.target) {
        case 'attribute': input.attribute = a[0]; break;
        case 'character': input.targetId = a[0]; break;
        case 'country': input.countryId = a[0]?.toUpperCase(); break;
        case 'favor': input.favorId = a[0]; break;
        case 'role': input.role = a[0]; break;
        case 'office':
          if (def.id === 'appoint') { input.seatId = a[0]; input.targetId = a[1]; } else if (def.id === 'dismiss') input.seatId = a[0]; else input.officeId = a[0];
          break;
        case 'policy': input.policyId = a[0]; input.delta = a[1] !== undefined ? Number(a[1].replace(',', '.')) : undefined; break;
        case 'bill':
          input.billId = a[0];
          if (def.id === 'amend_bill') { input.policyId = a[1]; input.delta = a[2] !== undefined ? Number(a[2].replace(',', '.')) : undefined; }
          if (def.id === 'negotiate_vote') {
            input.targetId = a[1]; input.offer = a[2];
            if (a[3]) input.stance = /^n/i.test(a[3]) ? 'no' : 'yes';
          }
          if (def.id === 'bill_tactic') { input.tactic = a[1]; input.policyId = a[2]; }
          break;
        case 'party': {
          const me = world.playerId ? world.characters[world.playerId] : undefined;
          const q = (a[0] ?? '').toLowerCase();
          const ids = me ? world.countries[me.countryId]?.partyIds ?? [] : [];
          input.partyId = ids.find((id) => id.toLowerCase() === q || world.parties[id]!.short.toLowerCase() === q || id.toLowerCase().endsWith(`.${q}`)) ?? a[0];
          break;
        }
        default: break;
      }
      if (def.id === 'found_party') input.name = a.join(' ') || undefined;
      for (const k of Object.keys(input)) if (input[k] === undefined) delete input[k];
      return { kind: 'commands', commands: [input as CommandInput] };
    }
    default: return { kind: 'error', message: `comando desconhecido: ${cmd} (digite ajuda)` };
  }
}
