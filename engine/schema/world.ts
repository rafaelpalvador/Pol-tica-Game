import { z } from 'zod';
import { SlugId } from './common.ts';

export const WorldConfig = z.object({
  schemaVersion: z.literal(1),
  name: z.string(),
  description: z.string(),
  start: z.object({ year: z.number().int(), week: z.number().int().min(1).max(52) }).strict(),
  weeksPerYear: z.literal(52),
  defaultSeed: z.string().min(1),
  contentSeed: z.string().min(1),
}).strict();
export type WorldConfig = z.infer<typeof WorldConfig>;

export const Continent = z.enum(['africa', 'americas', 'asia', 'europe', 'oceania']);
export type Continent = z.infer<typeof Continent>;

export const RegionDef = z.object({
  continent: Continent,
  id: SlugId,
  name: z.string(),
  popGrowth: z.number().min(-0.05).max(0.06),
  potentialGrowth: z.number().min(-0.05).max(0.12),
  inflation: z.number().min(-0.05).max(5),
  debtToGdp: z.number().min(0).max(5),
  unemployment: z.number().min(0).max(0.6),
  gini: z.number().min(0.15).max(0.75),
  primaryBalance: z.number().min(-0.2).max(0.2),
}).strict();
export type RegionDef = z.infer<typeof RegionDef>;

export const RegionsFile = z.object({ regions: z.array(RegionDef).min(1) }).strict();

export const NormDef = z.object({ id: SlugId, name: z.string(), description: z.string() }).strict();
export const NormsFile = z.object({ norms: z.array(NormDef) }).strict();
export type NormDef = z.infer<typeof NormDef>;

export const StructuralTraitDef = z.object({ id: SlugId, description: z.string() }).strict();
export const StructuralTraitsFile = z.object({ structuralTraits: z.array(StructuralTraitDef) }).strict();

export const GoodDef = z.object({
  id: SlugId,
  name: z.string(),
  category: z.enum(['energy', 'agriculture', 'metals', 'industry', 'services']),
  unit: z.string(),
  basePrice: z.number().positive(),
  annualVolatility: z.number().min(0).max(2),
}).strict();
export const GoodsFile = z.object({ goods: z.array(GoodDef) }).strict();
export type GoodDef = z.infer<typeof GoodDef>;


