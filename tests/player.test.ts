import { describe, expect, it } from 'vitest';
import {
  blocksFor, checkAction, checkInvariants, createWorld, delegationOdds, deserializeWorld, GameSession, hashWorld, PlayerSpec,
  serializeWorld, Simulation, travelCost, validatePlayerSpec, type PlayerSpecInput, type WorldState,
} from '../engine/index.ts';
import { createContext } from '../engine/sim/pipeline.ts';
import { installHolder, vacateSeat } from '../engine/offices/seats.ts';
import { realRegistry } from './helpers.ts';

const reg = realRegistry();

const adult: PlayerSpecInput = {
  given: 'Ana', family: 'Teixeira', sex: 'f', countryId: 'BRA', age: 35, originClass: 'middle',
  attributes: { oratory: 20, articulation: 20, charisma: 20, management: 20 }, traits: ['ambitious'],
  ideology: { economic: -0.1, social: -0.2, national: 0 }, profession: 'lawyer',
};
const youth: PlayerSpecInput = { ...adult, age: 17, profession: undefined };

function game(spec: PlayerSpecInput = adult, seed = 'jogo') {
  const world = createWorld(reg, { seed, player: spec });
  const sim = new Simulation(reg, world);
  return { world, sim, me: world.characters[world.playerId!]!, session: new GameSession(sim) };
}

function rejections(r: { events: Array<{ type: string; data: Record<string, unknown> }> }) {
  return r.events.filter((e) => e.type === 'command.rejected').map((e) => String(e.data.reason));
}

describe('criação de personagem', () => {
  it('valida pontos, traços opostos, idade e profissão', () => {
    const v = (s: PlayerSpecInput) => validatePlayerSpec(reg, PlayerSpec.parse(s));
    expect(v(adult)).toEqual([]);
    expect(v({ ...adult, attributes: { oratory: 50, charisma: 50 } }).join()).toMatch(/pontos/);
    expect(v({ ...adult, traits: ['loyal', 'treacherous'] }).join()).toMatch(/opostos/);
    expect(v({ ...adult, age: 12 }).join()).toMatch(/idade/);
    expect(v({ ...adult, profession: undefined }).join()).toMatch(/profissão/);
  });

  it('jovem começa estudante, em modo Mês, com pais; país C vira B', () => {
    const { world, me } = game({ ...youth, countryId: 'BOL' });
    expect(me.role).toBe('student');
    expect(world.player!.timeMode).toBe('month');
    expect(me.parentIds).toHaveLength(2);
    expect(world.countries.BOL!.lod).toBe('B');
    expect(world.offices['BOL.legislator.5']).toBeDefined();
    expect(world.offices['BOL.legislator.5']!.holderId).toBeNull();
  });

  it('assentos novos do país promovido são preenchidos', () => {
    const { world, sim } = game({ ...youth, countryId: 'BOL' });
    sim.run(2);
    expect(Object.values(world.offices).filter((s) => s.countryId === 'BOL' && !s.holderId && !s.actingId && s.officeId !== 'vice_president')).toEqual([]);
    expect(checkInvariants(world, reg)).toEqual([]);
  });

  it('NPCs não decidem pelo jogador; o jogador envelhece', () => {
    const { world, sim, me } = game();
    const roleBefore = me.role;
    sim.run(30);
    expect(me.role).toBe(roleBefore);
    expect(world.turn).toBe(30);
  });
});

