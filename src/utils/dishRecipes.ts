/**
 * "먹고 싶은 음식" 맞춤 레시피 엔진
 * - 사용자가 입력한 음식(desiredDish)을 기준으로 냉장고 보유 재료를 최대한 활용한 레시피를 만든다.
 * - 냉장고에 없는 재료는 (1) 보유 재료로 대체 가능하면 대체안을 제시하고, (2) 정말 없으면 부족 재료(장바구니)로 넘긴다.
 * - Gemini 키가 없을 때 서버(스마트 셰프 폴백)·개발 서버·클라이언트 로컬 폴백에서 공통으로 사용한다.
 * - 외부 의존성 없는 순수 TS 모듈이라 브라우저와 Node 어디서든 동작한다.
 */

import { isPlainRice } from './quantity';

export interface FridgeItemLike {
  name: string;
  quantity?: string;
  expiryDate?: string;
  status?: string;
  itemType?: string;
}

export interface DishSubstitution {
  required: string;
  use: string;
  note?: string;
}

export interface DishRecipe {
  dishName: string;
  title: string;
  intro: string;
  usedFromFridge: string[];
  substitutions: DishSubstitution[];
  missingIngredientsToBuy: string[];
  ingredients: string[];
  steps: string[];
  estimatedTimeMinutes: number;
  difficulty: '쉬움' | '보통' | '숙련';
  chefTip?: string;
  matchRate: number;
  usedExpiringIngredients: string[];
  source: 'gemini' | 'smart-chef';
}

/* ------------------------------------------------------------------ */
/* 기본 규칙                                                           */
/* ------------------------------------------------------------------ */

/** 집에 기본으로 있다고 보고 부족 재료에서 빼는 양념·기본 재료 */
const STAPLES = [
  '소금',
  '설탕',
  '간장',
  '참기름',
  '들기름',
  '식용유',
  '올리브유',
  '고춧가루',
  '마늘',
  '후추',
  '통깨',
  '깨소금',
  '물',
  '고추장',
  '된장',
  '굴소스',
  '맛술',
  '올리고당',
  '물엿',
  '식초',
  '전분',
  '밀가루',
  '버터',
  '밥',
];

/** 재료 이름 별칭(냉장고 품목명에 이 문자열이 들어 있으면 보유로 본다) */
const ALIASES: Record<string, string[]> = {
  밥: ['밥', '햇반', '즉석밥', '냉동밥', '쌀밥'],
  계란: ['계란', '달걀', '메추리알'],
  김치: ['김치', '묵은지', '깍두기', '백김치', '열무김치', '총각김치', '파김치'],
  두부: ['두부', '순두부', '연두부', '유부'],
  스팸: ['스팸'],
  햄: ['햄', '비엔나', '소시지', '소세지', '프레스햄'],
  돼지고기: ['돼지고기', '삼겹살', '목살', '앞다리', '뒷다리', '항정살', '제육', '불고기용'],
  소고기: ['소고기', '쇠고기', '한우', '차돌박이', '등심', '안심', '양지'],
  닭고기: ['닭고기', '닭가슴살', '닭다리', '닭안심', '닭볶음탕', '닭'],
  양파: ['양파', '적양파', '자색양파'],
  대파: ['대파', '쪽파', '실파', '파', '건파', '풋파'],
  당근: ['당근'],
  애호박: ['애호박', '호박'],
  감자: ['감자', '알감자'],
  양배추: ['양배추', '알배추'],
  버섯: ['버섯', '느타리', '팽이', '표고', '새송이', '양송이'],
  마늘: ['마늘', '다진마늘', '통마늘', '마늘가루'],
  고추: ['고추', '청양고추', '오이고추'],
  케첩: ['케첩', '캐첩'],
  마요네즈: ['마요네즈', '마요'],
  참치캔: ['참치캔', '참치', '동원참치'],
  스파게티면: ['스파게티', '스파게티면', '파스타', '파스타면', '링귀니'],
  국수: ['국수', '소면', '중면', '칼국수면', '우동면', '우동'],
  라면: ['라면', '라면사리', '짜파게티', '너구리'],
  떡: ['떡볶이떡', '떡국떡', '가래떡', '쌀떡', '떡'],
  어묵: ['어묵', '오뎅', '맛살', '게맛살'],
  미역: ['미역', '건미역', '미역줄기'],
  콩나물: ['콩나물', '숙주', '숙주나물'],
  시금치: ['시금치'],
  카레가루: ['카레', '카레가루'],
  짜장: ['짜장', '춘장', '짜장가루'],
  토마토: ['토마토', '방울토마토', '홀토마토', '토마토소스', '토마토페이스트'],
  우유: ['우유', '두유', '저지방우유'],
  생크림: ['생크림', '휘핑크림'],
  치즈: ['치즈', '모짜렐라', '체다', '슬라이스치즈'],
  버터: ['버터', '마가린'],
  김: ['김가루', '조미김', '김자반', '김'],
  고추장: ['고추장', '초고추장'],
  된장: ['된장', '쌈장', '청국장'],
  간장: ['간장', '진간장', '국간장', '양조간장', '재래간장'],
  국간장: ['국간장'],
  소금: ['소금', '꽃소금', '천일염', '맛소금'],
  설탕: ['설탕', '황설탕', '흑설탕'],
  올리고당: ['올리고당', '물엿', '꿀', '아가베'],
  참기름: ['참기름', '들기름'],
  식용유: ['식용유', '카놀라유', '포도씨유', '해바라기유'],
  올리브유: ['올리브유', '올리브오일'],
  식초: ['식초', '사과식초', '발사믹'],
  굴소스: ['굴소스'],
  맛술: ['맛술', '미림', '요리술'],
  페페론치노: ['페페론치노'],
  파슬리: ['파슬리', '바질'],
  방울토마토: ['방울토마토', '토마토'],
  멸치: ['멸치', '다시마', '육수'],
  바질: ['바질', '파슬리'],
  깻잎: ['깻잎'],
  상추: ['상추', '양상추'],
  오이: ['오이'],
  참치액: ['참치액'],
  쌈장: ['쌈장'],
  스위트칠리소스: ['스위트칠리', '칠리소스'],
  스리라차소스: ['스리라차'],
  돈까스소스: ['돈까스소스'],
  머스타드: ['머스타드'],
  오리엔탈드레싱: ['오리엔탈'],
};

