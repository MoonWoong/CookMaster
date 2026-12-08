import { buildMealKitPairing, detectMealKits, buildMealKitPairings } from './src/utils/mealKitPairing';

const today = new Date();
const iso = (d: number) =>
  new Date(today.getFullYear(), today.getMonth(), today.getDate() + d).toISOString().slice(0, 10);

const inventory = [
  // 기존 22개 계열(대표만)
  { name: '김치찜', quantity: '1통', expiryDate: iso(5), status: 'fresh', itemType: 'side_dish' },
  { name: '두부', quantity: '1모', expiryDate: iso(3), status: 'warning', itemType: 'ingredient' },
  { name: '맛살', quantity: '1팩', expiryDate: iso(10), status: 'fresh', itemType: 'ingredient' },
  { name: '계란', quantity: '10알', expiryDate: iso(12), status: 'fresh', itemType: 'ingredient' },
  { name: '스팸', quantity: '2캔', expiryDate: iso(30), status: 'fresh', itemType: 'ingredient' },
  { name: '대파', quantity: '1단', expiryDate: iso(4), status: 'warning', itemType: 'ingredient' },
  // 소스·장류 10종
  { name: '초고추장', quantity: '1통', expiryDate: iso(180), status: 'fresh', itemType: 'ingredient' },
  { name: '멸치액젓', quantity: '1병', expiryDate: iso(180), status: 'fresh', itemType: 'ingredient' },
  { name: '맛술', quantity: '1병', expiryDate: iso(180), status: 'fresh', itemType: 'ingredient' },
  { name: '양조식초', quantity: '1병', expiryDate: iso(180), status: 'fresh', itemType: 'ingredient' },
  { name: '매실액', quantity: '1병', expiryDate: iso(180), status: 'fresh', itemType: 'ingredient' },
  { name: '불고기양념', quantity: '1병', expiryDate: iso(120), status: 'fresh', itemType: 'ingredient' },
  { name: '데리야끼소스', quantity: '1병', expiryDate: iso(120), status: 'fresh', itemType: 'ingredient' },
  { name: '와사비', quantity: '1개', expiryDate: iso(90), status: 'fresh', itemType: 'ingredient' },
  { name: '홀그레인머스타드', quantity: '1병', expiryDate: iso(120), status: 'fresh', itemType: 'ingredient' },
  { name: '발사믹식초', quantity: '1병', expiryDate: iso(180), status: 'fresh', itemType: 'ingredient' },
  // 이번에 추가된 냉동 9종
  { name: '냉동 새우', quantity: '1봉', expiryDate: iso(180), status: 'fresh', itemType: 'ingredient' },
  { name: '냉동 꼬막장', quantity: '1팩', expiryDate: iso(90), status: 'fresh', itemType: 'ingredient' },
  { name: '냉동 바지락칼국수', quantity: '1팩', expiryDate: iso(90), status: 'fresh', itemType: 'ingredient' },
  { name: '냉동 바질토마토치즈 치아바타 샌드위치', quantity: '1팩', expiryDate: iso(90), status: 'fresh', itemType: 'ingredient' },
  { name: '냉동 왕교자', quantity: '1팩', expiryDate: iso(90), status: 'fresh', itemType: 'ingredient' },
  { name: '냉동 빠네파스타', quantity: '1팩', expiryDate: iso(90), status: 'fresh', itemType: 'ingredient' },
  { name: '냉동 블루베리', quantity: '1봉', expiryDate: iso(180), status: 'fresh', itemType: 'ingredient' },
  { name: '방울토마토', quantity: '1팩', expiryDate: iso(4), status: 'warning', itemType: 'ingredient' },
  { name: '김자반', quantity: '1봉', expiryDate: iso(60), status: 'fresh', itemType: 'ingredient' },
];

console.log('감지된 밀키트/완제품:');
detectMealKits(inventory as any).forEach((k) => console.log(` - ${k.name} → ${k.kind} (${k.label}, ${k.minutes}분)`));

console.log('\n추천 조합 (offset 0~5):');
for (let i = 0; i < 6; i += 1) {
  const pair = buildMealKitPairing(inventory as any, i);
  if (!pair) {
    console.log(` [${i}] 없음`);
    continue;
  }
  console.log(`\n[${i}] ${pair.title}`);
  console.log(`    종류: ${pair.kitKind} / ${pair.kitLabel} · 총 ${pair.estimatedTimeMinutes}분(데우기 ${pair.kitTimeMinutes}+사이드 ${pair.sideTimeMinutes}) · 일치 ${pair.matchRate}%`);
  console.log(`    쓰는 재료: ${pair.usedFromFridge.join(', ')}`);
  console.log(`    부족: ${pair.missingIngredientsToBuy.join(', ') || '없음'}`);
  pair.steps.forEach((s, idx) => console.log(`    ${idx + 1}. ${s}`));
  console.log(`    팁: ${pair.chefTip}`);
}

console.log('\n키트별 한 조합씩:', buildMealKitPairings(inventory as any, 5).map((p) => p.title));

// 밀키트가 없을 때
const noKit = [{ name: '두부', status: 'fresh' }, { name: '계란', status: 'fresh' }];
console.log('\n밀키트 없는 냉장고:', buildMealKitPairing(noKit as any), '(null 이어야 정상)');

// 면·소스만 있을 때 오탐 확인
const falsePositives = [
  { name: '스파게티면' },
  { name: '파스타소스' },
  { name: '칼국수면' },
  { name: '만두피' },
  { name: '떡볶이떡' },
  { name: '피자치즈' },
  { name: '라면' },
];
console.log('오탐 검사(모두 비어야 정상):', detectMealKits(falsePositives as any));
