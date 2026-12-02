import { describe, expect, it } from 'vitest';
import {
  checkInvariants, countryView, createWorld, deserializeWorld, hashWorld, playerDesk, politicsView, serializeWorld, Simulation,
  type GameEvent, type PlayerSpecInput, type WorldState,
} from '../engine/index.ts';
import { realRegistry } from './helpers.ts';

const reg = realRegistry();

/** Um mundo de 5 anos e meio compartilhado pelos testes de leitura (todos os ciclos passam). */
const five = (() => {
  const w = createWorld(reg, { seed: 'urnas' });
  const sim = new Simulation(reg, w);
  const events: GameEvent[] = [];
  const campaignsSeen = new Map<string, number>();
  for (let t = 0; t < 290; t++) {
    const r = sim.step();
    for (const e of r.events) if (/^(election|campaign|party)\./.test(e.type)) events.push(e);
    for (const [id, st] of Object.entries(w.countries)) for (const c of st.campaigns) campaignsSeen.set(`${id}|${c.cycle}|${c.electionTurn}`, c.startTurn);
  }
  return { w, sim, events, campaignsSeen };
})();

describe('eleições de verdade (M4)', () => {
  it('invariantes valem e todos os países com partidos têm câmara e governo coerentes', () => {
    const { w } = five;
    expect(checkInvariants(w, reg)).toEqual([]);
    for (const def of reg.countries) {
      const st = w.countries[def.id]!;
      if (!st.partyIds.length) continue;
      const lower = st.chambers.lower!;
      expect(Object.values(lower.seats).reduce((a, x) => a + x, 0), def.id).toBe(lower.total);
      expect(lower.total, def.id).toBeGreaterThanOrEqual(def.legislature.lower.seats);
      expect(st.government.partyIds.length, def.id).toBeGreaterThan(0);
      for (const pid of st.government.partyIds) expect(st.partyIds, def.id).toContain(pid);
    }
  });

  it('cada sistema eleitoral produziu resultados plausíveis', () => {
    const { w } = five;
    const last = (id: string, cycle: string) => w.countries[id]!.results.filter((r) => r.cycle === cycle).at(-1);
    // EUA: colégio eleitoral com 538 delegados, vence quem tem 270+ (ou a Câmara decide).
    const us = last('USA', 'executive')!;
    expect(us.system).toBe('electoral_college');
    expect(us.winnerId).not.toBeNull();
    // Reino Unido: distrital — desproporção entre votos e cadeiras é a regra.
    const gb = last('GBR', 'lower')!;
    expect(gb.seats).not.toBeNull();
    expect(Object.values(gb.seats!).reduce((a, x) => a + x, 0)).toBe(reg.countryById.get('GBR')!.legislature.lower.seats);
    // Alemanha: MMP com cláusula de 5% — quem passa da barreira tem cadeiras proporcionais.
    const de = last('DEU', 'lower')!;
    for (const [pid, share] of Object.entries(de.shares)) if (share >= 0.06) expect(de.seats![pid] ?? 0, pid).toBeGreaterThan(0);
    // França: dois turnos para presidente.
    const fr = last('FRA', 'executive');
    if (fr) expect(fr.rounds).toBeGreaterThanOrEqual(1);
    // Brasil: comparecimento em faixa plausível.
    const br = last('BRA', 'lower')!;
    expect(br.turnout).toBeGreaterThan(0.4);
    expect(br.turnout).toBeLessThan(0.95);
  });

  it('parlamentarismo: governo é coalizão majoritária ou minoria do maior partido', () => {
    const { w } = five;
    for (const id of ['DEU', 'GBR', 'JPN', 'IND']) {
      const st = w.countries[id]!;
      const lower = st.chambers.lower!;
      const govSeats = st.government.partyIds.reduce((a, p) => a + (lower.seats[p] ?? 0), 0);
      if (st.government.majority) expect(govSeats, id).toBeGreaterThan(lower.total / 2);
      // Partido isolado (cordão sanitário) só governa se for o maior.
      for (const pid of st.government.partyIds) {
        if (!w.parties[pid]!.isolated) continue;
        const biggest = Object.entries(lower.seats).sort((a, b) => b[1] - a[1])[0]![0];
        expect(pid).toBe(biggest);
      }
    }
  });

  it('campanhas começam semanas antes, têm debates e terminam na eleição', () => {
    const { w, events, campaignsSeen } = five;
    const weeks = reg.balance.elections.campaign.weeks;
    expect(campaignsSeen.size).toBeGreaterThan(50);
    for (const [k, start] of campaignsSeen) {
      const electionTurn = Number(k.split('|')[2]);
      expect(electionTurn - start, k).toBeLessThanOrEqual(weeks);
    }
    for (const st of Object.values(w.countries)) for (const c of st.campaigns) expect(c.electionTurn).toBeGreaterThanOrEqual(w.turn);
    const types = new Set(events.map((e) => e.type));
    for (const t of ['campaign.started', 'campaign.debate', 'election.result', 'election.government_formed']) expect(types, t).toContain(t);
  });

  it('pesquisas: margem de erro 95% coerente com a amostra; nada em autocracias fechadas', () => {
    const { w } = five;
    let n = 0;
    for (const st of Object.values(w.countries)) {
      for (const p of st.polls) {
        n++;
        expect(p.margin).toBeCloseTo(1.96 * Math.sqrt(0.25 / p.sample), 3);
        const sum = Object.values(p.shares).reduce((a, x) => a + x, 0);
        expect(sum).toBeGreaterThan(0.97);
        expect(sum).toBeLessThan(1.03);
      }
    }
    expect(n).toBeGreaterThan(100);
    expect(w.countries.PRK?.polls ?? []).toEqual([]);
  });

  it('visões: politicsView e countryView expõem câmaras, governo, pesquisas e resultados', () => {
    const { w } = five;
    const v = politicsView(w, reg, 'BRA')!;
    expect(v.parties.length).toBeGreaterThan(5);
    expect(v.chambers.lower!.seats.reduce((a, x) => a + x.seats, 0)).toBe(v.chambers.lower!.total);
    expect(v.results.length).toBeGreaterThan(0);
    expect(countryView(w, reg, 'USA')!.politics!.chambers.upper).not.toBeNull();
  });

  it('determinismo: salvar e retomar no meio de uma campanha dá o mesmo mundo', () => {
    const a = new Simulation(reg, createWorld(reg, { seed: 'retoma' }));
    a.run(40);
    const mid = deserializeWorld(serializeWorld(a.world), reg);
    const b = new Simulation(reg, mid);
    a.run(30); b.run(30);
    expect(hashWorld(b.world)).toBe(hashWorld(a.world));
  });
});