/** 대체 재료 후보 (앞에 있을수록 우선) */
const SUBSTITUTES: Record<string, string[]> = {
  햄: ['스팸', '베이컨', '소시지', '맛살'],
  스팸: ['햄', '소시지', '베이컨'],
  돼지고기: ['스팸', '삼겹살', '목살', '닭고기', '햄'],
  소고기: ['삼겹살', '목살', '스팸', '닭고기'],
  닭고기: ['닭가슴살', '닭다리', '돼지고기', '스팸'],
  양파: ['대파', '쪽파', '양배추', '애호박'],
  당근: ['애호박', '양배추', '대파', '파프리카'],
  대파: ['쪽파', '양파', '실파'],
  애호박: ['당근', '양배추', '가지', '오이'],
  감자: ['고구마', '당근'],
  버섯: ['느타리버섯', '팽이버섯', '표고버섯', '새송이버섯', '양송이버섯'],
  밥: ['햇반', '즉석밥', '냉동밥'],
  김치: ['김치찜', '묵은지', '백김치', '깍두기'],
  두부: ['순두부', '연두부'],
  마늘: ['다진마늘', '마늘가루', '대파'],
  스파게티면: ['국수', '소면', '라면', '우동면', '당면'],
  국수: ['소면', '라면', '우동면', '당면'],
  라면: ['국수', '소면', '짜파게티'],
  떡: ['떡국떡', '가래떡', '떡볶이떡'],
  어묵: ['맛살', '게맛살'],
  케첩: ['스위트칠리소스', '돈까스소스', '토마토소스'],
  마요네즈: ['머스타드', '오리엔탈드레싱'],
  고추장: ['쌈장', '고춧가루', '스리라차소스'],
  된장: ['쌈장', '고추장'],
  간장: ['진간장', '국간장', '양조간장', '참치액'],
  국간장: ['진간장', '양조간장', '참치액'],
  고춧가루: ['고추장', '스리라차소스'],
  설탕: ['올리고당', '물엿', '꿀'],
  올리고당: ['설탕', '물엿', '꿀'],
  참기름: ['들기름', '식용유'],
  식용유: ['올리브유', '카놀라유'],
  올리브유: ['식용유', '카놀라유'],
  우유: ['생크림', '두유'],
  생크림: ['우유', '휘핑크림'],
  버터: ['마가린', '식용유'],
  치즈: ['모짜렐라치즈', '슬라이스치즈', '체다치즈'],
  미역: ['건미역', '미역줄기'],
  콩나물: ['숙주나물', '숙주'],
  참치캔: ['참치', '동원참치'],
  카레가루: ['카레소스', '짜장가루'],
  토마토: ['방울토마토', '토마토소스'],
  김: ['김가루', '조미김'],
  밀가루: ['부침가루', '튀김가루', '전분'],
  멸치: ['다시마', '참치액'],
};

/** 재료별 표시용 기본 분량 */
const QUANTITY_HINT: Record<string, string> = {
  밥: '2공기',
  계란: '3알',
  김치: '1컵',
  두부: '1/2모',
  스팸: '1/2캔',
  햄: '80g',
  돼지고기: '200g',
  소고기: '200g',
  닭고기: '300g',
  양파: '1/2개',
  대파: '1대',
  당근: '1/3개',
  애호박: '1/2개',
  감자: '1개',
  양배추: '1/4통',
  버섯: '1팩',
  마늘: '3쪽',
  케첩: '3큰술',
  마요네즈: '2큰술',
  참치캔: '1캔',
  스파게티면: '100g',
  국수: '1인분',
  라면: '1봉',
  떡: '200g',
  어묵: '2장',
  미역: '한 줌',
  콩나물: '한 줌',
  시금치: '한 줌',
  카레가루: '2큰술',
  토마토: '2개',
  우유: '200ml',
  생크림: '100ml',
  치즈: '1장',
  김: '약간',
  페페론치노: '2개',
  파슬리: '약간',
  방울토마토: '5개',
};

const norm = (value: string) => value.replace(/\s+/g, '').toLowerCase();

// '고추'가 '고추장', '참치'가 '참치액'처럼 가공품에 잘못 붙지 않도록 막는 접미어
const PROCESSED_SUFFIXES = ['장', '가루', '소스', '액', '기름', '즙', '청', '잼', '드레싱'];

function matchesAlias(stockName: string, alias: string): boolean {
  const stock = norm(stockName);
  const target = norm(alias);
  if (!stock || !target) return false;
  if (stock.length <= 1 || target.length <= 1) return stock === target;
  if (stock.includes(target)) {
    // 짧은 재료명이 가공품 이름의 앞부분일 뿐이면(고추→고추장) 보유로 보지 않는다
    if (target.length <= 3 && stock.startsWith(target)) {
      const rest = stock.slice(target.length);
      if (PROCESSED_SUFFIXES.some((suffix) => rest.startsWith(suffix))) return false;
    }
    return true;
  }
  if (target.includes(stock)) {
    if (stock.length <= 3 && target.startsWith(stock)) {
      const rest = target.slice(stock.length);
      if (PROCESSED_SUFFIXES.some((suffix) => rest.startsWith(suffix))) return false;
    }
    return true;
  }
  return false;
}

function hasFinalConsonant(word: string): boolean {
  const ch = word.trim().slice(-1);
  const code = ch.charCodeAt(0);
  if (Number.isNaN(code) || code < 0xac00 || code > 0xd7a3) return false;
  return (code - 0xac00) % 28 !== 0;
}

/** '밥은(는)' → '밥은', '김치을(를)' → '김치를' 처럼 받침에 맞는 조사를 골라 준다. */
function polishKorean(text: string): string {
  return text
    .replace(/([가-힣]+)[은는]\([는은]\)/g, (_m, w: string) => `${w}${hasFinalConsonant(w) ? '은' : '는'}`)
    .replace(/([가-힣]+)[을를]\([를을]\)/g, (_m, w: string) => `${w}${hasFinalConsonant(w) ? '을' : '를'}`)
    .replace(/([가-힣]+)[과와]\([와과]\)/g, (_m, w: string) => `${w}${hasFinalConsonant(w) ? '과' : '와'}`)
    .replace(/([가-힣]+)\(으\)로/g, (_m, w: string) => `${w}${hasFinalConsonant(w) ? '으로' : '로'}`);
}

function isStaple(token: string): boolean {
  if (isPlainRice(token)) return true;
  return STAPLES.includes(token);
}

function isExpiring(status?: string): boolean {
  return status === 'expired' || status === 'warning';
}

interface Resolved {
  display: string;
  kind: 'stock' | 'sub' | 'staple' | 'missing';
  stockName?: string;
  status?: string;
  note?: string;
}

interface DishContext {
  ing: (token: string) => string;
  has: (token: string) => boolean;
  list: (tokens: string[]) => string;
  dish: string;
  main: () => string;
}

interface DishDef {
  name: string;
  keywords: string[];
  core: string[];
  optional: string[];
  seasonings: string[];
  time: number;
  difficulty: '쉬움' | '보통' | '숙련';
  tip: string;
  steps: (c: DishContext) => string[];
}

/* ------------------------------------------------------------------ */
/* 음식별 레시피 정의                                                   */
/* ------------------------------------------------------------------ */

