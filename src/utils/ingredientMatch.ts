/**
 * 공통 식재료 별칭·대체 가드 (dishRecipes · mealKitPairing · realRecipes · api 공통 규칙)
 * - 가공품 접미어(주스·음료·농축·분말·시럽·청·소스·가루·장·액·기름·즙·잼·드레싱 등)가
 *   짧은 재료명 뒤에 붙으면(문자열 중간 포함) 원재료 별칭으로 매칭하지 않는다.
 * - 음료·유제품은 채소·고기·해산물·해조 주재료의 별칭·대체가 될 수 없다.
 * - 대체는 같은 식재료군(채소↔채소, 고기↔고기, 해산물↔해산물, 해조↔해조, 곡물↔곡물, 소스↔소스, 유제품↔유제품)
 *   끼리만 허용하되, SUBSTITUTES에 명시된 허용 대체(예: 토마토→토마토소스)는 음료·유제품 가드를 통과한 경우 유지한다.
 */

export type IngredientGroup =
  | 'produce'
  | 'meat'
  | 'seafood'
  | 'seaweed'
  | 'grain'
  | 'sauce'
  | 'dairy'
  | 'beverage'
  | 'other';

export const PROCESSED_SUFFIXES = [
  '장',
  '가루',
  '소스',
  '액',
  '기름',
  '즙',
  '청',
  '잼',
  '드레싱',
  '주스',
  '쥬스',
  '음료',
  '농축',
  '분말',
  '시럽',
  '시즈닝',
  '액젓',
] as const;

export const PROCESSED_KEY_SUFFIX_PATTERN =
  /(액|액젓|주스|쥬스|음료|농축|분말|시럽|가루|시즈닝|잼|청|장|소스|드레싱|식초|즙|기름)$/;

const BEVERAGE_PATTERN =
  /(주스|쥬스|음료|탄산|콜라|사이다|식혜|에이드|스무디|커피|라떼|아메리카노|드링크|이온음료|탄산수|생수|보리차|녹차|홍차|유자차|자몽청|레몬청|매실청|시럽|농축|원액|엑기스|청$|즙$)/;

const SAUCE_PATTERN =
  /(소스|드레싱|양념|시즈닝|가루|분말|기름|오일|식초|액젓|참치액|매실액|간장|고추장|된장|쌈장|춘장|두반장|케첩|캐첩|마요네즈|마요|머스타드|와사비|소금|설탕|후추|올리고당|물엿|꿀|아가베|맛술|미림|요리술|전분|밀가루|카레|짜장|통깨|깨소금|참깨|페이스트|육수|다시팩|새우젓|젓갈|발사믹|오리엔탈)/;

const DAIRY_PATTERN =
  /(우유|두유|요거트|요구르트|생크림|휘핑크림|치즈|모짜렐라|모차렐라|체다|버터|마가린|연유|크림치즈)/;

const SEAFOOD_PATTERN =
  /(게장|새우장|연어장|꼬막장|전복장|새우|오징어|낙지|문어|주꾸미|조개|바지락|꼬막|홍합|전복|꽃게|게살|게맛살|맛살|크래미|어묵|오뎅|고등어|연어|삼치|갈치|꽁치|멸치|명태|동태|황태|북어|참치|생선|해물|해산물|조기|광어|우럭|^굴$)/;

const MEAT_PATTERN =
  /(돼지|소고기|쇠고기|한우|삼겹살|목살|앞다리|뒷다리|항정살|차돌박이|등심|안심|양지|제육|불고기|닭|치킨|오리|베이컨|소시지|소세지|비엔나|스팸|런천미트|프레스햄|통조림햄|고기|다짐육|계란|달걀|메추리알|왕란|대란|특란|두부|순두부|연두부|유부|햄$)/;

const GRAIN_PATTERN =
  /(밥|햇반|쌀|현미|잡곡|귀리|오트밀|스파게티|파스타|링귀니|펜네|국수|소면|중면|칼국수|우동|라면|짜파게티|너구리|비빔면|당면|메밀면|쫄면|냉면|떡|가래떡|빵|식빵|치아바타|베이글|바게트|또띠아|만두|교자|왕교자|면$)/;

const PRODUCE_PATTERN =
  /(토마토|방울토마토|대추방울|양파|대파|쪽파|실파|건파|풋파|당근|애호박|호박|쥬키니|감자|고구마|양배추|알배추|배추|상추|양상추|로메인|깻잎|시금치|콩나물|숙주|오이|가지|브로콜리|파프리카|피망|고추|버섯|새송이|표고|느타리|팽이|양송이|마늘|생강|열무|부추|미나리|쑥갓|청경채|봄동|샐러드|루꼴라|아보카도|바질|파슬리|페페론치노|나물|채소|야채|과일|사과|딸기|블루베리|포도|바나나|오렌지|레몬|복숭아|키위|귤|자몽|대추|완두콩|치아씨드|견과|아몬드|호두|김치|묵은지|깍두기|파$|무$|배$|콩$)/;

const SEAWEED_PATTERN =
  /(김자반|김가루|조미김|구운김|소금김|김밥김|돌김|도시락김|파래김|미역|다시마|매생이|톳)/;

export function normIngredient(value: string): string {
  return String(value || '')
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/\s+/g, '')
    .toLowerCase();
}