describe('jogador e partidos', () => {
  const spec: PlayerSpecInput = {
    given: 'Lia', family: 'Moraes', sex: 'f', countryId: 'BRA', age: 45, originClass: 'upper',
    attributes: { oratory: 20, articulation: 20, charisma: 20, management: 20 }, traits: ['ambitious'],
    ideology: { economic: 0.1, social: -0.3, national: -0.2 }, profession: 'businessperson',
  };
  function game(seed: string) {
    const world = createWorld(reg, { seed, player: spec });
    const sim = new Simulation(reg, world);
    return { world, sim, me: world.characters[world.playerId!]! };
  }
  const rejected = (r: { events: GameEvent[] }) => r.events.filter((e) => e.type === 'command.rejected').map((e) => String(e.data.reason)).join(' | ');

  it('filiar, trocar de legenda e desfiliar', () => {
    const { world, sim, me } = game('filia');
    sim.enqueue({ type: 'agenda.do', actionId: 'join_party', partyId: 'BRA.mdb' });
    sim.step();
    expect(me.partyId).toBe('BRA.mdb');
    const pop = me.popularity;
    sim.enqueue({ type: 'agenda.do', actionId: 'join_party', partyId: 'BRA.psd' });
    sim.step();
    expect(me.partyId).toBe('BRA.psd');
    expect(me.popularity).toBeLessThanOrEqual(pop);
    sim.enqueue({ type: 'agenda.do', actionId: 'join_party', partyId: 'USA.dem' });
    expect(rejected(sim.step())).toMatch(/seu país/);
    sim.enqueue({ type: 'agenda.do', actionId: 'leave_party' });
    sim.step();
    expect(me.partyId).toBeNull();
    expect(playerDesk(world, reg)!.party).toBeNull();
  });

  it('fundar partido exige notoriedade e dinheiro; o fundador lidera', () => {
    const { world, sim, me } = game('funda');
    me.notoriety = 10;
    sim.enqueue({ type: 'agenda.do', actionId: 'found_party', name: 'Movimento Amanhã' });
    expect(rejected(sim.step())).toMatch(/notoriedade|nível/);
    me.notoriety = 60; me.wealth = 5000; me.tier = Math.max(me.tier, 1);
    sim.enqueue({ type: 'agenda.do', actionId: 'found_party', name: 'Movimento Amanhã' });
    const r = sim.step();
    expect(rejected(r)).toBe('');
    const p = world.parties[me.partyId!]!;
    expect(p.name).toBe('Movimento Amanhã');
    expect(p.short).toBe('MA');
    expect(p.leaderId).toBe(me.id);
    expect(world.countries.BRA!.partyIds).toContain(p.id);
    expect(r.events.some((e) => e.type === 'party.founded')).toBe(true);
    // O partido entra nas pesquisas e na eleição seguinte sem quebrar nada.
    sim.run(120);
    expect(checkInvariants(world, reg)).toEqual([]);
  });

  it('candidato ao Executivo: preparar debate, negociar aliança e fazer campanha', () => {
    const { world, sim, me } = game('chapa');
    for (const k of Object.keys(me.attributes) as Array<keyof typeof me.attributes>) me.attributes[k] = 90;
    me.notoriety = 95; me.popularity = 80; me.rejection = 0;
    sim.enqueue({ type: 'agenda.do', actionId: 'join_party', partyId: 'BRA.psd' });
    sim.step();
    world.parties['BRA.psd']!.leaderId = me.id;
    sim.enqueue({ type: 'agenda.do', actionId: 'debate_prep' });
    expect(rejected(sim.step())).toMatch(/campanha/);
    sim.enqueue({ type: 'agenda.do', actionId: 'declare_candidacy', officeId: 'head_of_state' });
    sim.step();
    expect(world.player!.candidacies.map((c) => c.officeId)).toContain('head_of_state');
    // Avança até a campanha presidencial começar.
    const exec = world.countries.BRA!.elections.find((e) => e.id === 'executive')!;
    while (world.turn < exec.nextTurn - 10) sim.step();
    const camp = world.countries.BRA!.campaigns.find((c) => c.cycle === 'executive')!;
    expect(camp.nominees['BRA.psd']).toBe(me.id);
    const desk = playerDesk(world, reg)!;
    expect(desk.myCampaign).not.toBeNull();
    expect(desk.myCampaign!.rivals.length).toBeGreaterThan(0);
    sim.enqueue({ type: 'agenda.do', actionId: 'debate_prep' });
    sim.step();
    expect(camp.playerDebateStance).not.toBeNull();
    const before = camp.momentum['BRA.psd'] ?? 0;
    sim.enqueue({ type: 'agenda.do', actionId: 'campaign' });
    sim.step();
    expect(camp.momentum['BRA.psd'] ?? 0).toBeGreaterThan(before);
    // Pede apoio ao menor partido com candidato (várias tentativas: pode recusar).
    const target = Object.keys(camp.nominees).filter((p) => p !== 'BRA.psd').sort((a, b) => world.parties[a]!.lastShare - world.parties[b]!.lastShare)[0]!;
    for (let i = 0; i < 6 && !camp.alliances[target] && camp.nominees[target]; i++) {
      sim.enqueue({ type: 'agenda.do', actionId: 'negotiate_alliance', partyId: target });
      sim.step();
    }
    if (camp.alliances[target]) {
      expect(camp.alliances[target]).toBe('BRA.psd');
      expect(Object.values(world.favors).some((f) => f.debtorId === me.id && f.weight === 'large' && f.origin.type === 'aliança eleitoral')).toBe(true);
    }
    // Vai até a eleição: sai resultado para o jogador.
    let result: Record<string, unknown> | undefined;
    while (world.turn <= exec.nextTurn + 1 && !result) result = sim.step().events.find((e) => e.type === 'player.election_result')?.data;
    expect(result).toMatchObject({ officeId: 'head_of_state' });
    expect(checkInvariants(world, reg)).toEqual([]);
  }, 120_000);
});

void ({} as WorldState);
