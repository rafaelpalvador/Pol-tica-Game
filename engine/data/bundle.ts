/**
 * Pacote de dados bruto: o motor não lê arquivos. Quem carrega (Node, navegador,
 * testes) monta este objeto e o motor valida e resolve tudo.
 */
export interface Sourced { source: string; data: unknown }

export interface RawDataBundle {
  world: Sourced;
  regions: Sourced;
  norms: Sourced;
  structuralTraits: Sourced;
  goods: Sourced;
  worldTable: Sourced;
  regimes: Sourced[];
  deepCountries: Sourced[];
  organizations: Sourced[];
  balance: { provisionalMacro: Sourced };
}

export interface DataIssue { source: string; path: string; message: string }

export class DataValidationError extends Error {
  readonly issues: DataIssue[];
  constructor(issues: DataIssue[]) {
    super(`Dados inválidos (${issues.length} problema(s)):\n` +
      issues.slice(0, 50).map((i) => `  - ${i.source}${i.path ? ` @ ${i.path}` : ''}: ${i.message}`).join('\n') +
      (issues.length > 50 ? `\n  ... e mais ${issues.length - 50}` : ''));
    this.name = 'DataValidationError';
    this.issues = issues;
  }
}