export function getIngredientGroup(rawName: string): IngredientGroup {
  const compact = normIngredient(rawName);
  if (!compact) return 'other';

  // 복합 예외: 간장게장·꼬막장은 해산물, 김치·김치찜은 채소, 김·김가루·미역은 해조류
  if (/(게장|새우장|연어장|꼬막장|전복장)/.test(compact)) return 'seafood';
  if (/(김치|묵은지|깍두기)/.test(compact)) return 'produce';
  if (compact === '김' || SEAWEED_PATTERN.test(compact)) return 'seaweed';

  if (BEVERAGE_PATTERN.test(compact)) return 'beverage';
  if (SAUCE_PATTERN.test(compact)) return 'sauce';
  if (DAIRY_PATTERN.test(compact)) return 'dairy';
  if (SEAFOOD_PATTERN.test(compact)) return 'seafood';
  if (MEAT_PATTERN.test(compact)) return 'meat';
  if (GRAIN_PATTERN.test(compact)) return 'grain';
  if (PRODUCE_PATTERN.test(compact)) return 'produce';
  return 'other';
}

export function isMainFreshGroup(group: IngredientGroup): boolean {
  return group === 'produce' || group === 'meat' || group === 'seafood' || group === 'seaweed';
}

export function isBeverageOrDairy(rawName: string): boolean {
  const group = getIngredientGroup(rawName);
  return group === 'beverage' || group === 'dairy';
}

function hasProcessedSuffixMismatch(longer: string, shorter: string): boolean {
  const idx = longer.indexOf(shorter);
  if (idx === -1) return false;
  const after = longer.slice(idx + shorter.length);
  const shorterEndsWithProcessed = PROCESSED_SUFFIXES.some((s) => shorter.endsWith(s));
  if (after.length > 0 && PROCESSED_SUFFIXES.some((s) => after.startsWith(s))) {
    return true;
  }
  if (!shorterEndsWithProcessed && PROCESSED_SUFFIXES.some((s) => longer.endsWith(s))) {
    return true;
  }
  return false;
}

/**
 * 보유 재료(stockName)가 요구 별칭(alias)과 같은 재료인지 판정한다.
 * - 문자열 중간에 포함된 경우도 뒤쪽 가공품 접미어(주스·음료·농축·분말·시럽·청 등)를 검사해 거부한다.
 * - 음료·유제품은 채소·고기·해산물·해조류와 절대 매칭하지 않는다.
 * - 서로 다른 식재료군끼리는 매칭하지 않는다.
 */
export function matchesIngredientAlias(stockName: string, alias: string): boolean {
  const stock = normIngredient(stockName);
  const target = normIngredient(alias);
  if (!stock || !target) return false;
  if (stock === target) return true;
  if (stock.length <= 1 || target.length <= 1) return false;

  const stockGroup = getIngredientGroup(stock);
  const targetGroup = getIngredientGroup(target);
  if (
    (stockGroup === 'beverage' || stockGroup === 'dairy') &&
    isMainFreshGroup(targetGroup)
  ) {
    return false;
  }
  if (
    (targetGroup === 'beverage' || targetGroup === 'dairy') &&
    isMainFreshGroup(stockGroup)
  ) {
    return false;
  }
  if (stockGroup !== 'other' && targetGroup !== 'other' && stockGroup !== targetGroup) {
    return false;
  }

  if (stock.includes(target)) {
    return !hasProcessedSuffixMismatch(stock, target);
  }
  if (target.includes(stock)) {
    return !hasProcessedSuffixMismatch(target, stock);
  }
  return false;
}

/**
 * 요구 재료(required)를 보유 재료(candidate)로 대체할 수 있는지 판정하는 공통 가드.
 * - 음료·유제품은 채소·고기·해산물·해조 주재료의 대체가 될 수 없다.
 * - 음료는 비음료 요리의 대체가 될 수 없다.
 * - SUBSTITUTES에 명시된 허용 대체(explicitAllowed)는 위 가드를 통과한 경우 허용한다.
 * - 그 외에는 같은 식재료군끼리만 대체를 허용한다.
 */
export function canSubstituteIngredient(
  required: string,
  candidate: string,
  explicitAllowed?: readonly string[]
): boolean {
  const reqNorm = normIngredient(required);
  const candNorm = normIngredient(candidate);
  if (!reqNorm || !candNorm) return false;
  if (reqNorm === candNorm) return true;

  const reqGroup = getIngredientGroup(reqNorm);
  const candGroup = getIngredientGroup(candNorm);

  // 음료·유제품은 채소·고기·해산물·해조 주재료의 대체 불가
  if ((candGroup === 'beverage' || candGroup === 'dairy') && isMainFreshGroup(reqGroup)) {
    return false;
  }
  // 음료는 음료가 아닌 재료의 대체 불가
  if (candGroup === 'beverage' && reqGroup !== 'beverage') {
    return false;
  }

  // SUBSTITUTES에 명시된 허용 대체(예: 토마토→방울토마토·토마토소스)는 유지
  if (
    explicitAllowed &&
    explicitAllowed.length > 0 &&
    explicitAllowed.some((allowed) => matchesIngredientAlias(candidate, allowed))
  ) {
    return true;
  }

  if (reqGroup !== 'other' && candGroup !== 'other') {
    return reqGroup === candGroup;
  }

  return matchesIngredientAlias(candidate, required);
}
