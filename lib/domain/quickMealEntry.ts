import type { FoodItem } from '@/types/healthhomie';

/** Reuse saved foods first; never synthesize nutrition from a transcript. */
export async function findQuickFoods(input: string, savedFoods: FoodItem[], api: {
  search: (query: string) => Promise<FoodItem[]>;
  barcode: (code: string) => Promise<FoodItem | null>;
}): Promise<FoodItem[]> {
  const query = input.trim().slice(0, 200);
  if (!query) return [];
  if (/^(?:\d{8}|\d{12,14})$/.test(query)) {
    const food = await api.barcode(query);
    return food ? [food] : [];
  }
  const local = savedFoods.filter(food => food.name.toLowerCase().includes(query.toLowerCase()));
  return local.length ? local.slice(0, 8) : api.search(query);
}