const DISHES: DishDef[] = [
  {
    name: '오므라이스',
    keywords: ['오므라이스', '오무라이스', '오믈렛밥'],
    core: ['밥', '계란', '케첩'],
    optional: ['스팸', '양파', '당근', '대파', '치즈', '버터'],
    seasonings: ['소금', '후추', '식용유'],
    time: 20,
    difficulty: '쉬움',
    tip: '달걀물에 물이나 우유 1큰술을 섞으면 오믈렛이 찢어지지 않고 부드러워져요.',
    steps: (c) => [
      `${c.ing('밥')}은(는) 따뜻하게 데우고${c.list(['스팸', '양파', '당근', '대파']) ? `, ${c.list(['스팸', '양파', '당근', '대파'])}은(는) 잘게 다집니다` : ' 나머지 속재료는 잘게 다집니다'}.`,
      `팬에 ${c.ing('식용유')} 1큰술을 두르고 다진 재료를 1분 볶아 향을 낸 뒤 ${c.ing('밥')}을 넣고 고슬고슬하게 볶습니다.`,
      `볶음밥을 한쪽으로 밀고 ${c.ing('케첩')} 2큰술을 넣어 새빨갛게 볶아낸 뒤 ${c.ing('소금')}·${c.ing('후추')}로 간을 맞춥니다.`,
      `${c.ing('계란')}을(를) 풀어 체에 한 번 걸러 주고, 약불로 달군 팬에 얇게 부려 반숙 오믈렛을 만듭니다.`,
      `오믈렛 위에 볶음밥을 올려 반으로 접어 담고 ${c.ing('케첩')}을(를) 지그재그로 뿌려 완성합니다.`,
    ],
  },
  {
    name: '김치볶음밥',
    keywords: ['김치볶음밥', '김치볶음', '김치밥'],
    core: ['밥', '김치', '계란'],
    optional: ['스팸', '대파', '양파', '당근', '치즈', '김'],
    seasonings: ['식용유', '참기름', '고춧가루', '간장'],
    time: 15,
    difficulty: '쉬움',
    tip: '김치는 잘게 썰어야 감칠맛이 밥알에 고루 배고, 마지막 참기름은 불을 끈 뒤에 넣어야 향이 살아요.',
    steps: (c) => [
      `${c.ing('김치')}은(는) 잘게 썰고${c.list(['대파', '양파', '당근', '스팸']) ? ` ${c.list(['대파', '양파', '당근', '스팸'])}은(는) 먹기 좋게 다집니다` : ' 나머지 재료는 먹기 좋게 다집니다'}.`,
      `팬에 ${c.ing('식용유')} 2큰술을 두르고${c.has('대파') ? ` ${c.ing('대파')}와` : ''} 다진 재료를 볶아 파기름을 냅니다.`,
      `${c.ing('김치')}을(를) 넣고 센 불에서 2분간 볶아 신맛을 날린 뒤 김치 국물 2큰술과 ${c.ing('고춧가루')} 약간을 더합니다.`,
      `${c.ing('밥')}을(를) 넣고 주걱을 세워 밥알을 풀며 고슬고슬하게 볶고 ${c.ing('간장')} 1/2큰술로 간을 맞춥니다.`,
      `불을 끄고 ${c.ing('참기름')}을 두른 뒤 ${c.ing('계란')} 프라이를 올려 완성합니다.`,
    ],
  },
  {
    name: '부대찌개',
    keywords: ['부대찌개', '부대찌게', '부대볶음'],
    core: ['스팸', '김치', '두부'],
    optional: ['라면', '어묵', '양파', '대파', '버섯', '치즈'],
    seasonings: ['고추장', '간장', '마늘', '물'],
    time: 25,
    difficulty: '쉬움',
    tip: '사리(라면)는 먹기 직전에 넣어야 불지 않아요. 국물이 자작하면 물을 조금씩 추가하세요.',
    steps: (c) => [
      `${c.ing('스팸')}과 ${c.ing('두부')}는(은) 도톰하게 썰고 ${c.ing('김치')}은(는) 먹기 좋게 자릅니다.`,
      `냄비에 ${c.ing('김치')}과(와) ${c.ing('스팸')}을(를) 깔고 ${c.ing('물')} 500ml를 부어 센 불에 올립니다.`,
      `${c.ing('고추장')} 1큰술, ${c.ing('간장')} 1.5큰술, ${c.ing('마늘')} 1/2큰술을 풀어 넣고 8분 끓입니다.`,
      `${[c.ing('두부'), c.list(['어묵', '양파', '버섯'])].filter(Boolean).join('·')}을(를) 넣어 5분 더 끓이고${c.has('대파') ? ` ${c.ing('대파')}를 올려` : ' 간을 보고'} 마무리합니다.`,
      `${c.has('라면') ? `${c.ing('라면')} 사리를 넣어 2분 끓이고 ` : ''}${c.has('치즈') ? `${c.ing('치즈')}를 얹어 녹여 드세요.` : '국물이 자작해지면 불을 끄고 드세요.'}`,
    ],
  },
  {
    name: '알리오올리오',
    keywords: ['알리오올리오', '알리오', '마늘파스타'],
    core: ['스파게티면', '마늘', '올리브유'],
    optional: ['페페론치노', '파슬리', '베이컨', '방울토마토', '치즈'],
    seasonings: ['소금', '후추'],
    time: 20,
    difficulty: '보통',
    tip: '면 삶은 물 1국자를 소스에 넣으면 마늘 기름과 유화돼 면에 양념이 고루 붙어요.',
    steps: (c) => [
      `끓는 물에 ${c.ing('소금')}을 넣고 ${c.ing('스파게티면')}을(를) 포장지 시간보다 1분 짧게 삶습니다(면수 1국자 보관).`,
      `팬에 ${c.ing('올리브유')} 4큰술과 편 썬 ${c.ing('마늘')}을 넣고 약불에서 3분간 천천히 볶아 마늘 향을 냅니다.`,
      `${c.has('페페론치노') ? `${c.ing('페페론치노')}를 부숴 넣고 ` : ''}${c.has('베이컨') ? `${c.ing('베이컨')}을(를) 바삭하게 볶아 ` : ''}불을 약하게 유지합니다.`,
      `삶은 면과 면수 3큰술을 팬에 넣고 세게 버무려 소스가 면에 코팅되게 합니다.`,
      `${c.ing('소금')}·${c.ing('후추')}로 간을 맞추고 ${c.has('파슬리') ? `${c.ing('파슬리')}를 뿌려 ` : ''}담아냅니다.`,
    ],
  },
  {
    name: '된장찌개',
    keywords: ['된장찌개', '된장찌게', '된장국'],
    core: ['된장', '두부', '애호박', '감자'],
    optional: ['양파', '대파', '버섯', '콩나물', '멸치'],
    seasonings: ['마늘', '국간장', '물'],
    time: 20,
    difficulty: '쉬움',
    tip: '된장은 체에 걸러 풀면 국물이 맑고 덩어리 없이 부드러워요.',
    steps: (c) => [
      `${[c.ing('감자'), c.ing('애호박'), c.list(['양파', '버섯'])].filter(Boolean).join('·')}은(는) 한 입 크기로 썰고 ${c.ing('두부')}는(는) 큼직하게 썹니다.`,
      `냄비에 ${c.ing('물')} 600ml와 ${c.has('멸치') ? `${c.ing('멸치')}과(와) 다시마` : '다시마'}를 넣고 8분 끓여 육수를 냅니다.`,
      `${c.ing('된장')} 2큰술을 체에 걸러 풀고 ${c.ing('감자')}을(를) 먼저 넣어 5분 끓입니다.`,
      `${[c.ing('애호박'), c.ing('두부'), c.list(['양파', '버섯', '콩나물'])].filter(Boolean).join('·')}을(를) 넣고 5분 더 끓입니다.`,
      `${c.ing('국간장')}으로 간을 맞추고${c.has('대파') ? ` ${c.ing('대파')}와` : ''} ${c.ing('마늘')}을(를) 넣어 한소끔 끓여 마무리합니다.`,
    ],
  },
  {
    name: '김치찌개',
    keywords: ['김치찌개', '김치찌게', '김치찌게찌개'],
    core: ['김치', '돼지고기', '두부'],
    optional: ['대파', '양파', '버섯', '라면'],
    seasonings: ['고춧가루', '마늘', '국간장', '물'],
    time: 25,
    difficulty: '쉬움',
    tip: '김치를 먼저 기름에 볶아야 신맛이 줄고 국물이 깊어져요.',
    steps: (c) => [
      `${c.ing('김치')}은(는) 한 입 크기로 썰고 ${c.ing('돼지고기')}는(는) 한 입 크기로 썹니다.`,
      `냄비에 기름을 두르고 ${c.ing('돼지고기')}을(를) 볶다가 ${c.ing('김치')}을(를) 넣어 3분 더 볶습니다.`,
      `${c.ing('물')} 500ml를 붓고 ${c.ing('고춧가루')} 1큰술, ${c.ing('마늘')} 1/2큰술을 넣어 15분 끓입니다.`,
      `${[c.ing('두부'), c.list(['대파', '양파', '버섯'])].filter(Boolean).join('·')}을(를) 넣고 5분 더 끓입니다.`,
      `${c.ing('국간장')}으로 간을 맞추고 ${c.has('라면') ? `${c.ing('라면')} 사리를 넣어 2분 더 끓여 ` : ''}완성합니다.`,
    ],
  },
  {
    name: '계란말이',
    keywords: ['계란말이', '달걀말이', '계란마리'],
    core: ['계란', '대파'],
    optional: ['당근', '양파', '맛살', '치즈', '김'],
    seasonings: ['소금', '식용유'],
    time: 10,
    difficulty: '쉬움',
    tip: '약불에서 얇게 부쳐 조금씩 말아야 모양이 예쁘게 나와요.',
    steps: (c) => [
      `${c.ing('계란')}을(를) 볼에 풀고 ${c.list(['대파', '당근', '양파', '맛살'])}을(를) 잘게 다져 넣습니다.`,
      `${c.ing('소금')} 한 꼬집과 ${c.ing('간장')} 1/2작은술을 넣어 고루 섞고 체에 거릅니다.`,
      `약불로 달군 팬에 ${c.ing('식용유')}를 얇게 두르고 계란물을 부어 반쯤 익으면 한쪽부터 말아줍니다.`,
      `말린 계란을 한쪽으로 밀고 남은 계란물을 다시 부어 겹겹이 말아냅니다.`,
      `한 김 식힌 뒤 도톰하게 썰어 담아냅니다.`,
    ],
  },
  {
    name: '두부김치',
    keywords: ['두부김치', '두부김치볶음'],
    core: ['두부', '김치'],
    optional: ['돼지고기', '대파', '양파'],
    seasonings: ['참기름', '고춧가루', '마늘', '소금'],
    time: 15,
    difficulty: '쉬움',
    tip: '두부는 끓는 물에 1분 데친 뒤 물기를 빼면 부서지지 않고 잡내도 없어요.',
    steps: (c) => [
      `${c.ing('두부')}는(는) 도톰하게 썰어 끓는 물에 1분 데친 뒤 물기를 뺍니다.`,
      `팬에 ${c.has('돼지고기') ? `${c.ing('돼지고기')}을(를) 먼저 볶고 ` : ''}${c.ing('김치')}을(를) 넣어 센 불에서 3분 볶습니다.`,
      `${c.ing('고춧가루')} 1/2큰술, ${c.ing('마늘')} 1/2큰술${c.has('양파') ? `, ${c.ing('양파')}` : ''}을(를) 넣어 자작하게 볶아냅니다.`,
      `그릇에 ${c.ing('두부')}를 담고 볶은 김치를 옆에 올립니다.`,
      `${c.ing('참기름')}을 두르고${c.has('대파') ? ` ${c.ing('대파')}를 송송 뿌려` : ' 통깨를 뿌려'} 완성합니다.`,
    ],
  },
  {
    name: '떡볶이',
    keywords: ['떡볶이', '국물떡볶이', '떡복이'],
    core: ['떡', '어묵', '고추장'],
    optional: ['양파', '대파', '계란', '라면', '치즈'],
    seasonings: ['설탕', '물'],
    time: 20,
    difficulty: '쉬움',
    tip: '설탕 대신 올리고당을 쓰면 윤기가 나고 덜 달아요.',
    steps: (c) => [
      `${c.ing('떡')}은(는) 미지근한 물에 10분 불려 말랑하게 준비합니다.`,
      `냄비에 ${c.ing('물')} 400ml를 붓고 ${c.ing('고추장')} 2.5큰술, ${c.ing('올리고당')} 2큰술을 풀어 끓입니다.`,
      `${c.ing('떡')}과 ${c.ing('어묵')}을(를) 넣고 중불에서 8분 끓이며 저어줍니다.`,
      `${c.list(['양파', '대파']) ? `${c.list(['양파', '대파'])}를 넣고 ` : ''}양념이 걸쭉해질 때까지 2분 더 끓입니다.`,
      `${c.has('치즈') ? `${c.ing('치즈')}를 올려 녹이고 ` : ''}${c.has('라면') ? `${c.ing('라면')} 사리를 넣어 2분 더 끓여 ` : ''}완성합니다.`,
    ],
  },
  {
    name: '카레라이스',
    keywords: ['카레라이스', '카레', '카레밥'],
    core: ['밥', '카레가루', '감자', '양파', '당근'],
    optional: ['돼지고기', '닭고기', '스팸', '버섯'],
    seasonings: ['물', '식용유'],
    time: 30,
    difficulty: '쉬움',
    tip: '카레는 하루 지나면 더 맛있어요. 물을 너무 많이 넣지 말고 10분 졸여 농도를 맞추세요.',
    steps: (c) => [
      `${c.ing('감자')}·${c.ing('양파')}·${c.ing('당근')}은(는) 깍둑썰기합니다.`,
      `냄비에 ${c.ing('식용유')}를 두르고${c.list(['돼지고기', '닭고기', '스팸']) ? ` ${c.list(['돼지고기', '닭고기', '스팸'])}을(를) 볶다가` : ''} 채소를 넣고 3분 더 볶습니다.`,
      `${c.ing('물')} 600ml를 붓고 감자가 익을 때까지 12분 끓입니다.`,
      `불을 끄고 ${c.ing('카레가루')}을(를) 풀어 넣은 뒤 약불에서 5분간 저어가며 걸쭉하게 끓입니다.`,
      `따뜻한 ${c.ing('밥')} 위에 카레를 끼얹어 완성합니다.`,
    ],
  },
  {
    name: '참치마요덮밥',
    keywords: ['참치마요', '참치마요덮밥', '참치덮밥'],
    core: ['참치캔', '마요네즈', '밥'],
    optional: ['계란', '김', '대파', '양파', '치즈'],
    seasonings: ['간장', '참기름', '후추'],
    time: 10,
    difficulty: '쉬움',
    tip: '참치 기름을 빼고 마요네즈에 간장 1작은술을 섞으면 훨씬 감칠맛이 나요.',
    steps: (c) => [
      `${c.ing('참치캔')}은(는) 기름을 꽉 짜고 ${c.ing('마요네즈')} 2큰술, ${c.ing('간장')} 1작은술, ${c.ing('후추')} 약간과 섞습니다.`,
      `${c.ing('밥')}은(는) 따뜻하게 담고 ${c.ing('참기름')}을 살짝 둘러 밑간합니다.`,
      `${c.has('계란') ? `${c.ing('계란')} 프라이를 만들고 ` : ''}밥 위에 참치마요${c.list(['양파', '대파']) ? `와 ${c.list(['양파', '대파'])}` : ''}를 올립니다.`,
      `${c.has('김') ? `${c.ing('김')}을(를) 부숴 뿌려 완성합니다.` : '통깨를 뿌려 완성합니다.'}`,
    ],
  },
  {
    name: '스팸마요덮밥',
    keywords: ['스팸마요', '스팸덮밥', '스팸마요덮밥'],
    core: ['스팸', '마요네즈', '밥', '계란'],
    optional: ['김', '대파', '치즈'],
    seasonings: ['간장', '참기름', '후추'],
    time: 12,
    difficulty: '쉬움',
    tip: '스팸을 먼저 노릇하게 구워야 기름이 빠지고 고소해져요.',
    steps: (c) => [
      `${c.ing('스팸')}은(는) 도톰하게 썰어 팬에 노릇하게 굽습니다.`,
      `${c.ing('밥')}에 ${c.ing('참기름')}과 ${c.ing('간장')} 1/2큰술을 넣어 비빕니다.`,
      `${c.ing('계란')}을(를) 반숙 프라이로 부칩니다.`,
      `밥 위에 스팸과 계란을 올리고 ${c.ing('마요네즈')}을(를) 뿌립니다.`,
      `${c.has('김') ? `${c.ing('김')} 가루와 ` : ''}${c.ing('대파')}를 올려 완성합니다.`,
    ],
  },
  {
    name: '제육볶음',
    keywords: ['제육볶음', '제육', '돼지고기볶음'],
    core: ['돼지고기', '고추장', '양파', '대파'],
    optional: ['당근', '양배추', '버섯', '치즈'],
    seasonings: ['고춧가루', '마늘', '설탕', '간장', '참기름'],
    time: 20,
    difficulty: '보통',
    tip: '고기는 키친타월로 핏물을 닦고 양념에 10분 재워야 부드럽고 잡내가 없어요.',
    steps: (c) => [
      `${c.ing('돼지고기')}는(는) 한 입 크기로 썰고 ${[c.ing('양파'), c.list(['당근', '양배추'])].filter(Boolean).join('·')}은(는) 굵게 채 썹니다.`,
      `${c.ing('고추장')} 2큰술, ${c.ing('고춧가루')} 1큰술, ${c.ing('간장')} 1큰술, ${c.ing('설탕')} 1큰술, ${c.ing('마늘')} 1큰술로 양념을 만듭니다.`,
      `고기에 양념을 버무려 10분 재웁니다.`,
      `센 불로 달군 팬에 고기를 먼저 볶다가 채소를 넣어 5분간 더 볶습니다.`,
      `${c.ing('대파')}와 ${c.ing('참기름')}을 넣어 마무리하고 깨를 뿌려냅니다.`,
    ],
  },
  {
    name: '토마토파스타',
    keywords: ['토마토파스타', '토마토스파게티', '토마토소스파스타'],
    core: ['스파게티면', '토마토', '양파', '마늘'],
    optional: ['베이컨', '버섯', '치즈', '바질'],
    seasonings: ['올리브유', '소금', '후추'],
    time: 25,
    difficulty: '보통',
    tip: '양파를 충분히 볶아 단맛을 내야 소스가 밍밍하지 않아요.',
    steps: (c) => [
      `끓는 물에 ${c.ing('소금')}을 넣고 ${c.ing('스파게티면')}을(를) 삶습니다(면수 1국자 보관).`,
      `팬에 ${c.ing('올리브유')}를 두르고 다진 ${c.ing('마늘')}과 채 썬 ${c.ing('양파')}를 4분 볶아 단맛을 냅니다.`,
      `${c.has('베이컨') ? `${c.ing('베이컨')}을(를) 넣어 바삭하게 볶고 ` : ''}${c.ing('토마토')}를 넣어 7분 끓여 소스를 만듭니다.`,
      `삶은 면과 면수 3큰술을 넣고 1분 더 볶아 소스를 입힙니다.`,
      `${c.ing('소금')}·${c.ing('후추')}로 간을 맞추고 ${c.has('치즈') ? `${c.ing('치즈')}와 ` : ''}${c.has('바질') ? `${c.ing('바질')}를 ` : ''}올려 완성합니다.`,
    ],
  },
  {
    name: '크림파스타',
    keywords: ['크림파스타', '크림스파게티', '까르보나라', '카르보나라'],
    core: ['스파게티면', '우유', '마늘'],
    optional: ['베이컨', '양파', '버섯', '치즈', '생크림'],
    seasonings: ['버터', '소금', '후추'],
    time: 20,
    difficulty: '보통',
    tip: '우유만 쓸 때는 치즈 1장을 넣으면 크림처럼 걸쭉해져요. 끓이면 분리되니 약불에서만 저으세요.',
    steps: (c) => [
      `끓는 물에 ${c.ing('소금')}을 넣고 ${c.ing('스파게티면')}을(를) 삶아 건집니다(면수 1국자 보관).`,
      `팬에 ${c.ing('버터')}를 녹이고 ${c.ing('마늘')}과${c.list(['베이컨', '양파', '버섯']) ? ` ${c.list(['베이컨', '양파', '버섯'])}을(를)` : ' 채소를'} 볶습니다.`,
      `${c.has('생크림') ? `${c.ing('생크림')}` : `${c.ing('우유')}`} 200ml를 붓고 약불에서 데웁니다(끓이지 않기).`,
      `면과 면수 2큰술을 넣고 소스가 면에 고루 코팅되게 버무립니다.`,
      `${c.ing('소금')}·${c.ing('후추')}로 간하고 ${c.has('치즈') ? `${c.ing('치즈')}를 녹여 ` : ''}완성합니다.`,
    ],
  },
  {
    name: '미역국',
    keywords: ['미역국', '소고기미역국'],
    core: ['미역', '국간장'],
    optional: ['소고기', '마늘', '참기름'],
    seasonings: ['물', '소금'],
    time: 25,
    difficulty: '쉬움',
    tip: '불린 미역을 참기름에 볶아야 국물이 진하고 비린내가 없어요.',
    steps: (c) => [
      `${c.ing('미역')}은(는) 찬물에 10분 불려 물기를 꽉 짜고 먹기 좋게 썹니다.`,
      `냄비에 ${c.ing('참기름')}을 두르고 ${c.has('소고기') ? `${c.ing('소고기')}와 ` : ''}미역을 3분 볶습니다.`,
      `${c.ing('물')} 700ml를 붓고 ${c.ing('국간장')} 1큰술을 넣어 15분 끓입니다.`,
      `${c.ing('마늘')}을 넣고 ${c.ing('소금')}으로 간을 맞춰 3분 더 끓입니다.`,
      `그릇에 담아 따뜻하게 드세요.`,
    ],
  },
  {
    name: '콩나물국',
    keywords: ['콩나물국', '콩나물해장국', '콩나물국밥'],
    core: ['콩나물', '대파'],
    optional: ['마늘', '국간장', '계란'],
    seasonings: ['소금', '물'],
    time: 15,
    difficulty: '쉬움',
    tip: '뚜껑을 열고 끓여야 콩나물 비린내가 날아가요.',
    steps: (c) => [
      `${c.ing('콩나물')}은(는) 씻어 물기를 빼고 ${c.ing('대파')}는(는) 송송 썹니다.`,
      `냄비에 ${c.ing('물')} 600ml를 끓이고 콩나물과 ${c.ing('마늘')}을 넣어 7분 끓입니다.`,
      `${c.ing('국간장')} 1큰술과 ${c.ing('소금')}으로 간을 맞춥니다.`,
      `${c.has('계란') ? `${c.ing('계란')}을(를) 풀어 넣어 1분 익히고 ` : ''}${c.ing('대파')}를 올려 마무리합니다.`,
    ],
  },
  {
    name: '비빔밥',
    keywords: ['비빔밥', '돌솥비빔밥'],
    core: ['밥', '계란', '고추장'],
    optional: ['콩나물', '시금치', '애호박', '당근', '버섯', '소고기', '김'],
    seasonings: ['참기름', '마늘', '소금'],
    time: 25,
    difficulty: '보통',
    tip: '나물은 각각 따로 무쳐야 색과 맛이 살아요.',
    steps: (c) => [
      `${c.list(['콩나물', '시금치', '애호박', '당근', '버섯']) || '집에 있는 채소'}은(는) 각각 데치거나 볶아 ${c.ing('소금')}·${c.ing('마늘')}로 간합니다.`,
      `${c.has('소고기') ? `${c.ing('소고기')}는(는) ${c.ing('간장')} 양념에 볶아 ` : ''}${c.ing('계란')} 프라이를 만듭니다.`,
      `따뜻한 ${c.ing('밥')}에 나물을 돌려 담고 ${c.ing('고추장')} 1.5큰술과 ${c.ing('참기름')}을 올립니다.`,
      `${c.has('김') ? `${c.ing('김')} 가루를 뿌리고 ` : ''}계란 프라이를 올려 비벼 드세요.`,
    ],
  },
  {
    name: '라면',
    keywords: ['라면', '라멘', '짜파게티', '너구리'],
    core: ['라면'],
    optional: ['계란', '대파', '치즈', '김치', '떡', '어묵'],
    seasonings: ['물'],
    time: 7,
    difficulty: '쉬움',
    tip: '물 500ml(스프 1봉 기준)를 정확히 맞추면 가장 맛있어요. 계란은 마지막 1분에 넣으세요.',
    steps: (c) => [
      `냄비에 ${c.ing('물')} 500ml를 끓입니다.`,
      `${c.has('떡') ? `${c.ing('떡')}과 ` : ''}${c.has('김치') ? `${c.ing('김치')}를 먼저 넣고 ` : ''}${c.ing('라면')}과 수프를 넣어 3분 끓입니다.`,
      `${c.has('계란') ? `${c.ing('계란')}을(를) 넣고 1분 더 끓입니다.` : '면이 풀어지면 1분 더 끓입니다.'}`,
      `${c.has('대파') ? `${c.ing('대파')}와 ` : ''}${c.has('치즈') ? `${c.ing('치즈')}를 올려 ` : ''}불을 끄고 드세요.`,
    ],
  },
  {
    name: '김치전',
    keywords: ['김치전', '김치부침개', '부침개'],
    core: ['김치', '밀가루'],
    optional: ['부침가루', '계란', '대파', '당근', '오징어'],
    seasonings: ['식용유', '물', '소금'],
    time: 15,
    difficulty: '쉬움',
    tip: '반죽은 되직하게 만들어야 바삭해요. 김치 국물을 넣으면 간이 맞습니다.',
    steps: (c) => [
      `${c.ing('김치')}은(는) 잘게 썰고 ${c.has('부침가루') ? `${c.ing('부침가루')}` : `${c.ing('밀가루')}`} 1컵을 준비합니다.`,
      `김치 국물 3큰술, ${c.ing('물')} 1/2컵${c.has('계란') ? `, ${c.ing('계란')}` : ''}을 넣어 되직하게 반죽합니다.`,
      `${c.list(['대파', '당근']) ? `채 썬 ${c.list(['대파', '당근'])}을(를) ` : ''}반죽에 섞습니다.`,
      `팬에 ${c.ing('식용유')}를 넉넉히 두르고 반죽을 펴 올려 중불에서 앞뒤로 노릇하게 부칩니다.`,
      `한 김 식혀 먹기 좋게 잘라 담아냅니다.`,
    ],
  },
  {
    name: '어묵볶음',
    keywords: ['어묵볶음', '오뎅볶음', '어묵조림'],
    core: ['어묵', '대파'],
    optional: ['양파', '고추', '당근'],
    seasonings: ['간장', '올리고당', '고춧가루', '식용유'],
    time: 10,
    difficulty: '쉬움',
    tip: '어묵을 끓는 물에 30초 데치면 기름과 잡내가 빠져요.',
    steps: (c) => [
      `${c.ing('어묵')}은(는) 끓는 물에 30초 데쳐 물기를 빼고 먹기 좋게 썹니다.`,
      `${c.ing('간장')} 2큰술, ${c.ing('올리고당')} 1큰술, ${c.ing('고춧가루')} 1/2큰술로 양념을 만듭니다.`,
      `팬에 ${c.ing('식용유')}를 두르고${c.list(['양파', '당근', '고추']) ? ` ${c.list(['양파', '당근', '고추'])}을(를) 볶다가` : ''} 어묵을 넣습니다.`,
      `양념을 넣고 센 불에서 3분 볶아 윤기가 나게 한 뒤 ${c.ing('대파')}를 넣어 마무리합니다.`,
    ],
  },
  {
    name: '라볶이',
    keywords: ['라볶이', '라면떡볶이'],
    core: ['떡', '라면', '고추장'],
    optional: ['어묵', '양파', '대파', '계란', '치즈'],
    seasonings: ['설탕', '물'],
    time: 18,
    difficulty: '쉬움',
    tip: '떡을 먼저 5분 끓이고 라면은 마지막 3분에 넣어야 불지 않아요.',
    steps: (c) => [
      `${c.ing('떡')}은(는) 물에 불려 두고 ${c.ing('고추장')} 2.5큰술, ${c.ing('올리고당')} 2큰술을 풀어 양념장을 만듭니다.`,
      `냄비에 ${c.ing('물')} 500ml와 양념장을 넣고 끓입니다.`,
      `${c.ing('떡')}과${c.has('어묵') ? ` ${c.ing('어묵')}` : ''}을(를) 넣어 5분 끓입니다.`,
      `${c.ing('라면')}과 수프 절반을 넣고 3분 더 끓입니다.`,
      `${c.list(['양파', '대파']) ? `${c.list(['양파', '대파'])}를 넣고 ` : ''}${c.has('치즈') ? `${c.ing('치즈')}를 올려 ` : ''}마무리합니다.`,
    ],
  },
];

