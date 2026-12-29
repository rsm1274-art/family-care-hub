import { expect, it } from 'vitest';
import { fitWithin } from './photo';

it('scales large photos down and leaves small ones alone', () => {
  expect(fitWithin(4000, 3000)).toEqual({ width: 1280, height: 960 });
  expect(fitWithin(3000, 4000)).toEqual({ width: 960, height: 1280 });
  expect(fitWithin(640, 480)).toEqual({ width: 640, height: 480 });
});
