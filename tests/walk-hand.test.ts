import test from 'node:test';
import assert from 'node:assert/strict';
import { handOrientation } from '../src/edit/walk-hand.ts';
import { beside, rotateState } from '../src/edit/placement.ts';
import type { Resources } from '../src/resources.ts';
import type { State } from '../src/blueprint.ts';

const res = {
  json: (path: string) => ({
    variants: Object.fromEntries(
      (path.includes('axle')
        ? ['axis=x', 'axis=y', 'axis=z']
        : ['facing=north', 'facing=east', 'facing=south', 'facing=west']
      ).map((rule) => [rule, {}])
    ),
  }),
  displayState: (s: State) => s,
} as unknown as Resources;
test('a turn before placement keeps only orientation and does not change the support or a different form', () => {
  const hand = handOrientation();
  const s = { name: 'addon:button', properties: { facing: 'north', face: 'floor', powered: 'false' } };
  hand.fix(rotateState(res, s, false));
  const wall = { ...s, properties: { facing: 'south', face: 'wall', powered: 'true' } };
  assert.deepEqual(hand.resolve(wall).properties, { facing: 'east', face: 'wall', powered: 'true' });
  assert.equal(s.properties.facing, 'north');
  const other = { ...wall, name: 'addon:other' };
  assert.equal(hand.resolve(other), other);
  hand.fix(undefined);
  assert.equal(hand.resolve(wall), wall);
});
test('a vertical shaft can rotate both ways before placement, and returns to vertical', () => {
  const s = { name: 'addon:axle', properties: { axis: 'y' } };
  const x = rotateState(res, s, false)!;
  assert.equal(x.properties.axis, 'x');
  assert.deepEqual(rotateState(res, x, true), s);
  assert.equal(rotateState(res, s, true)?.properties.axis, 'z');
  assert.deepEqual(beside([1, -1, 2], 3), [1, 0, 2]);
  assert.deepEqual(beside([0, 0, 1], 0), [-1, 0, 1]);
});
