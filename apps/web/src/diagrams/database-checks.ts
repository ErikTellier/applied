// A Database page's design checks as its settings keep them (docs/specs/database-design-checks.md,
// item 21): the checks' rule ids and names, the naming conventions, read with their defaults. Kept
// apart from the side panel (loaded on demand) so the page reads its checks without loading it.
import type { PageSettings } from '../api/notebook.js';

/** The design checks, by rule id, as the Checks view and the menus name them (items 6 to 19). */
export const DESIGN_CHECKS: readonly { rule: string; name: string }[] = [
  { rule: 'fk-index', name: 'Foreign keys without an index' },
  { rule: 'naming', name: 'Naming' },
  { rule: 'reserved-word', name: 'Reserved words' },
  { rule: 'quoted-name', name: 'Names to be quoted' },
  { rule: 'name-length', name: 'Names too long' },
  { rule: 'fk-cycle', name: 'Foreign-key cycles' },
  { rule: 'type-size', name: 'Sizes that differ' },
  { rule: 'one-to-one-key', name: 'One to one without a unique key' },
  { rule: 'unique-many', name: 'Unique keys in many to one' },
  { rule: 'same-relation', name: 'Relations made twice' },
  { rule: 'set-null', name: 'Set null on a not-null key' },
  { rule: 'set-default', name: 'Set default without a default' },
  { rule: 'lone-table', name: 'Lone tables' },
  { rule: 'unused-enum', name: 'Unused enums' },
];

/** How names are written, for tables or for columns. */
export type CaseSetting = 'consistent' | 'snake_case' | 'camelCase' | 'PascalCase' | 'off';

/**
 * PageChecks
 *
 * Usage:  a Database page's design checks (item 21): the checks turned off, and the naming
 * conventions.
 */
export interface PageChecks {
  off: string[];
  naming: {
    tables: CaseSetting;
    columns: CaseSetting;
    number: 'any' | 'singular' | 'plural';
    fkSuffix: boolean;
  };
}

const CASES: readonly string[] = ['consistent', 'snake_case', 'camelCase', 'PascalCase', 'off'];

/**
 * checksOf
 *
 * Args:    settings: a page's settings
 * Returns: its checks, each missing or unknown value its default (Consistent, Any, no suffix)
 */
export function checksOf(settings: PageSettings | undefined): PageChecks {
  const checks = settings?.['checks'] as Record<string, unknown> | undefined;
  const naming = (checks?.['naming'] ?? {}) as Record<string, unknown>;
  const caseOf = (value: unknown): CaseSetting =>
    typeof value === 'string' && CASES.includes(value) ? (value as CaseSetting) : 'consistent';
  const number = naming['number'];
  const off = checks?.['off'];

  return {
    off: Array.isArray(off)
      ? off.filter(
          (rule): rule is string =>
            typeof rule === 'string' && DESIGN_CHECKS.some((check) => check.rule === rule),
        )
      : [],
    naming: {
      tables: caseOf(naming['tables']),
      columns: caseOf(naming['columns']),
      number: number === 'singular' || number === 'plural' ? number : 'any',
      fkSuffix: naming['fkSuffix'] === true,
    },
  };
}

/**
 * isDesignRule
 *
 * Args:    rule: a problem's rule id
 * Returns: whether it is a design check, one the page can turn off
 */
export function isDesignRule(rule: string | undefined): boolean {
  return DESIGN_CHECKS.some((check) => check.rule === rule);
}

/**
 * checkName
 *
 * Args:    rule: a problem's rule id
 * Returns: its name as the Checks list it, the id itself for a rule it does not list
 */
export function checkName(rule: string): string {
  return DESIGN_CHECKS.find((check) => check.rule === rule)?.name ?? rule;
}
