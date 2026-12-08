import { isPlainRice } from './src/utils/quantity';
import { buildDishRecipe } from './src/utils/dishRecipes';
import { buildMealKitPairing } from './src/utils/mealKitPairing';

const samples = [
  '밥',
  '따뜻한 밥',
  '따뜻한 밥 1공기',
  '밥 1공기',
  '밥 한 공기',
  '공기밥',
  '공기밥 1개',
  '찬밥',
  '흰밥',
  '쌀밥 1공기',
  '현미밥',
  '김밥',
  '김밥 1줄',
  '볶음밥',
  '볶음밥 1인분',
  '새우볶음밥',
  '초밥',
  '주먹밥',
  '비빔밥',
  '참치마요덮밥',
  '카레라이스',
  '밥알',
  '누룽지',
  '김',
];
console.log('--- isPlainRice ---');
for (const s of samples) console.log(`${isPlainRice(s) ? '밥(제외)' : '재료(그대로)'}  ${s}`);

const fridge = [
  { name: '계란', quantity: '1판', expiryDate: '2026-12-20', status: 'fresh' as const, itemType: 'ingredient' as const },
  { name: '케첩', quantity: '1병', expiryDate: '2027-03-01', status: 'fresh' as const, itemType: 'ingredient' as const },
  { name: '양파', quantity: '2개', expiryDate: '2026-12-18', status: 'fresh' as const, itemType: 'ingredient' as const },
];

console.log('\n--- buildDishRecipe ---');
for (const dish of ['오므라이스', '김치볶음밥', '참치마요덮밥', '카레라이스', '된장찌개', '김밥']) {
  const r = buildDishRecipe(dish, fridge as any);
  console.log(dish, '| missing:', r ? r.missingIngredientsToBuy : 'no recipe');
}

console.log('\n--- mealKitPairing ---');
const kit = [
  { name: '샌드위치', quantity: '1개', expiryDate: '2026-12-10', status: 'fresh' as const, itemType: 'ingredient' as const },
  { name: '김자반', quantity: '1봉', expiryDate: '2027-02-01', status: 'fresh' as const, itemType: 'ingredient' as const },
];
for (let i = 0; i < 6; i++) {
  const p = buildMealKitPairing(kit as any, i);
  console.log(i, p ? `${p.title} | missing: ${JSON.stringify(p.missingIngredientsToBuy)}` : 'none');
}

console.log('\n--- 떡볶이(김자반 주먹밥 사이드) ---');
const tteok = [
  { name: '떡볶이', quantity: '1개', expiryDate: '2026-12-12', status: 'fresh' as const, itemType: 'ingredient' as const },
  { name: '김자반', quantity: '1봉', expiryDate: '2027-02-01', status: 'fresh' as const, itemType: 'ingredient' as const },
];
for (let i = 0; i < 6; i++) {
  const p = buildMealKitPairing(tteok as any, i);
  console.log(i, p ? `${p.title} | missing: ${JSON.stringify(p.missingIngredientsToBuy)}` : 'none');
}
