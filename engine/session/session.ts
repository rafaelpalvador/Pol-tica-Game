/**
 * Tempo flexível (SPEC §5.2): o motor sempre anda semana a semana; o que muda
 * é onde o jogador decide. Cena = várias decisões na mesma semana; Semana =
 * 1 turno; Mês = 4 turnos; Salto = até um evento de interesse. Pausa
 * automática por categoria de evento.
 *
 * A sessão não guarda estado de jogo: modo e pausas ficam em world.player
 * (mudados por comando), então o save captura tudo.
 */
import type { GameEvent, WorldState } from '../state/types.ts';
import type { Simulation, TurnReport } from '../sim/simulation.ts';
import type { TimeMode } from '../schema/player.ts';
import type { Registry } from '../data/registry.ts';

export type StopReason = 'cycle' | 'autopause' | 'scene' | 'leap_limit' | 'player_dead' | 'no_player';

export interface AdvanceResult {
  turnsRun: number;
  stop: StopReason;
  /** Evento que causou a pausa automática. */
  pauseEvent?: GameEvent;
  pauseCategory?: string;
  reports: TurnReport[];
}

export interface Scene { kind: string; title: string; startedTurn: number; steps: number }

/** O evento interessa ao jogador? (país dele, ele mesmo, família ou pessoas próximas) */
export function isRelevantToPlayer(world: WorldState, registry: Registry, e: GameEvent): boolean {
  const pid = world.playerId;
  if (!pid) return false;
  const me = world.characters[pid];
  if (!me) return false;
  if (e.type.startsWith('player.') || e.type.startsWith('card.') || e.type.startsWith('delegation.') || e.type === 'action.gaffe') return true;
  const who = typeof e.data.characterId === 'string' ? e.data.characterId : null;
  if (who === pid) return true;
  if (e.type === 'character.died' && who) {
    const close = me.spouseId === who || me.childrenIds.includes(who) || me.parentIds.includes(who) || Math.abs(me.relations[who]?.opinion ?? 0) >= 40;
    return close;
  }
  if (e.countryId !== me.countryId) return false;
  if (e.type === 'election.due') return true;
  // Projetos em que o jogador mexeu (propôs, emendou, negociou, orientou).
  if (e.type.startsWith('bill.') || e.type.startsWith('law.')) return e.data.player === true;
  if (e.type.startsWith('office.')) {
    const officeId = typeof e.data.officeId === 'string' ? e.data.officeId : '';
    if (['head_of_state', 'head_of_government', 'vice_president'].includes(officeId)) return true;
    if (e.type === 'office.vacancy_for_player') return true;
    // Cargos que o jogador provê ou disputa
    const p = world.player;
    if (p && (p.candidacies.some((c) => c.officeId === officeId) || p.bids.some((b) => b.officeId === officeId))) return true;
    return false;
  }
  void registry;
  return false;
}

export class GameSession {
  private scene: Scene | null = null;

  constructor(readonly sim: Simulation) {}

  get world(): WorldState { return this.sim.world; }
  get registry(): Registry { return this.sim.registry; }
  get mode(): TimeMode { return this.world.player?.timeMode ?? 'week'; }
  get activeScene(): Scene | null { return this.scene; }

  /** Muda o modo de tempo (vale a partir do próximo turno; o ciclo de agenda se ajusta no próximo ciclo). */
  setMode(mode: TimeMode): void {
    this.sim.enqueue({ type: 'time.setMode', mode });
    if (this.world.player) this.pendingMode = mode;
  }
  private pendingMode: TimeMode | null = null;

  startScene(kind: string, title: string): Scene {
    this.scene = { kind, title, startedTurn: this.world.turn, steps: 0 };
    return this.scene;
  }

  /** Uma decisão dentro da cena: o comando entra na fila do turno atual, sem o tempo andar. */
  sceneDecision(command: unknown): { ok: boolean; error?: string } {
    if (!this.scene) return { ok: false, error: 'nenhuma cena ativa' };
    const r = this.sim.enqueue(command);
    if (!r.ok) return { ok: false, error: r.error };
    this.scene.steps++;
    return { ok: true };
  }

  endScene(): void { this.scene = null; }

  /** Categoria de pausa automática que o evento dispara (se o jogador ligou). */
  pauseCategoryOf(e: GameEvent): string | null {
    const p = this.world.player;
    if (!p) return null;
    const map = this.registry.balance.player.time.autoPause;
    for (const cat of p.autoPause) if (map[cat]?.includes(e.type) && isRelevantToPlayer(this.world, this.registry, e)) return cat;
    return null;
  }

  /**
   * Avança até o próximo ponto de decisão: o fim do ciclo de agenda atual
   * (Semana = 1 turno, Mês = 4), ou um evento de interesse no Salto. Em Mês
   * e Salto a pausa automática interrompe antes.
   */
  advance(): AdvanceResult {
    const reports: TurnReport[] = [];
    if (this.scene) return { turnsRun: 0, stop: 'scene', reports };
    const mode = this.pendingMode ?? this.mode;
    this.pendingMode = null;
    const tb = this.registry.balance.player.time;
    if (!this.world.player) {
      reports.push(this.sim.step());
      return { turnsRun: 1, stop: 'no_player', reports };
    }
    const limit = mode === 'leap' ? tb.leapMaxWeeks : tb.cycleWeeks.month * 2;
    const startCycle = this.world.player.agenda.cycleStartTurn;
    for (let i = 0; i < limit; i++) {
      const r = this.sim.step();
      reports.push(r);
      const me = this.world.playerId ? this.world.characters[this.world.playerId] : undefined;
      if (!me?.alive) return { turnsRun: i + 1, stop: 'player_dead', reports };
      if (mode === 'month' || mode === 'leap') {
        for (const e of r.events) {
          const cat = this.pauseCategoryOf(e);
          if (cat) return { turnsRun: i + 1, stop: 'autopause', pauseEvent: e, pauseCategory: cat, reports };
        }
      }
      // Novo ciclo de agenda aberto = ponto de decisão (exceto no Salto).
      if (mode !== 'leap' && this.world.player!.agenda.cycleStartTurn !== startCycle) return { turnsRun: i + 1, stop: 'cycle', reports };
    }
    return { turnsRun: limit, stop: mode === 'leap' ? 'leap_limit' : 'cycle', reports };
  }
}
