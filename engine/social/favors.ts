/**
 * Livro de Favores (SPEC §8): a moeda real da política. Funções puras sobre o
 * estado; quem decide pagar ou não é a IA do devedor (engine/npc).
 */
import type { Registry } from '../data/registry.ts';
import type { FavorWeight } from '../schema/characters.ts';
import type { Character, Favor, WorldState } from '../state/types.ts';
import { getCharacter, traitMultiplier } from './characters.ts';
import { adjustRelation } from './relations.ts';

export interface CreateFavorInput {
  creditorId: string;
  debtorId: string;
  weight: FavorWeight;
  origin: { type: string; description: string };
  visibility?: Favor['visibility'];
  transferable?: boolean;
}

export function createFavor(world: WorldState, registry: Registry, turn: number, input: CreateFavorInput): Favor {
  if (input.creditorId === input.debtorId) throw new Error('credor e devedor são a mesma pessoa');
  const creditor = getCharacter(world, input.creditorId), debtor = getCharacter(world, input.debtorId);
  if (!creditor?.alive || !debtor?.alive) throw new Error('favor entre personagens inexistentes ou mortos');
  const favor: Favor = {
    id: `f${world.nextFavorSeq++}`,
    creditorId: input.creditorId,
    debtorId: input.debtorId,
    weight: input.weight,
    origin: input.origin,
    visibility: input.visibility ?? 'discreet',
    transferable: input.transferable ?? true,
    status: 'open',
    createdTurn: turn,
    resolvedTurn: null,
    transfers: 0,
  };
  world.favors[favor.id] = favor;
  adjustRelation(registry, debtor, creditor.id, { opinion: registry.balance.favors.createOpinionBonus, trust: 2 });
  return favor;
}

/** Peso efetivo hoje (decai com meia-vida por tamanho do favor). 0 se não estiver aberto. */
export function effectiveWeight(registry: Registry, favor: Favor, turn: number): number {
  if (favor.status !== 'open') return 0;
  const w = registry.balance.favors.weights[favor.weight];
  return w.value * Math.pow(0.5, Math.max(0, turn - favor.createdTurn) / w.halfLifeWeeks);
}

export function isExpired(registry: Registry, favor: Favor, turn: number): boolean {
  const w = registry.balance.favors.weights[favor.weight];
  return favor.status === 'open' && effectiveWeight(registry, favor, turn) < registry.balance.favors.expireFraction * w.value;
}

export function openFavorsOwedTo(world: WorldState, creditorId: string): Favor[] {
  return Object.values(world.favors).filter((f) => f.status === 'open' && f.creditorId === creditorId);
}

export function openFavorsOwedBy(world: WorldState, debtorId: string): Favor[] {
  return Object.values(world.favors).filter((f) => f.status === 'open' && f.debtorId === debtorId);
}

export type CallOutcome = { paid: true; value: number } | { paid: false; value: number };

/** Liquida a cobrança: aplica reputação e relações. A decisão vem de fora. */
export function settleFavorCall(world: WorldState, registry: Registry, favor: Favor, turn: number, paid: boolean): CallOutcome {
  if (favor.status !== 'open') throw new Error(`favor ${favor.id} não está aberto`);
  const fb = registry.balance.favors;
  const value = effectiveWeight(registry, favor, turn);
  const creditor = getCharacter(world, favor.creditorId)!, debtor = getCharacter(world, favor.debtorId)!;
  favor.status = paid ? 'paid' : 'refused';
  favor.resolvedTurn = turn;
  if (paid) {
    adjustRelation(registry, creditor, debtor.id, { opinion: fb.payOpinionBonus, trust: 5 });
  } else {
    debtor.reneged += fb.refusalReputation;
    adjustRelation(registry, creditor, debtor.id, {
      opinion: -fb.refusalGrudge, trust: -15, grudge: fb.refusalGrudge * traitMultiplier(registry, creditor, 'grudgeMultiplier'),
    });
  }
  return { paid, value };
}

/** Repassa o favor a outro credor (SPEC §8): o devedor pode se ressentir. */
export function transferFavor(world: WorldState, registry: Registry, favor: Favor, newCreditorId: string): void {
  if (favor.status !== 'open') throw new Error(`favor ${favor.id} não está aberto`);
  if (!favor.transferable) throw new Error(`favor ${favor.id} não é transferível`);
  if (newCreditorId === favor.debtorId) throw new Error('não se repassa um favor ao próprio devedor');
  const nc = getCharacter(world, newCreditorId), debtor = getCharacter(world, favor.debtorId);
  if (!nc?.alive || !debtor) throw new Error('novo credor inválido');
  adjustRelation(registry, debtor, favor.creditorId, { grudge: registry.balance.favors.transferGrudge, opinion: -registry.balance.favors.transferGrudge });
  favor.creditorId = newCreditorId;
  favor.transfers += 1;
}

/** Morte anula as dívidas da pessoa (a favor dela ou contra ela). */
export function voidFavorsOf(world: WorldState, characterId: string, turn: number): number {
  let n = 0;
  for (const f of Object.values(world.favors)) {
    if (f.status === 'open' && (f.creditorId === characterId || f.debtorId === characterId)) {
      f.status = 'void'; f.resolvedTurn = turn; n++;
    }
  }
  return n;
}

/**
 * Capital político (SPEC §6.2): INDICADOR derivado, não moeda gasta.
 * Σ favores a receber (peso efetivo) + popularidade + cargo + notoriedade.
 */
export function politicalCapital(world: WorldState, registry: Registry, c: Character, turn: number): number {
  const pc = registry.balance.favors.politicalCapital;
  let favors = 0;
  for (const f of openFavorsOwedTo(world, c.id)) favors += effectiveWeight(registry, f, turn);
  return favors * pc.favorWeight + c.popularity * pc.popularityWeight + c.tier * pc.tierWeight + c.notoriety * pc.notorietyWeight;
}
