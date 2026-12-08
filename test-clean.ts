import { cleanIngredientName, isPlainRice } from './src/utils/quantity';
for (const s of ['따뜻한 밥 1공기', '밥 1공기', '흰밥 200g', '공기밥 1개', '김밥 1줄', '볶음밥 1인분', '밥', '찬밥 1공기', '쌀밥']) {
  const c = cleanIngredientName(s);
  console.log(`${s} -> "${c}" -> ${isPlainRice(c) ? '상비(제외)' : '부족 후보'}`);
}