/* ------------------------------------------------------------------ */
/* 이름으로 음식을 못 찾았을 때의 범용 생성                             */
/* ------------------------------------------------------------------ */

type DishCategory = 'rice' | 'soup' | 'stew' | 'noodle' | 'pasta' | 'stirfry' | 'grill' | 'salad' | 'pancake';

const NAME_INGREDIENT_HINTS: Array<{ pattern: RegExp; token: string }> = [
  { pattern: /김치/, token: '김치' },
  { pattern: /계란|달걀|에그/, token: '계란' },
  { pattern: /치즈/, token: '치즈' },
  { pattern: /참치/, token: '참치캔' },
  { pattern: /스팸/, token: '스팸' },
  { pattern: /햄|소시지/, token: '햄' },
  { pattern: /두부/, token: '두부' },
  { pattern: /떡/, token: '떡' },
  { pattern: /라면|라멘/, token: '라면' },
  { pattern: /마요/, token: '마요네즈' },
  { pattern: /카레/, token: '카레가루' },
  { pattern: /짜장|춘장/, token: '짜장' },
  { pattern: /크림/, token: '우유' },
  { pattern: /토마토/, token: '토마토' },
  { pattern: /불고기/, token: '소고기' },
  { pattern: /제육|돼지/, token: '돼지고기' },
  { pattern: /닭|치킨/, token: '닭고기' },
  { pattern: /새우/, token: '새우' },
  { pattern: /오징어/, token: '오징어' },
  { pattern: /버섯/, token: '버섯' },
  { pattern: /파스타|스파게티/, token: '스파게티면' },
  { pattern: /국수|우동|소면|냉면|쫄면/, token: '국수' },
  { pattern: /밥|리조또|죽/, token: '밥' },
  { pattern: /어묵|오뎅/, token: '어묵' },
  { pattern: /만두/, token: '만두' },
  { pattern: /미역/, token: '미역' },
  { pattern: /콩나물/, token: '콩나물' },
];