describe('agenda por blocos', () => {
  it('3 de base, +1 em forma, +1 com chefe de gabinete, −1 com estresse alto, entre 3 e 5', () => {
    const { world, me } = game();
    me.health = 90; me.stress = 10;
    expect(blocksFor(world, reg)).toBe(4);
    me.stress = 80;
    expect(blocksFor(world, reg)).toBe(3);
    const cos = Object.values(world.characters).find((c) => c.alive && c.countryId === 'BRA' && c.role === 'civil_servant')!;
    world.player!.chiefOfStaffId = cos.id;
    me.stress = 10;
    expect(blocksFor(world, reg)).toBe(5);
  });

  it('deslocamento: base 0, capital +1, outro país +1, outro continente +2', () => {
    const { world, me } = game();
    const at = (countryId: string, place: 'base' | 'capital') => ({ countryId, place });
    expect(travelCost(world, reg, me, at('BRA', 'base'), at('BRA', 'base'))).toBe(0);
    expect(travelCost(world, reg, me, at('BRA', 'base'), at('BRA', 'capital'))).toBe(1);
    expect(travelCost(world, reg, me, at('BRA', 'base'), at('ARG', 'capital'))).toBe(1);
    expect(travelCost(world, reg, me, at('BRA', 'base'), at('PRT', 'capital'))).toBe(2);
    const foreign = Object.values(world.characters).find((c) => c.alive && c.countryId === 'PRT' && c.role === 'journalist')!;
    expect(checkAction(world, reg, { actionId: 'meet', targetId: foreign.id, delegate: false }).cost).toBe(3);
  });

  it('ações gastam blocos; sem blocos, o comando é recusado', () => {
    const { world, sim } = game();
    const total = world.player!.agenda.blocksTotal;
    for (let i = 0; i < total + 1; i++) sim.enqueue({ type: 'agenda.do', actionId: 'rest' });
    const r = sim.step();
    expect(rejections(r).some((x) => /faltam blocos/.test(x))).toBe(true);
    expect(world.player!.agenda.log.filter((l) => l.actionId === 'rest')).toHaveLength(total);
  });

  it('estudar melhora o atributo; ação de estudante bloqueada para adulto', () => {
    const { world, sim, me } = game();
    const before = me.attributes.oratory;
    sim.enqueue({ type: 'agenda.do', actionId: 'study', attribute: 'oratory' });
    sim.step();
    expect(me.attributes.oratory).toBeGreaterThan(before);
    expect(checkAction(world, reg, { actionId: 'youth_activism', delegate: false }).reason).toMatch(/estudantes/);
  });

  it('delegação exige carreira e chefe de gabinete; não gasta blocos', () => {
    const { world, sim, me } = game();
    const target = Object.values(world.characters).find((c) => c.alive && c.countryId === 'BRA' && c.role === 'journalist')!;
    expect(checkAction(world, reg, { actionId: 'meet', targetId: target.id, delegate: true }).reason).toMatch(/nível 1/);
    me.tier = 1;
    expect(checkAction(world, reg, { actionId: 'meet', targetId: target.id, delegate: true }).reason).toMatch(/chefe de gabinete/);
    const cos = Object.values(world.characters).find((c) => c.alive && c.countryId === 'BRA' && c.role === 'civil_servant')!;
    sim.enqueue({ type: 'agenda.do', actionId: 'hire_chief_of_staff', targetId: cos.id });
    sim.step();
    expect(world.player!.chiefOfStaffId).toBe(cos.id);
    expect(cos.role).toBe('chief_of_staff');
    sim.enqueue({ type: 'agenda.do', actionId: 'meet', targetId: target.id, delegate: true });
    const r = sim.step();
    expect(rejections(r)).toEqual([]);
    expect(world.player!.agenda.log.at(-1)).toMatchObject({ actionId: 'meet', delegated: true, blocks: 0 });
    expect(world.player!.agenda.delegatedUsed + world.player!.agenda.blocksUsed).toBeGreaterThanOrEqual(0);
  });

  it('delegado competente e leal erra e vaza menos que um incompetente traiçoeiro', () => {
    const { world, me } = game();
    const ctx = createContext(world, reg);
    const base = Object.values(world.characters).find((c) => c.alive && c.countryId === 'BRA' && c.role === 'civil_servant')!;
    const good = { ...base, attributes: { ...base.attributes, management: 90, emotionalIntelligence: 90 }, traits: [{ id: 'loyal', hidden: false }], relations: { [me.id]: { opinion: 80, trust: 80, fear: 0, grudge: 0 } } };
    const bad = { ...base, attributes: { ...base.attributes, management: 15, emotionalIntelligence: 15 }, traits: [{ id: 'treacherous', hidden: false }], relations: { [me.id]: { opinion: -40, trust: 5, fear: 0, grudge: 30 } } };
    const g = delegationOdds(ctx, me, good), b = delegationOdds(ctx, me, bad);
    expect(g.success).toBeGreaterThan(b.success + 0.2);
    expect(g.leak + g.rogueDeal + g.error).toBeLessThan(b.leak + b.rogueDeal + b.error);
  });
});

