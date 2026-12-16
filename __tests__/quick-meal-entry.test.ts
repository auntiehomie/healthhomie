import { expect, jest, test } from '@jest/globals';
import { findQuickFoods } from '../lib/domain/quickMealEntry';
import type { FoodItem } from '../types/healthhomie';

test('exact saved-food match avoids network and barcode uses existing lookup', async () => {
  const food = { id: 'banana', name: 'Banana' } as FoodItem;
  const search = jest.fn(async () => [food]);
  const barcode = jest.fn(async (_code: string) => food);
  expect(await findQuickFoods(' banana ', [food], { search, barcode })).toEqual([food]);
  expect(search).not.toHaveBeenCalled();
  expect(await findQuickFoods('0123456789012', [], { search, barcode })).toEqual([food]);
  expect(barcode).toHaveBeenCalledWith('0123456789012');
});
