import { visibleControl } from './spotlight.ts';

const product = (topic: string) => (topic === 'recipe' ? 'minecraft:lever' : 'create:iron_sheet');

// The lever lesson changes how to supply the handle. Stone is a separate
// ingredient, and the chosen stick recipe can list different kinds of wood.
export const handleMaterial = '.rt-sum > [data-input-kind]:not([data-input-key="minecraft:cobblestone"])';

export function recipeTarget(topic: string) {
  return '#recipe-book .rb-recipe-row[data-item-id="' + product(topic) + '"] .rb-open-recipe';
}

export function recipeTreeTarget(topic: string, opened = false) {
  const scope = opened ? '.rt-amount' : '#recipe-book button';
  const route =
    topic === 'recipe' ? '[data-ingredients~="minecraft:stick"]' : '[data-recipe-type="create:pressing"]';
  return scope + '[data-product="' + product(topic) + '"]' + route;
}

export function searchReady(field: string, result: string) {
  const input = visibleControl(field) as HTMLInputElement | undefined;
  if (!input?.value.trim()) return false;
  const row = visibleControl(result);
  return !!row && !row.closest('[inert],[aria-busy=true]');
}