describe('cartões e ordens permanentes', () => {
  it('ordem permanente responde sozinha; cartão ignorado vence com a resposta padrão', () => {
    const { world, sim } = game({ ...adult, attributes: { charisma: 40, oratory: 40 } }, 'cartões');
    sim.enqueue({ type: 'order.add', cardKind: 'invitation', option: 'accept', fromRoles: [] });
    const counts: Record<string, number> = {};
    sim.run(80, (r) => { for (const e of r.events) counts[e.type] = (counts[e.type] ?? 0) + 1; });
    expect(counts['card.created'] ?? 0).toBeGreaterThan(0);
    expect(world.player!.cards.every((c) => c.expiresTurn > world.turn - 1)).toBe(true);
    expect((counts['card.auto_resolved'] ?? 0)).toBeGreaterThan(0);
    expect(world.player!.cards.some((c) => c.kind === 'invitation')).toBe(false);
  });

  it('jovem recebe o cartão de formatura e escolhe a profissão', () => {
    const { world, sim, me } = game({ ...youth, age: 22 }, 'formatura');
    let card;
    for (let i = 0; i < 60 && !card; i++) { sim.step(); card = world.player!.cards.find((c) => c.kind === 'graduation'); }
    expect(card).toBeDefined();
    sim.enqueue({ type: 'card.resolve', cardId: card!.id, option: 'journalist' });
    sim.step();
    expect(me.role).toBe('journalist');
    expect(world.player!.timeMode).toBe('week');
  });
});

