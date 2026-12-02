import type { SimSystem } from '../pipeline.ts';
import { bookkeepingSystem } from './bookkeeping.ts';
import { calendarSystem } from './calendar.ts';
import {
  favorMaintenanceSystem, graveyardSystem, lifeSystem, npcDecisionSystem, nurserySystem, zeitgeistSystem,
} from './characters.ts';
import { commandsSystem } from './commands.ts';
import { officePerformanceSystem, officeSystem } from '../../offices/system.ts';
import { playerCardsSystem, playerCycleSystem } from '../../player/cards.ts';
import { demographySystem } from './demography.ts';
import { campaignSystem } from '../../elections/campaign.ts';
import { partyLifeSystem } from '../../elections/parties.ts';
import { legislatureSystem } from '../../legislature/bills.ts';
import { lagQueueSystem } from './lagQueue.ts';
import { provisionalMacroSystem } from './provisionalMacro.ts';

/** Sistemas registrados, por módulo. A ordem de execução vem da fase (SPEC §5.3). */
export function defaultSystems(): SimSystem[] {
  return [
    // M1 — núcleo
    commandsSystem,
    lagQueueSystem,
    provisionalMacroSystem,
    demographySystem,
    calendarSystem,
    // M2 — personagens, vida e favores
    npcDecisionSystem,
    zeitgeistSystem,
    nurserySystem,
    favorMaintenanceSystem,
    lifeSystem,
    graveyardSystem,
    // M4 — campanha e pesquisas (antes dos cargos: a eleição do turno usa o embalo)
    campaignSystem,
    // M5 — Legislativo (fase 3, instituições)
    legislatureSystem,
    // M3 — cargos, carreira e jogador
    officeSystem,
    officePerformanceSystem,
    playerCardsSystem,
    playerCycleSystem,
    // M4 — vida partidária
    partyLifeSystem,
    // núcleo — sempre por último
    bookkeepingSystem,
  ];
}

export { bookkeepingSystem, calendarSystem, commandsSystem, demographySystem, lagQueueSystem, provisionalMacroSystem };
