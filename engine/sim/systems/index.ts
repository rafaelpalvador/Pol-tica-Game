import type { SimSystem } from '../pipeline.ts';
import { bookkeepingSystem } from './bookkeeping.ts';
import { calendarSystem } from './calendar.ts';
import { commandsSystem } from './commands.ts';
import { demographySystem } from './demography.ts';
import { lagQueueSystem } from './lagQueue.ts';
import { provisionalMacroSystem } from './provisionalMacro.ts';

/** Sistemas do Módulo 1. Módulos seguintes acrescentam os seus aqui. */
export function defaultSystems(): SimSystem[] {
  return [
    commandsSystem,
    lagQueueSystem,
    provisionalMacroSystem,
    demographySystem,
    calendarSystem,
    bookkeepingSystem,
  ];
}

export { bookkeepingSystem, calendarSystem, commandsSystem, demographySystem, lagQueueSystem, provisionalMacroSystem };