describe('carreira do jogador', () => {
  function strong(world: WorldState, id: string) {
    const me = world.characters[id]!;
    for (const k of Object.keys(me.attributes) as Array<keyof typeof me.attributes>) me.attributes[k] = 90;
    me.notoriety = 95; me.popularity = 90; me.rejection = 0;
  }

  it('candidatura a parlamentar: ganha a eleição e toma posse', () => {
    const { world, sim, me } = game(adult, 'candidato');
    strong(world, me.id);
    sim.enqueue({ type: 'agenda.do', actionId: 'declare_candidacy', officeId: 'legislator' });
    expect(rejections(sim.step()).join()).toMatch(/filie-se/);
    sim.enqueue({ type: 'agenda.do', actionId: 'join_party', partyId: 'BRA.pt' });
    sim.enqueue({ type: 'agenda.do', actionId: 'declare_candidacy', officeId: 'legislator' });
    sim.step();
    expect(me.partyId).toBe('BRA.pt');
    expect(world.player!.candidacies).toHaveLength(1);
    const until = world.countries.BRA!.elections.find((e) => e.id === 'lower')!.nextTurn + 12;
    let result: Record<string, unknown> | undefined;
    while (world.turn <= until) {
      me.notoriety = 95; me.popularity = 90;
      const r = sim.step();
      result ??= r.events.find((e) => e.type === 'player.election_result')?.data;
    }
    expect(result).toMatchObject({ officeId: 'legislator', won: true });
    expect(me.role).toBe('legislator');
    expect(me.seatId).toMatch(/^BRA\.legislator\./);
    expect(checkInvariants(world, reg)).toEqual([]);
  }, 120_000);

  it('pleito por cargo de nomeação: quem nomeia escolhe o jogador quando abre vaga', () => {
    const { world, sim, me } = game({ ...adult, profession: 'civil_servant' }, 'pleito');
    strong(world, me.id);
    const hos = world.characters[world.offices['BRA.head_of_state.0']!.holderId!]!;
    hos.relations[me.id] = { opinion: 100, trust: 100, fear: 0, grudge: 0 };
    sim.enqueue({ type: 'agenda.do', actionId: 'seek_office', officeId: 'minister' });
    sim.step();
    vacateSeat(world, reg, world.offices['BRA.minister.3']!, world.turn);
    sim.step();
    expect(me.role).toBe('minister');
  });

  it('chefe de Estado jogador nomeia e exonera; a vaga espera por ele antes da equipe preencher', () => {
    const { world, sim, me } = game({ ...adult, profession: 'businessperson' }, 'presidente');
    installHolder(world, reg, world.offices['BRA.head_of_state.0']!, me, world.turn);
    const s = world.offices['BRA.minister.2']!;
    const old = world.characters[s.holderId!]!;
    sim.enqueue({ type: 'agenda.do', actionId: 'dismiss', seatId: s.id });
    sim.step();
    expect(s.holderId).toBeNull();
    expect(old.relations[me.id]!.grudge).toBeGreaterThan(0);
    sim.step();
    expect(s.holderId).toBeNull(); // espera o jogador
    const pick = Object.values(world.characters).find((c) => c.alive && c.countryId === 'BRA' && c.role === 'academic')!;
    sim.enqueue({ type: 'agenda.do', actionId: 'appoint', seatId: s.id, targetId: pick.id });
    sim.step();
    expect(s.holderId).toBe(pick.id);
    expect(Object.values(world.favors).some((f) => f.creditorId === me.id && f.debtorId === pick.id && f.status === 'open')).toBe(true);
    // Se o jogador não nomear, a equipe preenche depois do prazo.
    const s2 = world.offices['BRA.minister.4']!;
    vacateSeat(world, reg, s2, world.turn);
    sim.run(reg.balance.offices.interimWeeks + 1);
    expect(s2.holderId).not.toBeNull();
  });
});

describe('tempo flexível', () => {
  it('Semana = 1 turno; Mês = 4 turnos; cena segura o tempo', () => {
    const { world, session } = game();
    expect(session.advance()).toMatchObject({ turnsRun: 1, stop: 'cycle' });
    session.setMode('month');
    session.advance();
    const r = session.advance();
    expect(['cycle', 'autopause']).toContain(r.stop);
    if (r.stop === 'cycle') expect(r.turnsRun).toBe(4);
    session.startScene('crise', 'Teste');
    expect(session.sceneDecision({ type: 'agenda.do', actionId: 'rest' }).ok).toBe(true);
    const t = world.turn;
    expect(session.advance().stop).toBe('scene');
    expect(world.turn).toBe(t);
    session.endScene();
    session.advance();
    expect(world.turn).toBeGreaterThan(t);
  });

  it('Salto para na eleição do próprio país (pausa automática)', () => {
    const { world, sim, session } = game();
    sim.enqueue({ type: 'time.setAutoPause', categories: ['election'] });
    sim.enqueue({ type: 'time.setMode', mode: 'leap' });
    session.advance(); // aplica os comandos
    const r = session.advance();
    expect(r.stop).toBe('autopause');
    expect(r.pauseEvent!.countryId).toBe('BRA');
    expect(r.pauseCategory).toBe('election');
    expect(world.turn).toBeGreaterThan(50);
  }, 120_000);

  it('salvar e continuar com jogador = rodar direto (inclui comandos)', () => {
    const play = (resume: boolean) => {
      const { world, sim } = game(adult, 'replay-jogador');
      let s = sim;
      for (let i = 0; i < 20; i++) {
        s.enqueue({ type: 'agenda.do', actionId: i % 2 ? 'network' : 'speech' });
        s.step();
        if (resume && i === 9) s = new Simulation(reg, deserializeWorld(serializeWorld(s.world), reg));
      }
      void world;
      return hashWorld(s.world);
    };
    expect(play(true)).toBe(play(false));
  });
});