function inferCategory(name: string): DishCategory {
  if (/볶음밥|덮밥|비빔밥|카레|오므라이스|리조또|죽/.test(name)) return 'rice';
  if (/찌개|전골|짜글이|스튜|찜/.test(name)) return 'stew';
  if (/국|탕|스프/.test(name)) return 'soup';
  if (/파스타|스파게티|알리오|크림소스|링귀니/.test(name)) return 'pasta';
  if (/국수|우동|라면|짜장|짬뽕|냉면|쫄면|칼국수|면/.test(name)) return 'noodle';
  if (/무침|샐러드/.test(name)) return 'salad';
  if (/전|부침개|부침/.test(name)) return 'pancake';
  if (/구이|스테이크|갈비/.test(name)) return 'grill';
  return 'stirfry';
}

function inferDishDef(dishName: string): DishDef {
  const category = inferCategory(dishName);
  const inferred: string[] = [];
  NAME_INGREDIENT_HINTS.forEach(({ pattern, token }) => {
    if (pattern.test(dishName) && !inferred.includes(token)) inferred.push(token);
  });

  const baseByCategory: Record<DishCategory, string[]> = {
    rice: ['밥'],
    soup: ['대파'],
    stew: ['두부'],
    noodle: ['국수'],
    pasta: ['스파게티면'],
    stirfry: [],
    grill: [],
    salad: [],
    pancake: ['밀가루'],
  };

  const core = Array.from(new Set([...inferred, ...baseByCategory[category]]));
  if (core.length === 0) core.push('대파');

  const seasonings =
    category === 'soup' || category === 'stew'
      ? ['물', '국간장', '마늘', '고춧가루']
      : category === 'pasta'
      ? ['올리브유', '소금', '후추']
      : ['간장', '마늘', '참기름', '식용유', '소금'];

  const main = core[0];
  const side = core.slice(1).join('·') || '채소';

  const stepsByCategory: Record<DishCategory, string[]> = {
    rice: [
      `${main}은(는) 따뜻하게 준비하고 ${side}은(는) 먹기 좋게 다집니다.`,
      `팬에 기름을 두르고 ${side}을(를) 볶다가 ${main}을(를) 넣어 고슬고슬하게 볶습니다.`,
      `간장·소금으로 간을 맞춰 ${dishName}에 어울리는 맛을 냅니다.`,
      `그릇에 담고 계란이나 김을 올려 완성합니다.`,
    ],
    soup: [
      `${side}은(는) 손질하고 ${main}은(는) 먹기 좋은 크기로 썹니다.`,
      `냄비에 물 600ml를 끓여 육수 맛을 냅니다.`,
      `${main}과 ${side}을(를) 넣고 10분 끓입니다.`,
      `국간장·소금으로 간을 맞추고 대파를 넣어 마무리합니다.`,
    ],
    stew: [
      `${main}과 ${side}을(는) 한 입 크기로 썰어 준비합니다.`,
      `냄비에 물 500ml를 붓고 양념(고춧가루·간장·마늘)을 풀어 끓입니다.`,
      `${main}을(를) 먼저 넣어 8분 끓인 뒤 ${side}을(를) 넣고 5분 더 끓입니다.`,
      `간을 보고 대파를 올려 완성합니다.`,
    ],
    noodle: [
      `끓는 물에 면을 삶아 건지고 면수 1국자를 남깁니다.`,
      `팬에 기름과 마늘을 볶아 향을 냅니다.`,
      `${main}과 ${side}을(를) 넣고 2분 볶습니다.`,
      `면과 면수를 넣고 양념을 더해 1분 버무려 완성합니다.`,
    ],
    pasta: [
      `끓는 물에 소금을 넣고 면을 삶습니다(면수 1국자 보관).`,
      `팬에 올리브유와 마늘을 볶아 향을 냅니다.`,
      `${main}과 ${side}을(를) 넣고 소스를 만듭니다.`,
      `면과 면수를 넣고 버무려 간을 맞춰 완성합니다.`,
    ],
    stirfry: [
      `${main}은(는) 먹기 좋은 크기로 썰고 ${side}은(는) 채 썹니다.`,
      `센 불로 달군 팬에 기름을 두르고 ${main}을(를) 먼저 볶습니다.`,
      `${side}을(를) 넣고 3분 더 볶으며 간장·설탕으로 간을 맞춥니다.`,
      `마지막에 참기름과 통깨를 둘러 완성합니다.`,
    ],
    grill: [
      `${main}은(는) 키친타월로 물기를 닦고 먹기 좋게 썹니다.`,
      `간장·마늘·설탕으로 양념을 만들어 10분 재웁니다.`,
      `달군 팬이나 그릴에 올려 앞뒤로 노릇하게 굽습니다.`,
      `${side}을(를) 곁들여 담아냅니다.`,
    ],
    salad: [
      `${main}과 ${side}을(는) 씻어 물기를 빼고 먹기 좋게 썹니다.`,
      `간장·식초·참기름으로 드레싱을 만듭니다.`,
      `재료를 볼에 담고 드레싱을 끼얹어 가볍게 버무립니다.`,
      `통깨를 뿌려 완성합니다.`,
    ],
    pancake: [
      `${main}은(는) 잘게 썰어 준비합니다.`,
      `${side}과 물을 섞어 되직한 반죽을 만듭니다.`,
      `팬에 기름을 두르고 반죽을 펴 올려 중불에서 부칩니다.`,
      `앞뒤로 노릇하게 익혀 먹기 좋게 잘라냅니다.`,
    ],
  };

  return {
    name: dishName,
    keywords: [dishName],
    core,
    optional: [],
    seasonings,
    time: category === 'soup' || category === 'stew' ? 25 : 20,
    difficulty: '쉬움',
    tip: `${dishName}은(는) 간을 마지막에 맞추고, 재료를 미리 손질해 두면 조리 시간이 줄어요.`,
    steps: () => stepsByCategory[category],
  };
}

