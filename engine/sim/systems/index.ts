import type { SimSystem } from '../pipeline.ts';
import { bookkeepingSystem } from './bookkeeping.ts';
import { calendarSystem } from './calendar.ts';
import {
  favorMaintenanceSystem, graveyardSystem, lifeSystem, npcDecisionSystem, nurserySystem, successionSystem, zeitgeistSystem,
} from './characters.ts';
import { commandsSystem } from './commands.ts';
import { demographySystem } from './demography.ts';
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
    successionSystem,
    graveyardSystem,
    // núcleo — sempre por último
    bookkeepingSystem,
  ];
}

export { bookkeepingSystem, calendarSystem, commandsSystem, demographySystem, lagQueueSystem, provisionalMacroSystem };