/* ------------------------------------------------------------------ */
/* 빌더                                                               */
/* ------------------------------------------------------------------ */

function findDishDef(dishName: string): DishDef {
  const target = norm(dishName);
  let bestDef: DishDef | null = null;
  let bestScore = 0;
  for (const def of DISHES) {
    for (const keyword of def.keywords) {
      const key = norm(keyword);
      if (!key) continue;
      const matched = target === key || target.includes(key) || key.includes(target);
      if (matched && key.length > bestScore) {
        bestDef = def;
        bestScore = key.length;
      }
    }
  }
  return bestDef || inferDishDef(dishName);
}

export function buildDishRecipe(
  desiredDish: string,
  inventory: FridgeItemLike[] = []
): DishRecipe | null {
  const cleanDish = String(desiredDish || '').trim().replace(/\s+/g, ' ');
  if (!cleanDish) return null;

  const def = findDishDef(cleanDish);
  const items = (inventory || [])
    .filter((item) => item && typeof item.name === 'string' && item.name.trim())
    .map((item) => ({ ...item, name: item.name.trim() }));

  const findStock = (token: string): FridgeItemLike | null => {
    if (token === '물') return null;
    const aliases = ALIASES[token] || [token];
    for (const item of items) {
      if (aliases.some((alias) => matchesAlias(item.name, alias))) return item;
    }
    return null;
  };

  const findSubstitute = (token: string): { item: FridgeItemLike; candidate: string } | null => {
    const candidates = SUBSTITUTES[token] || [];
    for (const candidate of candidates) {
      const aliases = ALIASES[candidate] || [candidate];
      for (const item of items) {
        if (aliases.some((alias) => matchesAlias(item.name, alias))) {
          return { item, candidate };
        }
      }
    }
    return null;
  };

  const cache = new Map<string, Resolved>();

  const resolve = (token: string): Resolved => {
    const cached = cache.get(token);
    if (cached) return cached;

    let resolved: Resolved;
    if (token === '물') {
      resolved = { display: '물', kind: 'staple' };
    } else {
      const stock = findStock(token);
      if (stock) {
        resolved = { display: stock.name, kind: 'stock', stockName: stock.name, status: stock.status };
      } else {
        const sub = findSubstitute(token);
        if (sub) {
          resolved = {
            display: sub.item.name,
            kind: 'sub',
            stockName: sub.item.name,
            status: sub.item.status,
            note: `${sub.item.name}(으)로 대신`,
          };
        } else if (isStaple(token)) {
          resolved = { display: token, kind: 'staple' };
        } else {
          resolved = { display: token, kind: 'missing' };
        }
      }
    }
    cache.set(token, resolved);
    return resolved;
  };

  const allTokens = Array.from(new Set([...def.core, ...def.optional, ...def.seasonings]));

  const substitutions: DishSubstitution[] = [];
  allTokens.forEach((token) => {
    const res = resolve(token);
    if (res.kind === 'sub' && res.stockName) {
      substitutions.push({
        required: token,
        use: res.stockName,
        note: `${token} 대신 ${res.stockName}`,
      });
    }
  });

  const usedFromFridge: string[] = [];
  allTokens.forEach((token) => {
    const res = resolve(token);
    if ((res.kind === 'stock' || res.kind === 'sub') && res.stockName) {
      if (!usedFromFridge.includes(res.stockName)) usedFromFridge.push(res.stockName);
    }
  });

  const missing: string[] = [];
  def.core.forEach((token) => {
    const res = resolve(token);
    if (res.kind === 'missing' && !missing.includes(token)) missing.push(token);
  });

  const usedExpiring = items
    .filter((item) => usedFromFridge.includes(item.name) && isExpiring(item.status))
    .map((item) => item.name);

  const coreSatisfied = def.core.filter((token) => resolve(token).kind !== 'missing').length;
  const matchRate =
    def.core.length > 0 ? Math.round((coreSatisfied / def.core.length) * 100) : 100;

  const ctx: DishContext = {
    ing: (token) => resolve(token).display,
    has: (token) => resolve(token).kind !== 'missing',
    list: (tokens) => {
      const picked = tokens
        .map((token) => resolve(token))
        .filter((res) => res.kind !== 'missing')
        .map((res) => res.display);
      return Array.from(new Set(picked)).join('·');
    },
    dish: def.name,
    main: () => resolve(def.core[0]).display,
  };

  const steps = def.steps(ctx).filter(Boolean).map(polishKorean);

  const ingredientLines: string[] = [];
  def.core.forEach((token) => {
    const res = resolve(token);
    const qty = QUANTITY_HINT[token] || '적당량';
    if (res.kind === 'sub') {
      ingredientLines.push(`${token} ${qty} → ${res.display}(으)로 대체`);
    } else {
      ingredientLines.push(`${res.display} ${qty}`);
    }
  });
  def.optional.forEach((token) => {
    const res = resolve(token);
    if (res.kind === 'stock' || res.kind === 'sub') {
      ingredientLines.push(`${res.display} ${QUANTITY_HINT[token] || '약간'} (선택)`);
    }
  });
  if (def.seasonings.length > 0) {
    const seasonings = def.seasonings
      .filter((token) => token !== '물')
      .map((token) => resolve(token).display);
    if (seasonings.length > 0) {
      ingredientLines.push(`${Array.from(new Set(seasonings)).join('·')} 적당량`);
    }
  }

  // 같은 재료가 주재료와 선택 재료에 중복으로 표시되지 않게 정리
  const seenIngredient = new Set<string>();
  const dedupedIngredients = ingredientLines.filter((line) => {
    const name = line.split(' ')[0];
    if (seenIngredient.has(name)) return false;
    seenIngredient.add(name);
    return true;
  });

  const introParts: string[] = [
    usedFromFridge.length > 0
      ? `냉장고 재료 ${usedFromFridge.length}가지 활용`
      : '기본 양념 + 새로 살 재료로 조리',
  ];
  if (substitutions.length > 0) introParts.push(`대체 ${substitutions.length}가지`);
  introParts.push(missing.length > 0 ? `${missing.length}가지만 더 사면 완성` : '재료 충분');
  if (usedExpiring.length > 0) introParts.push(`${usedExpiring[0]} 먼저 소진`);

  return {
    dishName: def.name,
    title: def.name,
    intro: introParts.join(' · '),
    usedFromFridge: usedFromFridge.slice(0, 12),
    substitutions: substitutions.slice(0, 6),
    missingIngredientsToBuy: missing.slice(0, 6),
    ingredients: dedupedIngredients.map(polishKorean).slice(0, 14),
    steps,
    estimatedTimeMinutes: def.time,
    difficulty: def.difficulty,
    chefTip: def.tip,
    matchRate,
    usedExpiringIngredients: usedExpiring.slice(0, 4),
    source: 'smart-chef',
  };
}

/**
 * Gemini가 만든 dishRecipe를 실제 재고와 대조해 정리한다.
 * - 대체 재료는 냉장고에 실제로 있는 것만 인정
 * - 부족 재료는 냉장고에 있는 품목 제거
 */
export function sanitizeDishRecipe(
  recipe: any,
  inventory: FridgeItemLike[] | null | undefined
): DishRecipe | null {
  if (!recipe || typeof recipe !== 'object') return null;
  const items = Array.isArray(inventory) ? inventory.filter((i) => i && i.name) : [];

  const hasInFridge = (name: string) => {
    if (!name) return false;
    const target = norm(name);
    return items.some((item) => {
      const stock = norm(item.name);
      return stock === target || stock.includes(target) || target.includes(stock);
    });
  };

  const substitutions = (Array.isArray(recipe.substitutions) ? recipe.substitutions : [])
    .map((sub: any) => ({
      required: String(sub?.required || sub?.need || '').trim(),
      use: String(sub?.use || sub?.replacement || '').trim(),
      note: sub?.note ? String(sub.note) : undefined,
    }))
    .filter((sub: DishSubstitution) => sub.required && sub.use && hasInFridge(sub.use))
    .slice(0, 6);

  const usedFromFridge = (Array.isArray(recipe.usedFromFridge) ? recipe.usedFromFridge : [])
    .map((name: any) => String(name).trim())
    .filter((name: string) => name && hasInFridge(name))
    .filter((name: string, index: number, arr: string[]) => arr.indexOf(name) === index)
    .slice(0, 12);

  const missing = (Array.isArray(recipe.missingIngredientsToBuy)
    ? recipe.missingIngredientsToBuy
    : [])
    .map((name: any) => String(name).trim())
    .filter((name: string) => name && !hasInFridge(name) && !isStaple(name))
    .filter((name: string, index: number, arr: string[]) => arr.indexOf(name) === index)
    .slice(0, 6);

  const ingredients = (Array.isArray(recipe.ingredients) ? recipe.ingredients : [])
    .map((line: any) => String(line).trim())
    .filter(Boolean)
    .slice(0, 14);

  const steps = (Array.isArray(recipe.steps) ? recipe.steps : [])
    .map((step: any) => String(step).trim())
    .filter(Boolean)
    .slice(0, 12);

  if (steps.length === 0) return null;

  const usedExpiring = items
    .filter((item) => usedFromFridge.includes(item.name) && isExpiring(item.status))
    .map((item) => item.name);

  const matchRateRaw = Number(recipe.matchRate);
  const matchRate = Number.isFinite(matchRateRaw)
    ? Math.max(0, Math.min(100, Math.round(matchRateRaw)))
    : Math.max(
        0,
        Math.min(
          100,
          Math.round(
            ((ingredients.length - missing.length) / Math.max(1, ingredients.length)) * 100
          )
        )
      );

  const difficulty = ['쉬움', '보통', '숙련'].includes(String(recipe.difficulty))
    ? (String(recipe.difficulty) as DishRecipe['difficulty'])
    : '쉬움';

  return {
    dishName: String(recipe.dishName || recipe.title || '').trim(),
    title: String(recipe.title || recipe.dishName || '').trim(),
    intro: String(recipe.intro || '').trim(),
    usedFromFridge,
    substitutions,
    missingIngredientsToBuy: missing,
    ingredients,
    steps,
    estimatedTimeMinutes: Number(recipe.estimatedTimeMinutes) > 0
      ? Number(recipe.estimatedTimeMinutes)
      : 20,
    difficulty,
    chefTip: recipe.chefTip ? String(recipe.chefTip) : undefined,
    matchRate,
    usedExpiringIngredients: usedExpiring.slice(0, 4),
    source: 'gemini',
  };
}
