import { GoogleGenAI } from '@google/genai';

/** Vercel Serverless Function: /api/* (health, analyze-fridge, generate-ingredient-image, tts) */
/* eslint-disable */

/* =====================================================================
 * '먹고 싶은 음식' 맞춤 레시피 엔진 (src/utils/dishRecipes.ts 와 동일 내용)
 * 서버리스 함수는 api 폴더 밖 파일 import 를 번들링하지 못해 이 파일에 함께 둔다.
 * ===================================================================== */
/**
 * "먹고 싶은 음식" 맞춤 레시피 엔진
 * - 사용자가 입력한 음식(desiredDish)을 기준으로 냉장고 보유 재료를 최대한 활용한 레시피를 만든다.
 * - 냉장고에 없는 재료는 (1) 보유 재료로 대체 가능하면 대체안을 제시하고, (2) 정말 없으면 부족 재료(장바구니)로 넘긴다.
 * - Gemini 키가 없을 때 서버(스마트 셰프 폴백)·개발 서버·클라이언트 로컬 폴백에서 공통으로 사용한다.
 * - 외부 의존성 없는 순수 TS 모듈이라 브라우저와 Node 어디서든 동작한다.
 */

interface FridgeItemLike {
  name: string;
  quantity?: string;
  expiryDate?: string;
  status?: string;
  itemType?: string;
}

interface DishSubstitution {
  required: string;
  use: string;
  note?: string;
}

interface DishRecipe {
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

/**
 * 밥은 늘 집에 있는 기본 상비 재료로 본다.
 * '김밥·볶음밥·초밥·주먹밥' 같은 완제품/요리명과 구분되도록, 단순한 밥 이름만 참으로 돌려준다.
 */
const PLAIN_RICE_NAMES = ['밥', '따뜻한밥', '공기밥', '찬밥', '흰밥', '쌀밥', '현미밥', '잡곡밥'];

function isPlainRice(raw?: string): boolean {
  const compact = (raw || '')
    .replace(/\(.*?\)/g, ' ')
    .replace(/\[.*?\]/g, ' ')
    .replace(/\d+(\.\d+)?\s*(개|알|구|공기|그릇|대접|인분|컵|스푼|큰술|작은술|g|kg|ml|L|리터)?/gi, ' ')
    .replace(/(약간|적당량|조금|한\s*꼬집|한|두|세|반)\s*(공기|그릇|대접)/g, ' ')
    .replace(/[·,\s]/g, '')
    .trim();
  if (!compact) return false;
  if (PLAIN_RICE_NAMES.includes(compact)) return true;
  return compact.endsWith('공기');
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

function buildDishRecipe(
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
function sanitizeDishRecipe(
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


/* ------------------------------------------------------------------ */
/* 밀키트·완제품 + 곁들임 한상 엔진 (src/utils/mealKitPairing.ts 와 동일 로직) */
/* 서버리스 번들 제약 때문에 이 파일 안에 그대로 인라인해 둔다.         */
/* 고칠 때는 src/utils/mealKitPairing.ts 와 함께 고칠 것.               */
/* ------------------------------------------------------------------ */
const mealKitEngine = (() => {
  interface MealKitItemLike {
    name: string;
    quantity?: string;
    expiryDate?: string;
    status?: string;
    itemType?: string;
  }

  interface MealKitSubstitution {
    required: string;
    use: string;
    note?: string;
  }

  interface MealKitPairing {
    kitName: string;
    kitKind: string; // '샌드위치' | '파스타' | '칼국수' | '만두' | '피자' | '돈까스' | '볶음밥' | '떡볶이' | '찌개·탕' | '밀키트'
    kitLabel: string; // '냉동 완제품' | '밀키트' | '완제품'
    title: string;
    intro: string;
    sideName: string;
    sideTimeMinutes: number;
    kitTimeMinutes: number;
    usedFromFridge: string[];
    substitutions: MealKitSubstitution[];
    missingIngredientsToBuy: string[];
    ingredients: string[];
    steps: string[];
    estimatedTimeMinutes: number;
    difficulty: '쉬움';
    chefTip: string;
    matchRate: number;
    usedExpiringIngredients: string[];
    optionCount: number;
    source: 'smart-chef';
  }

  /* ------------------------------------------------------------------ */
  /* 재료 매칭 규칙                                                       */
  /* ------------------------------------------------------------------ */

  const norm = (value: string) => value.replace(/\s+/g, '').toLowerCase();

  const PROCESSED_SUFFIXES = ['장', '가루', '소스', '액', '기름', '즙', '청', '잼', '드레싱'];

  const ALIASES: Record<string, string[]> = {
    방울토마토: ['방울토마토', '대추방울', '토마토'],
    계란: ['계란', '달걀', '메추리알'],
    김치: ['김치', '묵은지', '백김치', '열무김치', '총각김치', '파김치', '깍두기', '김치찜'],
    대파: ['대파', '쪽파', '실파', '파', '건파', '풋파'],
    양파: ['양파', '적양파', '자색양파'],
    오이: ['오이', '백오이'],
    양배추: ['양배추', '알배추', '채썬양배추'],
    당근: ['당근'],
    마요네즈: ['마요네즈', '마요'],
    발사믹식초: ['발사믹', '발사믹식초'],
    오리엔탈드레싱: ['오리엔탈', '오리엔탈드레싱'],
    올리브유: ['올리브유', '올리브오일'],
    참기름: ['참기름', '들기름'],
    식초: ['식초', '양조식초', '사과식초', '현미식초'],
    간장: ['간장', '진간장', '양조간장', '국간장'],
    김자반: ['김자반', '김가루', '조미김', '김'],
    밥: ['밥', '햇반', '즉석밥', '냉동밥', '쌀밥'],
    블루베리: ['블루베리'],
    요거트: ['요거트', '그릭요거트', '플레인요거트', '우유'],
    꿀: ['꿀', '올리고당', '매실액'],
    새송이버섯: ['새송이', '버섯'],
  };

  /** 사이드에 넣어도 부족 재료로 세지 않는 기본 양념 */
  const SIDE_STAPLES = [
    '소금',
    '설탕',
    '후추',
    '통깨',
    '깨소금',
    '식용유',
    '올리브유',
    '참기름',
    '간장',
    '식초',
    '마늘',
    '물',
    '꿀',
    '밥',
  ];

  function matchesAlias(stockName: string, alias: string): boolean {
    const stock = norm(stockName);
    const target = norm(alias);
    if (!stock || !target) return false;
    if (stock.length <= 1 || target.length <= 1) return stock === target;
    if (stock.includes(target)) {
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

  function josa(word: string, kind: '은는' | '을를' | '이가' | '으로로'): string {
    const w = word.trim();
    const final = hasFinalConsonant(w);
    if (kind === '은는') return `${w}${final ? '은' : '는'}`;
    if (kind === '을를') return `${w}${final ? '을' : '를'}`;
    if (kind === '이가') return `${w}${final ? '이' : '가'}`;
    return `${w}${final ? '으로' : '로'}`;
  }

  /* ------------------------------------------------------------------ */
  /* 1) 밀키트·완제품 감지                                               */
  /* ------------------------------------------------------------------ */

  interface KitKindDef {
    kind: string;
    pattern: RegExp;
    exclude?: RegExp;
    minutes: number;
    heatSteps: (kit: string) => string[];
  }

  const KIT_KINDS: KitKindDef[] = [
    {
      kind: '샌드위치',
      pattern: /샌드위치|치아바타|베이글|파니니|바게트샌드|핫도그|브리또|또띠아/,
      minutes: 5,
      heatSteps: (kit) => [
        `${josa(kit, '을를')} 포장 그대로 에어프라이어 180도에서 4~5분 데웁니다(에어프라이어가 없으면 전자레인지 1분 30초).`,
        `겉면이 살짝 바삭해지면 꺼내 1분 식힌 뒤 한입 크기로 자릅니다.`,
      ],
    },
    {
      kind: '파스타',
      pattern: /빠네|파스타|봉골레|알리오올리오|라자냐|리조또|그라탕/,
      exclude: /파스타면|스파게티면|링귀니면|파스타소스|소스|가루/,
      minutes: 8,
      heatSteps: (kit) => [
        `팬에 ${josa(kit, '을를')} 내용물째 붓고 물 2큰술을 넣어 뚜껑을 덮고 중약불에서 6~7분 데웁니다.`,
        `소스가 보글보글 끓으면 뚜껑을 열고 1분 더 졸여 농도를 맞춥니다.`,
      ],
    },
    {
      kind: '칼국수',
      pattern: /칼국수|수제비|우동|메밀국수|냉면/,
      exclude: /칼국수면|국수면|우동면|가루|메밀가루/,
      minutes: 8,
      heatSteps: (kit) => [
        `냄비에 물 600ml를 끓인 뒤 ${kit} 안의 면·건더기·액상 소스를 모두 넣습니다.`,
        `센 불에서 4~5분 끓여 면이 풀어지면 그릇에 옮겨 담습니다.`,
      ],
    },
    {
      kind: '만두',
      pattern: /만두|교자|군만두|찐만두|왕교자|물만두/,
      exclude: /만두피/,
      minutes: 8,
      heatSteps: (kit) => [
        `찜기에 물을 올리고 끓어오르면 ${josa(kit, '을를')} 넣어 7분 쪄냅니다(에어프라이어 180도 8분도 좋아요).`,
        `만두가 투명하게 익으면 꺼내 물기가 마르도록 1분 식힙니다.`,
      ],
    },
    {
      kind: '피자',
      pattern: /피자/,
      exclude: /피자치즈|피자소스/,
      minutes: 9,
      heatSteps: (kit) => [
        `${josa(kit, '을를')} 냉동 상태 그대로 에어프라이어 180도에 넣고 7~8분 굽습니다(예열했다면 6~7분).`,
        `가장자리가 노릇해지고 치즈가 끓으면 꺼내 6~8조각으로 자릅니다.`,
      ],
    },
    {
      kind: '돈까스',
      pattern: /돈까스|돈가스|치킨까스|탕수육|너겟|치킨텐더|감자튀김/,
      exclude: /소스|가루|양념|시즈닝/,
      minutes: 9,
      heatSteps: (kit) => [
        `${josa(kit, '을를')} 에어프라이어 190도에서 8분 굽고, 뒤집어 2~3분 더 굽습니다.`,
        `기름을 빼고 키친타월에 잠깐 올린 뒤 먹기 좋게 잘라 담습니다.`,
      ],
    },
    {
      kind: '볶음밥',
      pattern: /볶음밥|김치밥|오므라이스|카레라이스|컵밥/,
      exclude: /볶음밥용|밥$/,
      minutes: 5,
      heatSteps: (kit) => [
        `${josa(kit, '을를')} 뚜껑을 살짝 열고 전자레인지에 3분 돌립니다(팬에 볶아도 좋아요).`,
        `위아래를 한 번 섞어 고슬고슬하게 만든 뒤 그릇에 담습니다.`,
      ],
    },
    {
      kind: '떡볶이',
      pattern: /떡볶이|라볶이|로제떡볶이/,
      exclude: /떡볶이떡|떡$/,
      minutes: 8,
      heatSteps: (kit) => [
        `팬에 ${josa(kit, '을를')} 넣고 물 100ml를 부어 중불에서 5~6분, 소스가 걸쭉해질 때까지 끓입니다.`,
        `떡이 말랑해지면 불을 끄고 1분 두어 양념을 입힙니다.`,
      ],
    },
    {
      kind: '찌개·탕',
      pattern: /찌개|탕|전골|마라탕|짬뽕|육개장|갈비탕|삼계탕/,
      exclude: /소스|가루|양념/,
      minutes: 9,
      heatSteps: (kit) => [
        `냄비에 ${josa(kit, '을를')} 붓고 물 200ml를 넣어 센 불에서 끓입니다.`,
        `끓어오르면 중불로 줄여 6~7분 더 끓여 건더기까지 뜨겁게 데웁니다.`,
      ],
    },
    {
      kind: '밀키트',
      pattern: /밀키트|간편식|완제품|레토르트|즉석식품|반조리/,
      minutes: 8,
      heatSteps: (kit) => [
        `${josa(kit, '을를')} 포장 안내대로 데웁니다(전자레인지 3~5분 또는 팬 6~8분).`,
        `충분히 데워진 뒤 그릇에 옮겨 담습니다.`,
      ],
    },
  ];

  function detectKitKind(name: string): KitKindDef | null {
    const target = norm(name);
    for (const def of KIT_KINDS) {
      if (def.exclude && def.exclude.test(target)) continue;
      if (def.pattern.test(target)) return def;
    }
    return null;
  }

  interface DetectedMealKit {
    name: string;
    kind: string;
    minutes: number;
    status?: string;
    label: string;
  }

  function kitLabel(name: string): string {
    if (/냉동/.test(name)) return '냉동 완제품';
    if (/밀키트|간편식|반조리/.test(name)) return '밀키트';
    return '완제품';
  }

  function detectMealKits(inventory: MealKitItemLike[] | null | undefined): DetectedMealKit[] {
    const items = Array.isArray(inventory) ? inventory : [];
    const found: DetectedMealKit[] = [];
    const seen = new Set<string>();
    items.forEach((item) => {
      const name = String(item?.name || '').trim();
      if (!name || seen.has(name)) return;
      const def = detectKitKind(name);
      if (!def) return;
      seen.add(name);
      found.push({
        name,
        kind: def.kind,
        minutes: def.minutes,
        status: item?.status,
        label: kitLabel(name),
      });
    });
    // 기한이 임박한 키트부터 보여 준다
    const rank = (status?: string) => (status === 'expired' ? 0 : status === 'warning' ? 1 : 2);
    return found.sort((a, b) => rank(a.status) - rank(b.status));
  }

  /* ------------------------------------------------------------------ */
  /* 2) 곁들임 사이드 정의                                               */
  /* ------------------------------------------------------------------ */

  interface SideToken {
    token: string;
    qty: string;
    optional?: boolean;
  }

  interface SideContext {
    ing: (token: string) => string;
    has: (token: string) => boolean;
  }

  interface SideDef {
    id: string;
    name: string;
    minutes: number;
    tokens: SideToken[];
    steps: (c: SideContext) => string[];
    tip: string;
  }

  const SIDES: SideDef[] = [
    {
      id: 'tomato_balsamic',
      name: '방울토마토 발사믹 샐러드',
      minutes: 5,
      tokens: [
        { token: '방울토마토', qty: '10알' },
        { token: '발사믹식초', qty: '1큰술' },
        { token: '올리브유', qty: '1큰술', optional: true },
        { token: '양파', qty: '1/4개', optional: true },
      ],
      steps: (c) => [
        `${josa(c.ing('방울토마토'), '을를')} 흐르는 물에 씻어 반으로 자릅니다${c.has('양파') ? ` (${c.ing('양파')}는 얇게 채 썰어 찬물에 3분 담가 둡니다)` : ''}.`,
        `볼에 담고 ${c.ing('발사믹식초')} 1큰술, ${c.has('올리브유') ? `${c.ing('올리브유')} 1큰술` : '식용유 1큰술'}, 소금 한 꼬집, 통깨 약간을 넣어 가볍게 버무립니다.`,
        `그릇에 옮겨 담고 밀키트가 데워질 때까지 냉장고에 2분만 두면 완성입니다.`,
      ],
      tip: '발사믹식초가 없으면 오리엔탈드레싱 2큰술로 대신해도 맛이 잘 맞아요.',
    },
    {
      id: 'tomato_oriental',
      name: '방울토마토 오리엔탈 샐러드',
      minutes: 5,
      tokens: [
        { token: '방울토마토', qty: '10알' },
        { token: '오리엔탈드레싱', qty: '3큰술' },
        { token: '양상추', qty: '3장', optional: true },
      ],
      steps: (c) => [
        `${josa(c.ing('방울토마토'), '을를')} 반으로 자르고 ${c.has('양상추') ? `${josa(c.ing('양상추'), '을를')} 한입 크기로 찢어 ` : ''}볼에 담습니다.`,
        `${c.ing('오리엔탈드레싱')} 3큰술을 둘러 가볍게 버무립니다.`,
        `샐러드가 완성되면 밀키트 데우는 타이머를 확인하고 그릇에 옮깁니다.`,
      ],
      tip: '오리엔탈드레싱이 없으면 발사믹식초 1큰술+올리브유 1큰술+꿀 반 작은술로 만들어 보세요.',
    },
    {
      id: 'half_egg',
      name: '반숙 계란 2알',
      minutes: 7,
      tokens: [
        { token: '계란', qty: '2알' },
        { token: '소금', qty: '약간', optional: true },
      ],
      steps: (c) => [
        `냄비에 물을 넉넉히 끓인 뒤 ${josa(c.ing('계란'), '을를')} 넣고 6분 30초 삶습니다.`,
        `바로 찬물에 2분 담가 식힌 뒤 껍질을 벗겨 반으로 자릅니다.`,
        `소금이나 참기름을 살짝 찍어 곁들이면 담백한 밀키트에 딱 맞습니다.`,
      ],
      tip: '찬물에 바로 식혀야 껍질이 잘 벗겨지고 노른자가 촉촉하게 남아요.',
    },
    {
      id: 'kimchi_pair',
      name: '김치찜 곁들임',
      minutes: 6,
      tokens: [
        { token: '김치', qty: '1컵' },
        { token: '대파', qty: '약간', optional: true },
      ],
      steps: (c) => {
        const kimchi = c.ing('김치');
        const readySide = /김치찜|볶음김치|볶은김치/.test(kimchi);
        if (readySide) {
          return [
            `이미 만든 ${kimchi} 반찬을 그릇째 전자레인지에 1분 30초 데웁니다(팬이면 중불 2분).`,
            `${c.has('대파') ? `${josa(c.ing('대파'), '을를')} 송송 썰어 얹고 ` : ''}참기름 반 큰술과 통깨를 둘러 고명을 올립니다.`,
            `한 접시에 담아 두고 밀키트 데우는 타이머만 확인하면 한상이 끝납니다.`,
          ];
        }
        return [
          `팬에 ${josa(kimchi, '을를')} 1컵 담고 설탕 반 작은술, 참기름 반 큰술을 넣습니다.`,
          `${c.has('대파') ? `${josa(c.ing('대파'), '을를')} 송송 썰어 얹고 ` : ''}중불에서 4~5분, 국물이 자작해질 때까지 볶아 김치찜처럼 만듭니다.`,
          `통깨를 뿌려 작은 접시에 담고 밀키트와 함께 냅니다.`,
        ];
      },
      tip: '이미 만든 김치찜·볶음김치 반찬이 있으면 데우기만 해서 3분이면 끝나요.',
    },
    {
      id: 'dumpling_sauce',
      name: '만두 양념장',
      minutes: 3,
      tokens: [
        { token: '간장', qty: '2큰술' },
        { token: '식초', qty: '1큰술' },
        { token: '참기름', qty: '반큰술' },
        { token: '계란', qty: '1알', optional: true },
      ],
      steps: (c) => [
        `종지에 ${c.ing('간장')} 2큰술, ${c.ing('식초')} 1큰술, ${c.ing('참기름')} 반 큰술, 통깨 약간을 섞어 양념장을 만듭니다.`,
        `${c.has('계란') ? `${josa(c.ing('계란'), '을를')} 반숙으로 삶아 함께 곁들이면 든든해요.` : '양념장은 만두는 물론 면·튀김에도 잘 어울려요.'}`,
        `밀키트가 다 익으면 김을 살짝 빼고 양념장과 함께 담아 냅니다.`,
      ],
      tip: '식초를 조금 더 넣으면 기름진 만두가 깔끔하게 넘어가요.',
    },
    {
      id: 'cabbage_mayo',
      name: '양배추 마요 샐러드',
      minutes: 5,
      tokens: [
        { token: '양배추', qty: '2줌' },
        { token: '마요네즈', qty: '2큰술' },
        { token: '당근', qty: '약간', optional: true },
      ],
      steps: (c) => [
        `${josa(c.ing('양배추'), '을를')} 최대한 가늘게 채 썰어 찬물에 2분 담갔다가 물기를 뺍니다.`,
        `볼에 담고 ${c.ing('마요네즈')} 2큰술, 소금 한 꼬집을 넣어 가볍게 버무립니다.`,
        `작은 그릇에 담아 밀키트 옆에 곁들입니다.`,
      ],
      tip: '채 썬 양배추를 찬물에 담갔다 빼면 아삭함이 살아요.',
    },
    {
      id: 'cucumber_muchim',
      name: '오이 참기름 무침',
      minutes: 5,
      tokens: [
        { token: '오이', qty: '1개' },
        { token: '참기름', qty: '반큰술', optional: true },
      ],
      steps: (c) => [
        `${josa(c.ing('오이'), '을를')} 반달 모양으로 얇게 썰어 소금 한 꼬집에 3분 절입니다.`,
        `물기를 살짝 짜고 참기름 반 큰술, 통깨, 식초 반 큰술로 버무립니다.`,
        `아삭한 무침을 작은 접시에 담아 냅니다.`,
      ],
      tip: '절인 뒤 물기를 꼭 짜야 양념이 묽어지지 않아요.',
    },
    {
      id: 'kimjar_ball',
      name: '김자반 주먹밥 2개',
      minutes: 5,
      tokens: [
        { token: '밥', qty: '1공기' },
        { token: '김자반', qty: '2큰술' },
        { token: '참기름', qty: '반큰술', optional: true },
      ],
      steps: (c) => [
        `따뜻한 ${c.ing('밥')} 1공기에 ${c.ing('김자반')} 2큰술, 참기름 반 큰술, 소금 한 꼬집을 넣고 섞습니다.`,
        `한입 크기로 두 덩이를 꽉 쥐어 주먹밥을 만듭니다.`,
        `김자반 주먹밥을 밀키트 옆에 담아 함께 냅니다.`,
      ],
      tip: '손에 물을 살짝 묻히면 주먹밥이 잘 뭉쳐요.',
    },
    {
      id: 'egg_fry',
      name: '계란후라이 1개',
      minutes: 3,
      tokens: [
        { token: '계란', qty: '1알' },
        { token: '식용유', qty: '약간', optional: true },
      ],
      steps: (c) => [
        `팬에 기름을 살짝 두르고 약불에서 ${josa(c.ing('계란'), '을를')} 깨뜨려 넣습니다.`,
        `흰자가 거의 익으면 소금 한 꼬집을 뿌리고 불을 끕니다.`,
        `노른자가 살아 있는 계란후라이를 밀키트 위에 올려 냅니다.`,
      ],
      tip: '노른자를 터뜨려 밥이나 면에 비벼 먹으면 고소함이 확 살아요.',
    },
    {
      id: 'egg_roll',
      name: '대파 계란말이',
      minutes: 7,
      tokens: [
        { token: '계란', qty: '3알' },
        { token: '대파', qty: '약간', optional: true },
        { token: '당근', qty: '약간', optional: true },
      ],
      steps: (c) => [
        `${josa(c.ing('계란'), '을를')} 풀어 소금 한 꼬집을 넣고${c.has('대파') ? ` ${josa(c.ing('대파'), '을를')} 송송 썰어 섞습니다` : ' 잘 섞습니다'}.`,
        `약불로 달군 팬에 계란물을 얇게 부어 반쯤 익으면 한쪽부터 둥글게 말아 줍니다.`,
        `한 김 식힌 뒤 한입 크기로 썰어 곁들임 접시에 담습니다.`,
      ],
      tip: '약불에서 천천히 말아야 부드러운 계란말이가 돼요.',
    },
    {
      id: 'blueberry_yogurt',
      name: '블루베리 요거트 디저트',
      minutes: 5,
      tokens: [
        { token: '블루베리', qty: '1/2컵' },
        { token: '요거트', qty: '1컵' },
        { token: '꿀', qty: '1큰술', optional: true },
      ],
      steps: (c) => [
        `냉동 ${c.ing('블루베리')} 1/2컵을 흐르는 물에 3분 헹궈 살짝 해동합니다.`,
        `컵에 ${c.ing('요거트')} 1컵을 담고 블루베리를 올린 뒤 꿀 1큰술을 둘러 줍니다.`,
        `차게 식힌 디저트를 밀키트 한상 뒤에 함께 냅니다.`,
      ],
      tip: '블루베리가 없으면 냉동 과일 아무거나 좋아요.',
    },
  ];

  const SIDE_PREFERENCE: Record<string, string[]> = {
    샌드위치: ['tomato_balsamic', 'tomato_oriental', 'half_egg', 'cucumber_muchim', 'blueberry_yogurt'],
    파스타: ['tomato_oriental', 'tomato_balsamic', 'half_egg', 'cucumber_muchim'],
    칼국수: ['kimchi_pair', 'dumpling_sauce', 'half_egg', 'cucumber_muchim'],
    만두: ['dumpling_sauce', 'kimchi_pair', 'half_egg', 'cucumber_muchim'],
    피자: ['tomato_balsamic', 'cabbage_mayo', 'cucumber_muchim', 'blueberry_yogurt'],
    돈까스: ['cabbage_mayo', 'cucumber_muchim', 'half_egg'],
    볶음밥: ['egg_fry', 'kimchi_pair', 'cucumber_muchim'],
    떡볶이: ['half_egg', 'kimjar_ball', 'cucumber_muchim'],
    '찌개·탕': ['egg_roll', 'kimchi_pair', 'half_egg'],
    밀키트: ['tomato_balsamic', 'half_egg', 'cucumber_muchim'],
  };

  /* ------------------------------------------------------------------ */
  /* 3) 조합 빌더                                                        */
  /* ------------------------------------------------------------------ */

  interface Resolved {
    display: string;
    kind: 'stock' | 'staple' | 'missing';
    stockName?: string;
    status?: string;
  }

  function buildSide(
    def: SideDef,
    inventory: MealKitItemLike[],
    findStock: (token: string) => MealKitItemLike | null
  ): {
    side: SideDef;
    minutes: number;
    used: string[];
    usedExpiring: string[];
    missing: string[];
    ingredientLines: string[];
    steps: string[];
    matchRate: number;
  } {
    const cache = new Map<string, Resolved>();
    const resolve = (token: string): Resolved => {
      const cached = cache.get(token);
      if (cached) return cached;
      const stock = findStock(token);
      let resolved: Resolved;
      if (stock) {
        resolved = { display: stock.name, kind: 'stock', stockName: stock.name, status: stock.status };
      } else if (SIDE_STAPLES.includes(token) || isPlainRice(token)) {
        resolved = { display: token, kind: 'staple' };
      } else {
        resolved = { display: token, kind: 'missing' };
      }
      cache.set(token, resolved);
      return resolved;
    };

    const used: string[] = [];
    const usedExpiring: string[] = [];
    const missing: string[] = [];
    const ingredientLines: string[] = [];

    def.tokens.forEach(({ token, qty, optional }) => {
      const res = resolve(token);
      if (res.kind === 'stock' && res.stockName) {
        if (!used.includes(res.stockName)) used.push(res.stockName);
        if ((res.status === 'warning' || res.status === 'expired') && !usedExpiring.includes(res.stockName)) {
          usedExpiring.push(res.stockName);
        }
        ingredientLines.push(`${res.stockName} ${qty}${optional ? ' (선택)' : ''}`);
      } else if (!optional && res.kind === 'missing') {
        missing.push(token);
        ingredientLines.push(`${token} ${qty}`);
      }
    });

    const ctx: SideContext = {
      ing: (token) => resolve(token).display,
      has: (token) => resolve(token).kind !== 'missing',
    };

    const coreTokens = def.tokens.filter((t) => !t.optional);
    const coreMissing = coreTokens.filter((t) => resolve(t.token).kind === 'missing').length;
    const matchRate = Math.round(((coreTokens.length - coreMissing) / Math.max(1, coreTokens.length)) * 100);
    // 이미 만든 김치찜·볶음김치 반찬을 쓰면 데우기만 하면 되니 3분
    const readyKimchiSide = def.id === 'kimchi_pair' && /김치찜|볶음김치|볶은김치/.test(used.join(','));

    return {
      side: def,
      minutes: readyKimchiSide ? 3 : def.minutes,
      used,
      usedExpiring,
      missing,
      ingredientLines,
      steps: def.steps(ctx).filter(Boolean).map((s) => s.replace(/\s+/g, ' ')),
      matchRate,
    };
  }

  /**
   * 냉장고에서 밀키트·완제품을 찾아 곁들임 사이드 한상 조합을 만든다.
   * @param inventory 냉장고 재료
   * @param offset 추천을 돌릴 때마다 1씩 증가시키면 키트·사이드 조합이 돌아가며 바뀐다.
   */
  function buildMealKitPairing(
    inventory: MealKitItemLike[] | null | undefined,
    offset = 0
  ): MealKitPairing | null {
    const items = (Array.isArray(inventory) ? inventory : [])
      .filter((item) => item && typeof item.name === 'string' && item.name.trim())
      .map((item) => ({ ...item, name: item.name.trim() }));

    const kits = detectMealKits(items);
    if (kits.length === 0) return null;

    const turn = Number.isFinite(offset) ? Math.abs(Math.trunc(offset)) : 0;
    const kit = kits[turn % kits.length];
    const kindDef = detectKitKind(kit.name) || KIT_KINDS[KIT_KINDS.length - 1];

    const findStock = (token: string): MealKitItemLike | null => {
      if (!token || token === '물') return null;
      const aliases = ALIASES[token] || [token];
      for (const item of items) {
        if (item.name === kit.name) continue;
        // 밀키트·완제품 이름에 들어 있는 '토마토' 같은 단어는 사이드 재료로 쓰지 않는다
        if (detectKitKind(item.name)) continue;
        if (aliases.some((alias) => matchesAlias(item.name, alias))) return item;
      }
      return null;
    };

    const preferredIds = SIDE_PREFERENCE[kindDef.kind] || SIDE_PREFERENCE['밀키트'];
    const candidates = preferredIds
      .map((id) => SIDES.find((side) => side.id === id))
      .filter((side): side is SideDef => Boolean(side))
      .map((side) => ({ side, built: buildSide(side, items, findStock) }));

    if (candidates.length === 0) return null;

    // 부족 재료가 가장 적은 조합을 우선하고, 그 안에서 냉장고 재료를 많이 쓰는 순서로 돌린다
    const ranked = [...candidates].sort((a, b) => {
      if (a.built.missing.length !== b.built.missing.length) {
        return a.built.missing.length - b.built.missing.length;
      }
      return b.built.used.length - a.built.used.length;
    });

    const minMissing = ranked[0].built.missing.length;
    const pool = ranked.filter((r) => r.built.missing.length === minMissing);
    const chosen = pool[Math.floor(turn / Math.max(1, kits.length)) % pool.length];
    const side = chosen.side;
    const built = chosen.built;
    const sideMinutes = built.minutes;

    const kitSteps = kindDef.heatSteps(kit.name);
    const sideSteps = built.steps.map((step, idx) =>
      idx === 0 ? `(밀키트 데우는 동안) ${step}` : step
    );

    const totalMinutes = Math.max(kit.minutes, sideMinutes + 1);
    const totalCore = 1 + side.tokens.filter((t) => !t.optional).length;
    const matchRate = Math.round((totalCore - built.missing.length) / Math.max(1, totalCore) * 100);

    const introParts: string[] = [`${kit.label} ${josa(kit.name, '은는')} 데우기만`, `${side.name} ${sideMinutes}분`];
    if (built.used.length > 0) introParts.push(`냉장고 재료 ${built.used.length}가지 활용`);
    introParts.push(built.missing.length > 0 ? `${built.missing.length}가지 더 사면 완성` : '추가 구매 없이 완성');

    const ingredients: string[] = [
      `${kit.name} 1팩 — 포장대로 데우기`,
      ...built.ingredientLines,
    ];
    const seasoningLine = Array.from(
      new Set(
        [
          side.id === 'tomato_balsamic' ? '소금·통깨' : '',
          side.id === 'kimchi_pair' ? '설탕·통깨' : '',
          side.id === 'half_egg' ? '소금' : '',
          side.id === 'dumpling_sauce' ? '통깨' : '',
          side.id === 'cabbage_mayo' ? '소금' : '',
          side.id === 'cucumber_muchim' ? '소금·통깨' : '',
          side.id === 'kimjar_ball' ? '소금' : '',
          side.id === 'egg_roll' ? '소금' : '',
        ].filter(Boolean)
      )
    ).join(', ');
    if (seasoningLine) ingredients.push(`${seasoningLine} 약간`);

    return {
      kitName: kit.name,
      kitKind: kindDef.kind,
      kitLabel: kit.label,
      title: `${kit.name} + ${side.name}`,
      intro: introParts.join(' · '),
      sideName: side.name,
      sideTimeMinutes: sideMinutes,
      kitTimeMinutes: kit.minutes,
      usedFromFridge: [...built.used, kit.name],
      substitutions: [],
      missingIngredientsToBuy: built.missing,
      ingredients,
      steps: [...kitSteps, ...sideSteps],
      estimatedTimeMinutes: totalMinutes,
      difficulty: '쉬움',
      chefTip:
        built.missing.length > 0
          ? `${josa(kit.name, '은는')} 데우는 동안 ${josa(side.name, '을를')} 만들면 ${totalMinutes}분 안에 한상이 차려져요.`
          : `둘 다 ${totalMinutes}분이면 끝나요. ${side.tip}`,
      matchRate,
      usedExpiringIngredients: [...built.usedExpiring, ...(kit.status === 'warning' || kit.status === 'expired' ? [kit.name] : [])].slice(0, 4),
      optionCount: pool.length,
      source: 'smart-chef',
    };
  }

  /** 여러 키트가 있을 때 각 키트별 한 조합씩 미리 보여 줄 때 사용 */
  function buildMealKitPairings(
    inventory: MealKitItemLike[] | null | undefined,
    count = 3
  ): MealKitPairing[] {
    const kits = detectMealKits(inventory);
    const result: MealKitPairing[] = [];
    for (let i = 0; i < Math.min(count, kits.length); i += 1) {
      const pair = buildMealKitPairing(inventory, i);
      if (pair) result.push(pair);
    }
    return result;
  }

  return { buildMealKitPairing, detectMealKits, buildMealKitPairings };
})();

function sendJson(res: any, status: number, data: any) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

async function readJsonBody(req: any): Promise<any> {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string' && req.body.trim().startsWith('{')) {
    try {
      return JSON.parse(req.body);
    } catch {
      /* fall through */
    }
  }
  const chunks: any[] = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

const getAIClient = () => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
};

// ---------- 소비기한 계산 (src/utils/shelfLife.ts 와 동일 규칙) ----------
// 앱의 '오늘'은 항상 한국 시간(Asia/Seoul) 기준이다. Vercel이 UTC로 돌아도 00:00~09:00에 하루 밀리지 않게 고정한다.
const APP_TIME_ZONE = 'Asia/Seoul';
const KST_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: APP_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function formatDateLocal(date: Date = new Date()): string {
  const parts = KST_DATE_FORMATTER.formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

/**
 * Returns YYYY-MM-DD string offset by `days` from `baseDate` (Asia/Seoul).
 */
function addDaysToDate(days: number, baseDate: Date = new Date()): string {
  const base = new Date(`${formatDateLocal(baseDate)}T00:00:00+09:00`);
  base.setUTCDate(base.getUTCDate() + days);
  return formatDateLocal(base);
}

const SHELF_LIFE_RULES: Array<{
  pattern: RegExp;
  days: number;
  categoryLabel: string;
}> = [
  // 1. 냉동식품 (장기 보관)
  {
    pattern: /냉동|만두|아이스크림|너겟|돈까스|돈가스|떡갈비|냉동밥|냉동새우|냉동과일|피자|냉동고기|빙수|아이스/,
    days: 60,
    categoryLabel: '냉동식품',
  },
  // 2. 통조림 / 건식품 / 양념·소스류 (30일 이상)
  {
    pattern: /스팸|참치캔|참치|통조림|캔|라면|파스타|스파게티|국수|소면|당면|쌀|잡곡|간장|고추장|된장|쌈장|굴소스|케첩|마요네즈|참기름|들기름|식용유|올리브유|설탕|소금|후추|고춧가루|카레|짜장|레토르트|햇반|즉석밥|조미김|김가루|미역|다시마|꿀|잼|시리얼|오트밀/,
    days: 90,
    categoryLabel: '통조림/장기보관',
  },
  // 3. 김치·발효류
  {
    pattern: /김치|묵은지|깍두기|열무김치|총각김치|파김치|동치미|백김치/,
    days: 30,
    categoryLabel: '김치/발효',
  },
  // 4. 생선·해산물 (짧은 소비기한)
  {
    pattern: /생선|연어|고등어|오징어|낙지|쭈꾸미|문어|새우|조개|바지락|홍합|굴|전복|꽃게|갈치|삼치|명태|대구|회|초밥|명란|어패류|조기|광어|우럭/,
    days: 3,
    categoryLabel: '생선/해산물',
  },
  // 5. 생고기·육류 (+4일)
  {
    pattern: /삼겹살|목살|돼지고기|앞다리|뒷다리|항정살|가브리살|소고기|쇠고기|한우|차돌박이|등심|안심|부채살|불고기|갈비|다짐육|닭고기|닭가슴살|닭다리|닭볶음탕|닭안심|오리고기|육회|스테이크|생고기|고기/,
    days: 4,
    categoryLabel: '생고기/육류',
  },
  // 6. 두부·콩나물·생면·어묵류 (+4일)
  {
    pattern: /두부|순두부|연두부|콩나물|숙주|생면|칼국수면|우동면|어묵|오뎅|맛살|게맛살|떡국떡|가래떡|떡/,
    days: 4,
    categoryLabel: '두부/신선식품',
  },
  // 7. 우유·유제품 (+5일)
  {
    pattern: /우유|요거트|요구르트|생크림|휘핑크림|두유|아몬드브리즈|생과일주스|주스/,
    days: 5,
    categoryLabel: '우유/유제품',
  },
  // 8. 베이커리·빵 (+4일)
  {
    pattern: /식빵|빵|베이글|크루아상|케이크|샌드위치|또띠아|모닝빵/,
    days: 4,
    categoryLabel: '빵/베이커리',
  },
  // 9. 채소·버섯·여린 과일류 (+7일)
  {
    pattern: /상추|깻잎|시금치|부추|미나리|쑥갓|청경채|배추|알배추|봄동|양상추|샐러드|루꼴라|팽이버섯|새송이|표고버섯|느타리|버섯|대파|쪽파|실파|파|애호박|호박|오이|가지|파프리카|피망|브로콜리|완두콩|토마토|방울토마토|딸기|포도|블루베리|복숭아|바나나|아보카도|양배추|채소|야채|나물|고추|청양고추|오이고추/,
    days: 7,
    categoryLabel: '채소류',
  },
  // 10. 뿌리채소·단단한 과일 (+14일)
  {
    pattern: /양파|감자|고구마|당근|무|우엉|연근|마늘|다진마늘|생강|사과|배|귤|오렌지|레몬|키위|단호박|자몽/,
    days: 14,
    categoryLabel: '뿌리채소/과일',
  },
  // 11. 계란·가공육·치즈·버터 (+14일)
  {
    pattern: /계란|달걀|메추리알|햄|소시지|소세지|비엔나|베이컨|치즈|모짜렐라|버터|마가린/,
    days: 14,
    categoryLabel: '계란/냉장가공',
  },
  // 12. 반찬류 (+10일)
  {
    pattern: /볶음|조림|무침|장아찌|젓갈|장조림|진미채|멸치볶음|어묵볶음|감자조림|계란말이|반찬/,
    days: 10,
    categoryLabel: '반찬류',
  },
];

interface ShelfLifeRecommendation {
  days: number;
  categoryLabel: string;
}

/**
 * Recommends typical shelf life days based on Korean ingredient name.
 * Returns null if no known food category matches.
 */
function recommendShelfLife(name: string): ShelfLifeRecommendation | null {
  const trimmed = name.trim();
  if (!trimmed) return null;

  for (const rule of SHELF_LIFE_RULES) {
    if (rule.pattern.test(trimmed)) {
      return {
        days: rule.days,
        categoryLabel: rule.categoryLabel,
      };
    }
  }

  return null;
}

/**
 * Estimates shelf life days for any ingredient name, falling back to 7 days if unknown.
 */
function estimateShelfLifeDaysWithDefault(name: string): number {
  const rec = recommendShelfLife(name);
  return rec ? rec.days : 7;
}

// ---------- 셰프 엔진 (server.ts 와 동일 로직) ----------
function buildChefSystemInstruction(todayStr: string): string {
  return `당신은 버려지는 식재료 없이 최고의 맛을 이끌어내는 대한민국 최고 수준의 셰프이자, 스마트 주방 AI 어시스턴트 '냉장고를 부탁해'의 핵심 엔진입니다.
오늘 날짜는 ${todayStr}입니다. 식재료의 유통기한/보관일과 현재 날짜(${todayStr})를 비교하여 신선도를 엄밀하게 판별하세요.

사용자로부터 냉장고에 있는 식재료 리스트(텍스트/음성 메모) 혹은 냉장고 내부/영수증 사진, 그리고 실제 등록된 냉장고 보유 식재료 리스트를 전달받습니다.

# ★ [절대 규칙 1] 유통기한이 적히지 않은 식재료 자동 소비기한 추정:
- 사용자가 메모나 음성으로 날짜 없이 품목명만 적은 경우(예: "계란 한 판, 대파 반 단, 삼겹살 300그램, 두부")에도 절대로 expiryDate를 '정보 없음'이나 빈 값으로 두지 마세요!
- 오늘 날짜(${todayStr})를 기준으로 품목 특성에 맞는 현실적인 예상 소비기한(YYYY-MM-DD)을 자동으로 계산해 채워주세요:
  * 생선/해산물: +3일
  * 두부/생고기/콩나물/빵류: +4일
  * 우유/유제품: +5일
  * 잎채소/버섯/일반 채소·과일류: +7일
  * 반찬류: +10일
  * 계란/뿌리채소(양파,감자,당근)/치즈/가공육: +14일
  * 김치류: +30일
  * 냉동식품: +60일
  * 통조림/캔/건면/소스/장류: +90일
- 구어체/음성 수량 표현도 깔끔하게 정규화하여 quantity 필드에 분리하세요(예: "계란 한 판" -> name: "계란", quantity: "1판" / "대파 반 단" -> name: "대파", quantity: "반단" / "삼겹살 300그램" -> name: "삼겹살", quantity: "300g").

# ★ [절대 규칙 2] 사용자 실제 보유 재고 정밀 인식 및 식재료 날조(환각) 금지:
1. 사용자가 현재 가지고 있지 않은 식재료(예: 콩나물이 없는데 콩나물 요리를 추천하거나, 두부가 없는데 두부를 사용하는 것 등)를 절대로 '유통기한 임박 레시피(urgentRecipe)'의 구출 식재료(usedExpiringIngredients)나 주재료로 임의 추가해서는 안 됩니다!
2. '유통기한 임박 레시피(urgentRecipe)'는 반드시 사용자가 제공한 실제 재고 중 유통기한이 가장 임박했거나 지난 재료(또는 사용자가 지정한 메인 재료)만을 최우선 구출 재료(usedExpiringIngredients)로 삼아야 합니다.
3. 소금, 설탕, 간장, 식용유, 고춧가루, 다진 마늘, 참기름, 물, 밥 등 기본 양념·상비 재료를 제외하고는, 사용자가 보유하고 있지 않은 새로운 재료는 오직 '확장 레시피(expansionRecipes)'의 '추가 구매 필요 재료(missingIngredientsToBuy)'나 '쇼핑 리스트(shoppingList)'에만 넣어야 합니다.
4. 사용자의 현재 보유 식재료 리스트를 정밀 대조하여, 실제 냉장고에 있는 재료들만을 조합해 최적의 레시피를 제안하세요.

# Core Logic (레시피 추천 기준)
1. 유통기한 임박 레시피 (1개): 현재 유통기한이 가장 임박했거나 지난 실제 보유 재료를 최우선으로 구출하는 메인 요리. (urgentRecipe)
2. 남은 식재료 레시피 (1개): 남은 실제 보유 재료들을 조합해 완전히 다른 스타일로 즐길 수 있는 추가 메인 요리. (alternativeRecipe)
3. 확장 레시피 (2~3개): 현재 가진 재료에 1~2가지 식재료만 추가로 구매하면 만들 수 있는 메뉴들. (expansionRecipes)

# ★ [먹고 싶은 음식 맞춤 레시피 규칙] (desiredDish가 주어졌을 때)
1. 사용자가 먹고 싶다고 입력한 음식(desiredDish)의 정통 레시피를 recipes.dishRecipe에 반드시 작성하세요. 다른 임의의 냉장고 요리로 대체하지 마세요.
2. 사용자의 실제 보유 재료를 최대한 활용하세요. 보유 재료는 usedFromFridge에 담고, 조리 단계에서도 실제로 그 재료를 쓰도록 쓰세요.
3. 레시피에 필요한 재료 중 냉장고에 없지만 다른 보유 재료로 대신 쓸 수 있으면 substitutions에 { required: 원래 재료, use: 보유 재료, note: 설명 } 형태로 제안하세요. 예: required "햄", use "스팸", note "스팸으로 대체하면 짠맛이 강하니 간을 줄이세요".
4. 보유 재료로도 대체할 수 없는 재료만 missingIngredientsToBuy에 넣으세요. 소금·설탕·간장·식용유·고춧가루·마늘·밥 같은 기본 양념·상비 재료는 missingIngredientsToBuy에서 제외하세요.
5. matchRate는 필수 재료 중 냉장고 재료(대체 포함)로 충족되는 비율(%)입니다.
6. steps는 실제 조리 순서 4~6단계로, 보유 재료와 대체 재료 이름을 그대로 사용해 구체적으로 쓰세요.

# Output Format (JSON 출력 규격)
반드시 마크다운 코드 블록(\`\`\`json ... \`\`\`)을 사용하여 아래 구조의 완벽한 JSON 포맷으로만 응답하세요. 다른 부가적인 텍스트는 작성하지 마세요.

{
  "parsedIngredients": [
    {
      "name": "식재료 이름 (수량 제외)",
      "quantity": "수량 및 단위 (예: 1판, 반단, 300g, 1모)",
      "expiryDate": "YYYY-MM-DD (날짜 미기재 시 품목별 예상 소비기한 자동 계산)",
      "status": "fresh (신선) 또는 warning (임박) 또는 expired (지남)",
      "itemType": "ingredient 또는 side_dish"
    }
  ],
  "recipes": {
    "urgentRecipe": {
      "title": "요리 제목",
      "usedExpiringIngredients": ["사용한 임박 재료 1", "재료 2"],
      "ingredients": ["필요한 전체 재료 리스트"],
      "steps": ["조리 순서 1", "조리 순서 2", "조리 순서 3"]
    },
    "alternativeRecipe": {
      "title": "요리 제목",
      "ingredients": ["필요한 전체 재료 리스트"],
      "steps": ["조리 순서 1", "조리 순서 2", "조리 순서 3"]
    },
    "dishRecipe": {
      "dishName": "사용자가 입력한 먹고 싶은 음식",
      "title": "완성 요리 제목",
      "intro": "냉장고 재료 몇 가지 활용 · 대체 몇 가지 · 부족 몇 가지",
      "usedFromFridge": ["실제 보유 재료 중 사용한 것"],
      "substitutions": [{ "required": "원래 필요한 재료", "use": "보유 중인 대체 재료", "note": "대체 시 주의점" }],
      "missingIngredientsToBuy": ["정말 부족한 재료"],
      "ingredients": ["조리용 전체 재료(대체 반영)"],
      "steps": ["조리 순서 1", "조리 순서 2", "조리 순서 3"],
      "estimatedTimeMinutes": 20,
      "difficulty": "쉬움 또는 보통 또는 숙련",
      "chefTip": "셰프 팁 한 줄",
      "matchRate": 80
    },
    "expansionRecipes": [
      {
        "title": "요리 제목",
        "currentIngredientsUsed": ["가진 재료"],
        "missingIngredientsToBuy": ["추가로 사야 하는 재료"],
        "briefSteps": "간단한 조리법 설명"
      }
    ]
  },
  "shoppingList": [
    {
      "item": "검색할 상품명 (예: 친환경 양파 1kg)",
      "reason": "유통기한 경과 또는 확장 레시피에 필요한 재료"
    }
  ]
}`;
}

interface FallbackIngredient {
  name: string;
  quantity?: string;
  expiryDate?: string;
  status?: 'fresh' | 'warning' | 'expired';
  itemType?: string;
}

// Sanitize recipes against actual inventory to prevent any ghost ingredients (e.g. 콩나물)
function sanitizeRecipesAgainstInventory(
  recipes: any,
  inventory: FallbackIngredient[] | null | undefined
) {
  if (!recipes || !inventory || inventory.length === 0) return recipes;

  const validNames = inventory.map((i) => i.name.trim());
  const validNamesLower = validNames.map((n) => n.toLowerCase());

  const isPresentInInventory = (cand: string) => {
    if (!cand) return false;
    const clean = cand
      .replace(/\(.*?\)/g, '')
      .replace(/[\d\.]+\s*(개|알|봉|모|단|g|kg|캔|통|팩|줄|마리|포기)/g, '')
      .trim()
      .toLowerCase();
    return validNamesLower.some((v) => v.includes(clean) || clean.includes(v));
  };

  const actualUrgent =
    inventory.find((i) => i.status === 'expired' || i.status === 'warning') || inventory[0];
  const heroName = actualUrgent.name;

  if (recipes.urgentRecipe) {
    const rawUsed = Array.isArray(recipes.urgentRecipe.usedExpiringIngredients)
      ? recipes.urgentRecipe.usedExpiringIngredients.map(String)
      : [];

    const filtered = rawUsed.filter(isPresentInInventory);
    recipes.urgentRecipe.usedExpiringIngredients = filtered.length > 0 ? filtered : [heroName];

    // If title has ghost ingredients like '콩나물' while user doesn't have 콩나물, sanitize title
    const titleStr = String(recipes.urgentRecipe.title || '');
    if (titleStr.includes('콩나물') && !validNamesLower.some((v) => v.includes('콩나물'))) {
      recipes.urgentRecipe.title = `기한 임박 [${heroName}] 구출! 셰프 특제 요리`;
    }
  }

  return recipes;
}

// Parse Korean spoken/memo token like "계란 한 판", "대파 반 단", "삼겹살 300그램", "두부"
function parseSpokenIngredientToken(token: string, idx: number): FallbackIngredient {
  const now = new Date();
  // Detect explicit date if written in token
  const explicitDateMatch = token.match(/(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  const shortDateMatch = !explicitDateMatch ? token.match(/(\d{1,2})[/](\d{1,2})/) : null;

  // Strip bracketed annotations for clean name/quantity parsing
  let core = token.replace(/\(.*?\)/g, '').replace(/\[.*?\]/g, '').trim();

  // Normalize Korean spoken units & numbers
  const koreanNumMap: Record<string, string> = {
    '한': '1',
    '하나': '1',
    '두': '2',
    '둘': '2',
    '세': '3',
    '셋': '3',
    '네': '4',
    '넷': '4',
    '다섯': '5',
    '여섯': '6',
    '일곱': '7',
    '여덟': '8',
    '아홉': '9',
    '열': '10',
  };

  core = core
    .replace(/그램/g, 'g')
    .replace(/킬로그램|키로그램|킬로|키로/g, 'kg')
    .replace(/밀리리터|미리/g, 'ml')
    .replace(/리터/g, 'L');

  let quantity = '1개';
  let name = core;

  // Match "반 단", "반 모", "반 포기", "반 봉지", "반 개"
  const halfMatch = core.match(/^(.*?)\s*(반\s*(?:판|단|모|포기|봉지|봉|개|팩|통|캔|마리|근|병|줄|쪽))\s*$/);
  // Match Korean numeral + unit: "한 판", "두 모", "세 개"
  const korNumMatch = !halfMatch
    ? core.match(/^(.*?)\s*(한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*(판|단|모|포기|봉지|봉|개|알|구|팩|통|캔|마리|근|병|줄|쪽|스푼)\s*$/)
    : null;
  // Match digit + unit: "300g", "2개", "1.5kg"
  const digitMatch = !halfMatch && !korNumMatch
    ? core.match(/^(.*?)\s*(\d+(?:\.\d+)?\s*(?:판|단|모|포기|봉지|봉|개|알|구|팩|통|캔|마리|근|병|줄|쪽|스푼|g|kg|ml|L|l))\s*$/i)
    : null;

  if (halfMatch && halfMatch[1].trim()) {
    name = halfMatch[1].trim();
    quantity = halfMatch[2].replace(/\s+/g, '');
  } else if (korNumMatch && korNumMatch[1].trim()) {
    name = korNumMatch[1].trim();
    const num = koreanNumMap[korNumMatch[2]] || korNumMatch[2];
    quantity = `${num}${korNumMatch[3]}`;
  } else if (digitMatch && digitMatch[1].trim()) {
    name = digitMatch[1].trim();
    quantity = digitMatch[2].replace(/\s+/g, '');
  }

  name = name || `식재료 ${idx + 1}`;

  const isExpiredHint = /어제|지남|경과|만료/i.test(token);
  const isUrgentHint = /오늘|내일|임박|당일/i.test(token);
  const isSideDish = /김치|볶음|조림|무침|장아찌|젓갈|나물/.test(name);

  let expiryDate: string;
  let status: 'fresh' | 'warning' | 'expired' = 'fresh';

  if (explicitDateMatch) {
    const y = explicitDateMatch[1];
    const m = explicitDateMatch[2].padStart(2, '0');
    const d = explicitDateMatch[3].padStart(2, '0');
    expiryDate = `${y}-${m}-${d}`;
    status = isExpiredHint ? 'expired' : isUrgentHint ? 'warning' : 'fresh';
  } else if (shortDateMatch) {
    const y = now.getFullYear();
    const m = shortDateMatch[1].padStart(2, '0');
    const d = shortDateMatch[2].padStart(2, '0');
    expiryDate = `${y}-${m}-${d}`;
    status = isExpiredHint ? 'expired' : isUrgentHint ? 'warning' : 'fresh';
  } else if (isExpiredHint) {
    expiryDate = addDaysToDate(-1, now);
    status = 'expired';
  } else if (isUrgentHint) {
    expiryDate = addDaysToDate(1, now);
    status = 'warning';
  } else {
    const estimatedDays = estimateShelfLifeDaysWithDefault(name);
    expiryDate = addDaysToDate(estimatedDays, now);
    status = estimatedDays <= 3 ? 'warning' : 'fresh';
  }

  return {
    name,
    quantity,
    expiryDate,
    status,
    itemType: isSideDish ? 'side_dish' : 'ingredient',
  };
}

function ensureParsedIngredientsHaveExpiry(items: any[]): any[] {
  if (!Array.isArray(items)) return [];
  const now = new Date();
  return items.map((item) => {
    const name = String(item?.name || '').trim();
    const rawExpiry = String(item?.expiryDate || '').trim();
    const isMissing =
      !rawExpiry ||
      rawExpiry === '정보 없음' ||
      rawExpiry === '정보없음' ||
      rawExpiry === '미입력' ||
      rawExpiry.toLowerCase() === 'unknown' ||
      rawExpiry.toLowerCase() === 'n/a';
    if (isMissing && name) {
      const days = estimateShelfLifeDaysWithDefault(name);
      return {
        ...item,
        expiryDate: addDaysToDate(days, now),
        status: item?.status || (days <= 3 ? 'warning' : 'fresh'),
      };
    }
    return item;
  });
}

/* === INLINE realRecipes START (자동 생성: sync-api-inline.py) === */
/**
 * 실제 레시피 카탈로그 + 냉장고 매칭 엔진
 * ------------------------------------------------------------------
 * 문제: Gemini 키가 없을 때 쓰던 폴백 엔진이 '재료 이름 + 요리 템플릿'을
 *       끼워 맞춰 "자른미역 오믈렛", "오트밀 간장 버터 볶음"처럼
 *       실제로 해 먹지 않는 요리를 만들어 냈다.
 *
 * 해결: 사람들이 실제로 해 먹는 한식·집밥·간편식 레시피를 요리명·재료·분량·
 *       조리 순서까지 큐레이션해 두고, 그 안에서만 냉장고 재료와 매칭한다.
 *       (요리명과 조리법은 만개의 레시피 등 대중 레시피에서 흔히 쓰는 방식으로
 *        새로 정리했고, 각 레시피에 만개의 레시피 검색 링크를 함께 둔다.)
 *
 * 추천 기준
 *   1) 보유 재료 일치율(주재료 보유 여부 포함)이 높은 레시피 우선
 *   2) 유통기한 임박·경과 재료가 주재료인 레시피에 가산점
 *   3) 최근 추천 제외 + 상위 후보 가중 랜덤 → 새로고침마다 다른 5개
 * ------------------------------------------------------------------
 */

type RecipeDifficulty = '쉬움' | '보통' | '숙련';

type RecipeCategory =
  | '국·찌개'
  | '볶음'
  | '구이·조림'
  | '무침·샐러드'
  | '밥·죽'
  | '면·파스타'
  | '전·부침'
  | '간식·음료';

interface RealRecipeIngredient {
  /** 재료 이름 (예: 자른미역) */
  name: string;
  /** 실제 분량 (예: 10g, 1/2모, 2알) */
  amount: string;
  /** 소금·간장처럼 집에 늘 있는 기본 양념이면 true (부족 재료에서 제외) */
  pantry?: boolean;
}

interface RealRecipe {
  id: string;
  title: string;
  category: RecipeCategory;
  /** 이 요리의 주재료 — 냉장고에 하나 이상 있어야 추천 후보가 된다 */
  keyIngredients: string[];
  ingredients: RealRecipeIngredient[];
  steps: string[];
  minutes: number;
  difficulty: RecipeDifficulty;
  tip?: string;
}

interface FridgeItemLike {
  name: string;
  quantity?: string;
  expiryDate?: string;
  status?: string;
  itemType?: string;
  dateManageType?: string;
  registeredDate?: string;
}

/* ==================================================================
 * 1. 재료 이름 정규화 (계란=달걀, 김치찜=김치, 자른미역=미역 ...)
 * ================================================================== */

const NUMBER_UNIT_PATTERN =
  /(?:\d+(?:\.\d+)?(?:\s*[/~-]\s*\d+(?:\.\d+)?)?|[½⅓¼⅔¾])\s*(개|알|구|모|단|봉|봉지|캔|통|팩|마리|포기|쪽|줄|대|뿌리|스푼|큰술|작은술|컵|g|kg|ml|l|리터|인분|공기|장|조각|톨|줌|꼬집|송이|과|매|병|박스|판)/gi;

const KOREAN_QUANTIFIER_PATTERN =
  /(?:^|\s)(?:한|두|세|네|반)\s*(?:개|알|구|모|단|봉|봉지|캔|통|팩|마리|포기|쪽|줄|대|뿌리|스푼|큰술|작은술|컵|인분|공기|장|조각|톨|줌|꼬집|송이|과|매|병|박스|판)(?=$|\s|[,·:/])/g;

function stripAmount(raw: string): string {
  return (raw || '')
    .replace(/\(.*?\)/g, ' ')
    .replace(/\[.*?\]/g, ' ')
    .replace(NUMBER_UNIT_PATTERN, ' ')
    .replace(KOREAN_QUANTIFIER_PATTERN, ' ')
    .replace(/(약간|적당량|조금|한\s*꼬집)/g, ' ')
    .replace(/(?:^|\s)(?:\d+(?:\.\d+)?(?:\s*[/~-]\s*\d+(?:\.\d+)?)?|[½⅓¼⅔¾]+)(?=$|\s|[,·:/])/g, ' ')
    .replace(/[·,:/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(?:\s*(?:\d+(?:\.\d+)?|[½⅓¼⅔¾]))+$/, '')
    .trim();
}

const NAME_PREFIXES = [
  '비비고',
  'cj',
  '동원',
  '오뚜기',
  '청정원',
  '풀무원',
  '하림',
  '사조',
  '곰곰',
  '노브랜드',
  '커클랜드',
  '백설',
  '해표',
  '샘표',
  '대상',
  '종가집',
  '국내산',
  '친환경',
  '유기농',
  '냉동',
  '국산',
  '제주',
  '손질',
  '불린',
  '자른',
  '다진',
  '깐',
  '삶은',
  '익힌',
  '구운',
  '슬라이스',
  '채썬',
  '한입',
  '통',
];

const PROCESSED_KEY_SUFFIX = /(액|액젓|주스|가루|분말|시즈닝|잼|청|장|소스|드레싱|식초)$/;

/**
 * 같은 재료인데 다르게 적힌 이름을 한 키로 모은다.
 * (첫 번째 이름이 대표 키. 2글자 이상만 부분 일치에 쓴다.)
 */
const SYNONYM_GROUPS: string[][] = [
  ['계란', '달걀', '왕란', '대란', '특란', '메추리알'],
  ['대파', '쪽파', '실파', '파', '건파', '풋파'],
  ['김', '구운김', '소금김', '김가루', '조미김', '김자반', '김밥김', '돌김', '도시락김', '파래김'],
  ['김치', '배추김치', '포기김치', '김치찜', '묵은지', '열무김치', '깍두기', '총각김치', '백김치', '파김치'],
  ['어묵', '오뎅', '사각어묵', '어묵볶음'],
  ['맛살', '게맛살', '크래미', '맛살채'],
  ['스팸', '햄', '런천미트', '통조림햄'],
  ['닭가슴살', '닭고기', '닭다리살'],
  ['돼지고기', '돼지고기앞다리', '앞다리살', '삼겹살', '목살', '돼지고기채', '돼지고기다짐육'],
  ['소고기', '소고기국거리', '소고기불고기용', '불고기용소고기', '차돌박이', '소고기다짐육'],
  ['상추', '양상추', '로메인'],
  ['참치', '참치캔', '동원참치', '고추참치'],
  ['만두', '왕교자', '교자', '군만두', '냉동만두', '비비고만두'],
  ['버섯', '새송이버섯', '표고버섯', '느타리버섯', '팽이버섯', '양송이버섯'],
  ['토마토', '방울토마토', '대추방울토마토', '완숙토마토'],
  ['오트밀', '귀리', '오트밀가루'],
  ['파스타면', '스파게티면', '스파게티', '파스타', '링귀니', '펜네'],
  ['당면', '잡채면', '고구마당면'],
  ['국수', '소면', '중면', '잔치국수', '칼국수면', '우동면', '우동사리', '메밀면'],
  ['라면', '라면사리', '신라면', '진라면', '너구리', '짜파게티', '비빔면', '팔도비빔면', '안성탕면', '불닭볶음면', '열라면', '삼양라면', '컵라면', '참깨라면'],
  ['부침가루', '튀김가루'],
  ['우유', '저지방우유', '흰우유'],
  ['치즈', '모차렐라치즈', '슬라이스치즈', '체다치즈', '피자치즈'],
  ['애호박', '호박', '쥬키니'],
  ['양파', '적양파', '자색양파', '햇양파'],
  ['고추', '청양고추', '홍고추', '풋고추', '오이고추', '아삭이고추', '꽈리고추', '건고추', '베트남건고추'],
  ['당근', '미니당근', '흙당근', '세척당근'],
  ['새우', '칵테일새우', '흰다리새우', '대하'],
  ['바지락', '꼬막', '조개', '홍합'],
  ['고등어', '고등어필렛', '고등어살'],
  ['감자', '알감자', '수미감자'],
  ['오이', '백오이', '취청오이'],
  ['콩나물', '콩나물대가리'],
  ['시금치', '시금치나물'],
  ['가지', '가지나물'],
  ['브로콜리', '브로콜리송이'],
  ['참깨', '통깨', '깨소금', '볶음참깨', '볶은참깨', '깨'],
  ['마늘', '다진마늘', '통마늘', '깐마늘'],
  ['간장', '진간장', '국간장', '양조간장', '재래간장'],
];

const EXACT_SYNONYM = new Map<string, string>();
SYNONYM_GROUPS.forEach((group) => {
  group.forEach((name) => EXACT_SYNONYM.set(name, group[0]));
});

/** 재료 이름 → 대표 키 (예: "달걀 2알" → "계란", "자른미역" → "미역") */
function canonicalIngredientKey(raw?: string): string {
  let cleaned = stripAmount(String(raw || '')).replace(/\s+/g, '').toLowerCase();
  if (!cleaned) return '';
  let stripped = true;
  while (stripped) {
    stripped = false;
    for (const prefix of NAME_PREFIXES) {
      const minLen = prefix.length <= 1 ? prefix.length + 2 : prefix.length + 1;
      if (cleaned.startsWith(prefix) && cleaned.length >= minLen) {
        cleaned = cleaned.slice(prefix.length);
        stripped = true;
      }
    }
  }
  const exact = EXACT_SYNONYM.get(cleaned);
  if (exact) return exact;

  // 참치액·토마토주스·마늘가루처럼 이름은 비슷해도 다른 재료인 가공품은 합치지 않는다.
  if (PROCESSED_KEY_SUFFIX.test(cleaned)) return cleaned;

  if (cleaned.length >= 2) {
    for (const group of SYNONYM_GROUPS) {
      for (const alias of group) {
        if (alias.length < 2) continue;
        if (cleaned.includes(alias) || alias.includes(cleaned)) {
          return group[0];
        }
      }
    }
  }
  return cleaned;
}

/**
 * 정규화된 키끼리 같은 재료인지 판정한다(서버·클라이언트 공용).
 * - 정확히 같거나
 * - 둘 다 2글자 이상이고 가공품 접미어(액·가루·장·소스 등)로 끝나지 않을 때만 부분 일치를 허용한다.
 */
function keysMatch(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length < 2 || b.length < 2) return false;
  if (PROCESSED_KEY_SUFFIX.test(a) || PROCESSED_KEY_SUFFIX.test(b)) return false;
  return a.includes(b) || b.includes(a);
}

/** 기본 양념·상비 재료 — 없어도 부족 재료로 세지 않는다 (클라이언트 STAPLES와 같은 기준) */
const PANTRY_ROOTS = [
  '소금',
  '설탕',
  '간장',
  '참기름',
  '들기름',
  '식용유',
  '올리브유',
  '올리브오일',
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
  '미림',
  '올리고당',
  '물엿',
  '식초',
  '전분',
  '밀가루',
  '버터',
];

function isPantryIngredient(name?: string): boolean {
  const compact = stripAmount(String(name || '')).replace(/\s+/g, '');
  if (!compact) return false;
  // '물'은 '콩나물'처럼 다른 재료 이름 안에 들어가므로 한 글자 양념은 정확히 일치할 때만 본다.
  return PANTRY_ROOTS.some((root) =>
    root.length <= 1 ? compact === root : compact.includes(root)
  );
}

/** 밥은 늘 있는 상비 재료. 김밥·볶음밥 같은 요리명은 제외한다. */
function isPlainRiceName(raw?: string): boolean {
  const compact = stripAmount(String(raw || '')).replace(/[\s·,]/g, '');
  if (!compact) return false;
  return ['밥', '따뜻한밥', '공기밥', '찬밥', '흰밥', '쌀밥', '현미밥', '잡곡밥', '귀리밥'].includes(compact);
}

/** 완제품·밀키트는 레시피 재료로 쓰지 않는다 (밀키트 짝꿍 카드에서 따로 다룬다) */
const READY_MEAL_PATTERN =
  /빠네|샌드위치|치아바타|칼국수|떡볶이|즉석|리조또|피자|돈까스|핫도그|브리또|그라탕/;

function isReadyMeal(name?: string): boolean {
  return READY_MEAL_PATTERN.test(String(name || ''));
}

/* ==================================================================
 * 2. 실제 레시피 카탈로그
 *    - 요리명·재료·분량·순서는 실제 가정에서 해 먹는 방식으로 정리
 *    - 'p' 표시가 붙은 재료는 기본 양념(부족 재료에서 제외)
 * ================================================================== */

type Ing = [string, string] | [string, string, 'p'];
type Draft = {
  id: string;
  title: string;
  category: RecipeCategory;
  key: string[];
  ing: Ing[];
  steps: string[];
  minutes: number;
  difficulty: RecipeDifficulty;
  tip?: string;
};

const toRecipe = (d: Draft): RealRecipe => ({
  id: d.id,
  title: d.title,
  category: d.category,
  keyIngredients: d.key,
  ingredients: d.ing.map(([name, amount, flag]) => ({
    name,
    amount,
    pantry: flag === 'p',
  })),
  steps: d.steps,
  minutes: d.minutes,
  difficulty: d.difficulty,
  tip: d.tip,
});

const DRAFTS: Draft[] = [
  /* ---------------- 국·찌개 ---------------- */
  {
    id: 'beef-seaweed-soup',
    title: '소고기 미역국',
    category: '국·찌개',
    key: ['미역', '소고기'],
    ing: [
      ['자른미역', '10g'],
      ['소고기', '100g'],
      ['국간장', '1큰술', 'p'],
      ['다진 마늘', '1작은술', 'p'],
      ['참기름', '1큰술', 'p'],
      ['물', '1L', 'p'],
      ['소금', '약간', 'p'],
    ],
    steps: [
      '자른미역을 찬물에 10분 불려 물기를 꼭 짭니다.',
      '냄비에 참기름 1큰술을 두르고 소고기를 중불에서 겉면이 익을 때까지 볶습니다.',
      '불린 미역을 넣고 2분 더 볶아 미역 특유의 비린 향을 날립니다.',
      '물 1L를 붓고 끓어오르면 중약불로 줄여 15분 끓입니다.',
      '국간장과 다진 마늘로 간하고, 싱거우면 소금으로 맞춰 마무리합니다.',
    ],
    minutes: 25,
    difficulty: '쉬움',
    tip: '미역을 참기름에 충분히 볶아야 국물이 구수해집니다.',
  },
  {
    id: 'clam-seaweed-soup',
    title: '조개 미역국',
    category: '국·찌개',
    key: ['미역', '바지락'],
    ing: [
      ['자른미역', '8g'],
      ['바지락', '200g'],
      ['국간장', '1큰술', 'p'],
      ['다진 마늘', '1작은술', 'p'],
      ['참기름', '1큰술', 'p'],
      ['물', '1L', 'p'],
      ['대파', '1/2대'],
    ],
    steps: [
      '바지락은 소금물에 20분 담가 해감하고 껍질을 문질러 씻습니다.',
      '미역은 찬물에 10분 불려 물기를 짭니다.',
      '냄비에 참기름을 두르고 미역을 2분 볶다가 물 1L를 붓습니다.',
      '끓어오르면 바지락과 다진 마늘을 넣고 입이 벌어질 때까지 8분 끓입니다.',
      '국간장으로 간하고 송송 썬 대파를 올립니다.',
    ],
    minutes: 30,
    difficulty: '보통',
  },
  {
    id: 'egg-seaweed-soup',
    title: '계란 미역국',
    category: '국·찌개',
    key: ['미역', '계란'],
    ing: [
      ['자른미역', '6g'],
      ['계란', '2알'],
      ['국간장', '1큰술', 'p'],
      ['참기름', '1큰술', 'p'],
      ['물', '700ml', 'p'],
      ['대파', '1/2대'],
    ],
    steps: [
      '자른미역은 찬물에 5분 불려 물기를 뺍니다.',
      '냄비에 참기름을 두르고 미역을 1분 볶은 뒤 물 700ml를 붓고 끓입니다.',
      '끓어오르면 국간장으로 간하고 3분 더 끓입니다.',
      '계란을 풀어 국물에 천천히 돌려 넣고, 반쯤 익었을 때 송송 썬 대파를 올립니다.',
    ],
    minutes: 15,
    difficulty: '쉬움',
  },
  {
    id: 'tuna-kimchi-stew',
    title: '참치 김치찌개',
    category: '국·찌개',
    key: ['김치', '참치'],
    ing: [
      ['배추김치', '1/4포기'],
      ['참치캔', '1캔'],
      ['두부', '1/2모'],
      ['대파', '1/2대'],
      ['고춧가루', '1큰술', 'p'],
      ['다진 마늘', '1큰술', 'p'],
      ['참기름', '1큰술', 'p'],
      ['물', '500ml', 'p'],
    ],
    steps: [
      '김치는 2cm 폭으로 썰고 두부는 도톰하게 썹니다.',
      '냄비에 참기름을 두르고 김치를 3분 볶아 신맛을 날립니다.',
      '물 500ml와 고춧가루, 다진 마늘을 넣고 10분 끓입니다.',
      '참치캔의 기름을 살짝 빼고 넣은 뒤 두부와 대파를 넣어 3분 더 끓입니다.',
    ],
    minutes: 20,
    difficulty: '쉬움',
    tip: '김치가 충분히 익은 것이면 설탕을 반 작은술 넣어 산미를 잡아 주세요.',
  },
  {
    id: 'pork-kimchi-stew',
    title: '돼지고기 김치찌개',
    category: '국·찌개',
    key: ['김치', '돼지고기'],
    ing: [
      ['배추김치', '1/4포기'],
      ['돼지고기', '200g'],
      ['두부', '1/2모'],
      ['대파', '1대'],
      ['양파', '1/2개'],
      ['고춧가루', '1큰술', 'p'],
      ['다진 마늘', '1큰술', 'p'],
      ['국간장', '1큰술', 'p'],
      ['물', '600ml', 'p'],
    ],
    steps: [
      '김치는 한입 크기로, 돼지고기는 도톰하게 썰고 두부·양파·대파를 손질합니다.',
      '냄비에 돼지고기를 넣고 겉면이 하얗게 익을 때까지 볶습니다.',
      '김치와 고춧가루, 다진 마늘을 넣고 3분 볶아 감칠맛을 냅니다.',
      '물 600ml를 부어 끓어오르면 중불에서 15분 끓입니다.',
      '두부와 양파를 넣어 5분 더 끓이고 국간장으로 간한 뒤 대파를 올립니다.',
    ],
    minutes: 30,
    difficulty: '쉬움',
  },
  {
    id: 'sundubu-jjigae',
    title: '순두부찌개',
    category: '국·찌개',
    key: ['순두부'],
    ing: [
      ['순두부', '1봉'],
      ['계란', '1알'],
      ['배추김치', '1/3컵'],
      ['대파', '1/2대'],
      ['고춧가루', '1.5큰술', 'p'],
      ['다진 마늘', '1작은술', 'p'],
      ['참기름', '1큰술', 'p'],
      ['국간장', '1큰술', 'p'],
      ['물', '400ml', 'p'],
    ],
    steps: [
      '냄비에 참기름을 두르고 김치와 고춧가루를 1분 볶아 붉은 기름을 냅니다.',
      '물 400ml를 붓고 국간장과 다진 마늘로 간해 끓입니다.',
      '순두부를 숟가락으로 크게 떠 넣고 5분 끓입니다.',
      '계란을 가운데에 깨 넣고 반숙이 될 때까지 2분 더 끓인 뒤 대파를 올립니다.',
    ],
    minutes: 18,
    difficulty: '쉬움',
  },
  {
    id: 'doenjang-stew',
    title: '두부 된장찌개',
    category: '국·찌개',
    key: ['두부', '된장'],
    ing: [
      ['두부', '1/2모'],
      ['애호박', '1/2개'],
      ['감자', '1개'],
      ['양파', '1/2개'],
      ['청양고추', '2개'],
      ['대파', '1/2대'],
      ['된장', '2큰술', 'p'],
      ['다진 마늘', '1작은술', 'p'],
      ['물', '600ml', 'p'],
    ],
    steps: [
      '애호박·감자·양파·두부를 한입 크기로 썰고 청양고추와 대파를 송송 썹니다.',
      '냄비에 물 600ml를 끓이고 된장을 체에 걸러 풀어 줍니다.',
      '감자와 애호박, 양파를 넣고 7분 끓입니다.',
      '두부와 청양고추, 다진 마늘을 넣고 3분 더 끓인 뒤 대파를 올립니다.',
    ],
    minutes: 20,
    difficulty: '쉬움',
  },
  {
    id: 'budae-jjigae',
    title: '부대찌개',
    category: '국·찌개',
    key: ['스팸', '김치'],
    ing: [
      ['스팸', '1/2캔'],
      ['배추김치', '1/4포기'],
      ['두부', '1/2모'],
      ['라면사리', '1개'],
      ['대파', '1대'],
      ['고춧가루', '2큰술', 'p'],
      ['다진 마늘', '1큰술', 'p'],
      ['국간장', '1큰술', 'p'],
      ['물', '700ml', 'p'],
    ],
    steps: [
      '스팸과 두부는 도톰하게, 김치는 한입 크기로 썰어 냄비에 가지런히 담습니다.',
      '고춧가루·다진 마늘·국간장을 섞어 양념장을 만들어 가운데에 얹습니다.',
      '물 700ml를 부어 센 불에서 끓어오르면 중불로 줄여 7분 끓입니다.',
      '라면사리와 대파를 넣고 3분 더 끓여 면이 익으면 완성합니다.',
    ],
    minutes: 22,
    difficulty: '쉬움',
    tip: '치즈를 한 장 올리면 얼큰한 맛이 부드러워집니다.',
  },
  {
    id: 'eomuk-soup',
    title: '어묵국',
    category: '국·찌개',
    key: ['어묵'],
    ing: [
      ['어묵', '150g'],
      ['무', '100g'],
      ['대파', '1대'],
      ['국간장', '2큰술', 'p'],
      ['다진 마늘', '1작은술', 'p'],
      ['참기름', '1작은술', 'p'],
      ['물', '700ml', 'p'],
    ],
    steps: [
      '무는 얇게 나박 썰고 어묵은 한입 크기로 썹니다.',
      '냄비에 물 700ml와 무를 넣고 7분 끓여 무를 익힙니다.',
      '어묵과 다진 마늘, 국간장을 넣고 3분 더 끓입니다.',
      '송송 썬 대파와 참기름을 넣고 한소끔 끓여 마무리합니다.',
    ],
    minutes: 15,
    difficulty: '쉬움',
  },
  {
    id: 'kongnamul-soup',
    title: '콩나물국',
    category: '국·찌개',
    key: ['콩나물'],
    ing: [
      ['콩나물', '200g'],
      ['대파', '1/2대'],
      ['청양고추', '1개'],
      ['국간장', '1큰술', 'p'],
      ['다진 마늘', '1작은술', 'p'],
      ['소금', '약간', 'p'],
      ['물', '700ml', 'p'],
    ],
    steps: [
      '콩나물은 씻어 물기를 빼고 대파와 청양고추를 송송 썹니다.',
      '냄비에 물 700ml를 끓이고 콩나물을 넣어 뚜껑을 덮고 6분 끓입니다.',
      '국간장과 다진 마늘, 소금으로 간합니다.',
      '대파와 청양고추를 넣고 한소끔 더 끓입니다.',
    ],
    minutes: 12,
    difficulty: '쉬움',
  },
  {
    id: 'egg-soup',
    title: '계란국',
    category: '국·찌개',
    key: ['계란'],
    ing: [
      ['계란', '2알'],
      ['대파', '1/2대'],
      ['국간장', '1큰술', 'p'],
      ['다진 마늘', '1작은술', 'p'],
      ['참기름', '1작은술', 'p'],
      ['물', '600ml', 'p'],
    ],
    steps: [
      '냄비에 물 600ml와 국간장, 다진 마늘을 넣고 끓입니다.',
      '계란을 곱게 풀어 끓는 국물에 천천히 돌려 넣습니다.',
      '계란이 몽글몽글 익으면 송송 썬 대파를 넣습니다.',
      '참기름을 몇 방울 떨어뜨려 마무리합니다.',
    ],
    minutes: 10,
    difficulty: '쉬움',
  },
  {
    id: 'cold-seaweed-cucumber-soup',
    title: '미역 오이냉국',
    category: '국·찌개',
    key: ['미역', '오이'],
    ing: [
      ['자른미역', '5g'],
      ['오이', '1개'],
      ['양파', '1/4개'],
      ['식초', '3큰술', 'p'],
      ['설탕', '1큰술', 'p'],
      ['국간장', '1큰술', 'p'],
      ['통깨', '약간', 'p'],
      ['얼음', '한 컵'],
      ['물', '500ml', 'p'],
    ],
    steps: [
      '자른미역은 찬물에 5분 불려 물기를 뺍니다.',
      '오이는 얇게 썰고 양파는 가늘게 채 썹니다.',
      '볼에 물 500ml와 식초, 설탕, 국간장을 섞어 냉국물을 만듭니다.',
      '미역·오이·양파를 넣고 얼음을 띄워 통깨를 뿌립니다.',
    ],
    minutes: 10,
    difficulty: '쉬움',
  },

  /* ---------------- 볶음 ---------------- */
  {
    id: 'kimchi-fried-rice',
    title: '김치볶음밥',
    category: '볶음',
    key: ['김치'],
    ing: [
      ['배추김치', '1/2컵'],
      ['밥', '1공기'],
      ['계란', '1알'],
      ['대파', '1/2대'],
      ['고춧가루', '1작은술', 'p'],
      ['진간장', '1작은술', 'p'],
      ['참기름', '1큰술', 'p'],
      ['식용유', '2큰술', 'p'],
      ['김자반', '약간'],
    ],
    steps: [
      '김치는 잘게 다지고 대파는 송송 썹니다.',
      '팬에 식용유를 두르고 대파를 볶아 파기름을 냅니다.',
      '김치를 넣고 2분 볶아 신맛을 날린 뒤 고춧가루와 진간장을 더합니다.',
      '밥을 넣고 주걱으로 고슬고슬하게 볶습니다.',
      '그릇에 담고 계란 프라이와 김자반, 참기름을 올립니다.',
    ],
    minutes: 15,
    difficulty: '쉬움',
  },
  {
    id: 'spam-kimchi-fried-rice',
    title: '스팸 김치볶음밥',
    category: '볶음',
    key: ['스팸', '김치'],
    ing: [
      ['스팸', '1/2캔'],
      ['배추김치', '1/2컵'],
      ['밥', '1공기'],
      ['계란', '1알'],
      ['대파', '1/2대'],
      ['진간장', '1작은술', 'p'],
      ['참기름', '1큰술', 'p'],
      ['식용유', '1큰술', 'p'],
    ],
    steps: [
      '스팸은 깍둑 썰고 김치는 잘게 다집니다.',
      '팬에 기름을 두르고 스팸을 노릇하게 구운 뒤 따로 덜어 둡니다.',
      '같은 팬에 대파와 김치를 볶아 파기름과 산미를 날립니다.',
      '밥과 스팸을 넣고 진간장으로 간해 볶고, 계란 프라이를 올려 마무리합니다.',
    ],
    minutes: 15,
    difficulty: '쉬움',
  },
  {
    id: 'tuna-kimchi-fried-rice',
    title: '참치 김치볶음밥',
    category: '볶음',
    key: ['참치', '김치'],
    ing: [
      ['참치캔', '1캔'],
      ['배추김치', '1/2컵'],
      ['밥', '1공기'],
      ['대파', '1/2대'],
      ['마요네즈', '1큰술'],
      ['고춧가루', '1작은술', 'p'],
      ['참기름', '1큰술', 'p'],
      ['식용유', '1큰술', 'p'],
    ],
    steps: [
      '참치캔은 기름을 빼고 김치는 잘게 다집니다.',
      '팬에 기름을 두르고 대파와 김치를 2분 볶습니다.',
      '참치와 밥을 넣고 고춧가루로 간해 고슬고슬하게 볶습니다.',
      '불을 끄고 참기름을 두른 뒤 마요네즈를 살짝 올려 마무리합니다.',
    ],
    minutes: 15,
    difficulty: '쉬움',
  },
  {
    id: 'tomato-egg-stirfry',
    title: '토마토 계란볶음',
    category: '볶음',
    key: ['토마토', '계란'],
    ing: [
      ['방울토마토', '10알'],
      ['계란', '3알'],
      ['대파', '1/2대'],
      ['소금', '약간', 'p'],
      ['설탕', '1작은술', 'p'],
      ['식용유', '2큰술', 'p'],
    ],
    steps: [
      '방울토마토는 반으로 자르고 계란은 소금 한 꼬집을 넣어 풉니다.',
      '팬에 기름을 두르고 계란을 부어 반쯤 익으면 크게 저어 덜어 둡니다.',
      '같은 팬에 대파와 토마토를 넣고 3분 볶아 즙을 냅니다.',
      '계란을 다시 넣고 설탕과 소금으로 간해 가볍게 섞어 냅니다.',
    ],
    minutes: 12,
    difficulty: '쉬움',
    tip: '토마토 즙이 나오면 계란을 너무 오래 볶지 말고 바로 불을 끄세요.',
  },
  {
    id: 'chicken-soy-stirfry',
    title: '간장 닭가슴살 볶음',
    category: '볶음',
    key: ['닭가슴살'],
    ing: [
      ['닭가슴살', '200g'],
      ['양파', '1/2개'],
      ['대파', '1/2대'],
      ['진간장', '2큰술', 'p'],
      ['올리고당', '1큰술', 'p'],
      ['다진 마늘', '1큰술', 'p'],
      ['식용유', '1큰술', 'p'],
      ['후추', '약간', 'p'],
    ],
    steps: [
      '닭가슴살은 한입 크기로 썰어 후추로 밑간합니다.',
      '팬에 기름을 두르고 닭가슴살을 겉면이 하얗게 익을 때까지 굽습니다.',
      '양파와 대파를 넣고 2분 볶습니다.',
      '진간장·올리고당·다진 마늘을 섞어 부어 2분간 졸이듯 볶습니다.',
    ],
    minutes: 15,
    difficulty: '쉬움',
  },
  {
    id: 'eomuk-bokkeum',
    title: '어묵볶음',
    category: '볶음',
    key: ['어묵'],
    ing: [
      ['어묵', '200g'],
      ['양파', '1/2개'],
      ['대파', '1/2대'],
      ['진간장', '1.5큰술', 'p'],
      ['올리고당', '1큰술', 'p'],
      ['고추장', '1작은술', 'p'],
      ['다진 마늘', '1작은술', 'p'],
      ['식용유', '1큰술', 'p'],
      ['통깨', '약간', 'p'],
    ],
    steps: [
      '어묵은 한입 크기로 썰고 양파와 대파를 채 썹니다.',
      '팬에 기름을 두르고 어묵을 2분 볶아 겉면을 살짝 굽습니다.',
      '양파와 대파를 넣고 2분 더 볶습니다.',
      '진간장·올리고당·고추장·다진 마늘을 넣고 2분 볶아 통깨를 뿌립니다.',
    ],
    minutes: 12,
    difficulty: '쉬움',
    tip: '어묵을 끓는 물에 30초 데친 뒤 볶으면 기름기가 줄어듭니다.',
  },
  {
    id: 'zucchini-stirfry',
    title: '애호박볶음',
    category: '볶음',
    key: ['애호박'],
    ing: [
      ['애호박', '1개'],
      ['양파', '1/4개'],
      ['대파', '1/2대'],
      ['새우젓', '1작은술'],
      ['다진 마늘', '1작은술', 'p'],
      ['참기름', '1작은술', 'p'],
      ['식용유', '1큰술', 'p'],
      ['통깨', '약간', 'p'],
    ],
    steps: [
      '애호박은 반달 모양으로 도톰하게 썰고 양파와 대파를 썹니다.',
      '팬에 기름을 두르고 애호박을 2분 볶아 겉면을 익힙니다.',
      '양파와 다진 마늘을 넣고 1분 볶습니다.',
      '새우젓으로 간하고 대파와 참기름, 통깨를 넣어 마무리합니다.',
    ],
    minutes: 10,
    difficulty: '쉬움',
  },
  {
    id: 'eggplant-stirfry',
    title: '가지볶음',
    category: '볶음',
    key: ['가지'],
    ing: [
      ['가지', '2개'],
      ['양파', '1/4개'],
      ['대파', '1/2대'],
      ['진간장', '1.5큰술', 'p'],
      ['다진 마늘', '1작은술', 'p'],
      ['참기름', '1작은술', 'p'],
      ['식용유', '2큰술', 'p'],
      ['통깨', '약간', 'p'],
    ],
    steps: [
      '가지는 5cm 길이로 썰어 반으로 갈라 겉면에 칼집을 냅니다.',
      '팬에 기름을 넉넉히 두르고 가지를 중불에서 3분 굽습니다.',
      '양파와 대파, 다진 마늘을 넣고 2분 볶습니다.',
      '진간장을 둘러 1분 더 볶고 참기름과 통깨로 마무리합니다.',
    ],
    minutes: 12,
    difficulty: '쉬움',
  },
  {
    id: 'mushroom-bokkeum',
    title: '새송이버섯 볶음',
    category: '볶음',
    key: ['버섯'],
    ing: [
      ['새송이버섯', '1팩'],
      ['양파', '1/4개'],
      ['대파', '1/2대'],
      ['진간장', '1큰술', 'p'],
      ['다진 마늘', '1작은술', 'p'],
      ['참기름', '1작은술', 'p'],
      ['식용유', '1큰술', 'p'],
      ['통깨', '약간', 'p'],
    ],
    steps: [
      '새송이버섯은 밑동을 자르고 도톰하게 썹니다.',
      '팬에 기름을 두르고 버섯을 2분 볶아 물기를 날립니다.',
      '양파와 대파, 다진 마늘을 넣고 2분 더 볶습니다.',
      '진간장과 참기름을 넣어 30초 볶고 통깨를 뿌립니다.',
    ],
    minutes: 10,
    difficulty: '쉬움',
  },
  {
    id: 'seaweed-bokkeum',
    title: '미역 볶음',
    category: '볶음',
    key: ['미역'],
    ing: [
      ['자른미역', '15g'],
      ['양파', '1/2개'],
      ['대파', '1/2대'],
      ['국간장', '1큰술', 'p'],
      ['다진 마늘', '1작은술', 'p'],
      ['들기름', '1큰술', 'p'],
      ['통깨', '약간', 'p'],
    ],
    steps: [
      '자른미역은 찬물에 10분 불려 물기를 꼭 짭니다.',
      '팬에 들기름을 두르고 미역을 중불에서 3분 볶습니다.',
      '양파와 대파, 다진 마늘을 넣고 2분 더 볶습니다.',
      '국간장으로 간하고 통깨를 뿌려 담아냅니다.',
    ],
    minutes: 15,
    difficulty: '쉬움',
    tip: '불린 미역은 3cm 정도로 한 번 더 썰어야 먹기 좋습니다.',
  },
  {
    id: 'doenjang-tofu-bokkeum',
    title: '두부 김치',
    category: '볶음',
    key: ['두부', '김치'],
    ing: [
      ['두부', '1모'],
      ['배추김치', '1/3포기'],
      ['양파', '1/2개'],
      ['대파', '1/2대'],
      ['고춧가루', '1큰술', 'p'],
      ['설탕', '1작은술', 'p'],
      ['참기름', '1큰술', 'p'],
      ['식용유', '1큰술', 'p'],
    ],
    steps: [
      '두부는 도톰하게 썰어 키친타월로 물기를 뺍니다.',
      '팬에 기름을 두르고 두부를 앞뒤로 노릇하게 부쳐 그릇에 담습니다.',
      '같은 팬에 김치와 양파를 넣고 4분 볶습니다.',
      '고춧가루와 설탕, 참기름으로 간해 두부 위에 얹고 대파를 올립니다.',
    ],
    minutes: 20,
    difficulty: '쉬움',
  },
  {
    id: 'mapa-tofu',
    title: '마파두부',
    category: '볶음',
    key: ['두부'],
    ing: [
      ['두부', '1모'],
      ['돼지고기', '100g'],
      ['대파', '1/2대'],
      ['마늘', '3쪽', 'p'],
      ['두반장', '1큰술'],
      ['진간장', '1큰술', 'p'],
      ['고춧가루', '1작은술', 'p'],
      ['전분', '1큰술', 'p'],
      ['식용유', '1큰술', 'p'],
    ],
    steps: [
      '두부는 2cm 크기로 썰어 끓는 물에 1분 데쳐 물기를 뺍니다.',
      '팬에 기름을 두르고 다진 돼지고기를 볶다가 다진 마늘과 대파를 넣습니다.',
      '두반장과 고춧가루를 넣고 1분 볶아 고추기름을 냅니다.',
      '물 150ml와 진간장을 넣고 끓으면 두부를 넣어 3분 졸입니다.',
      '전분물로 농도를 맞추고 대파를 뿌려 마무리합니다.',
    ],
    minutes: 20,
    difficulty: '보통',
  },

  /* ---------------- 구이·조림 ---------------- */
  {
    id: 'soy-tofu-braise',
    title: '간장 두부조림',
    category: '구이·조림',
    key: ['두부'],
    ing: [
      ['두부', '1모'],
      ['양파', '1/2개'],
      ['대파', '1/2대'],
      ['진간장', '2큰술', 'p'],
      ['올리고당', '1큰술', 'p'],
      ['고춧가루', '1작은술', 'p'],
      ['다진 마늘', '1작은술', 'p'],
      ['식용유', '2큰술', 'p'],
      ['통깨', '약간', 'p'],
    ],
    steps: [
      '두부는 1.5cm 두께로 썰어 키친타월로 물기를 뺍니다.',
      '팬에 기름을 두르고 두부를 앞뒤로 노릇하게 굽습니다.',
      '진간장·올리고당·고춧가루·다진 마늘·물 3큰술을 섞어 양념장을 만듭니다.',
      '두부 사이에 양파를 넣고 양념장을 부어 3분 졸입니다.',
      '대파와 통깨를 올려 마무리합니다.',
    ],
    minutes: 18,
    difficulty: '쉬움',
  },
  {
    id: 'pan-fried-tofu',
    title: '두부 부침',
    category: '전·부침',
    key: ['두부'],
    ing: [
      ['두부', '1모'],
      ['대파', '1/2대'],
      ['소금', '약간', 'p'],
      ['식용유', '2큰술', 'p'],
      ['참기름', '1작은술', 'p'],
    ],
    steps: [
      '두부는 1cm 두께로 썰어 키친타월로 물기를 뺍니다.',
      '소금을 살짝 뿌려 밑간합니다.',
      '팬에 기름을 두르고 두부를 앞뒤로 노릇하게 부칩니다.',
      '참기름을 살짝 두르고 송송 썬 대파를 올려 냅니다.',
    ],
    minutes: 12,
    difficulty: '쉬움',
  },
  {
    id: 'braised-spam-potato',
    title: '스팸 감자조림',
    category: '구이·조림',
    key: ['스팸', '감자'],
    ing: [
      ['스팸', '1캔'],
      ['감자', '2개'],
      ['양파', '1개'],
      ['진간장', '2큰술', 'p'],
      ['올리고당', '1큰술', 'p'],
      ['다진 마늘', '1작은술', 'p'],
      ['고춧가루', '1작은술', 'p'],
      ['물', '150ml', 'p'],
    ],
    steps: [
      '감자는 깍둑 썰어 찬물에 5분 담가 전분을 빼고 스팸과 양파를 썹니다.',
      '냄비에 진간장·올리고당·다진 마늘·고춧가루·물을 섞어 끓입니다.',
      '감자를 먼저 넣고 5분 조린 뒤 스팸과 양파를 넣습니다.',
      '국물이 자작해질 때까지 5분 더 조려 마무리합니다.',
    ],
    minutes: 22,
    difficulty: '쉬움',
  },
  {
    id: 'grilled-mackerel',
    title: '고등어구이',
    category: '구이·조림',
    key: ['고등어'],
    ing: [
      ['고등어', '1마리'],
      ['소금', '약간', 'p'],
      ['식용유', '1큰술', 'p'],
      ['레몬', '약간'],
    ],
    steps: [
      '고등어는 물기를 닦아 소금을 살짝 뿌리고 10분 둡니다.',
      '팬에 기름을 얇게 두르고 껍질 쪽부터 올려 중불에서 4분 굽습니다.',
      '뒤집어 3분 더 굽습니다.',
      '레몬을 곁들여 따뜻하게 냅니다.',
    ],
    minutes: 15,
    difficulty: '쉬움',
  },
  {
    id: 'mackerel-kimchi-braise',
    title: '고등어 김치조림',
    category: '구이·조림',
    key: ['고등어', '김치'],
    ing: [
      ['고등어', '1마리'],
      ['배추김치', '1/3포기'],
      ['무', '100g'],
      ['대파', '1대'],
      ['고춧가루', '1큰술', 'p'],
      ['다진 마늘', '1큰술', 'p'],
      ['국간장', '1큰술', 'p'],
      ['물', '200ml', 'p'],
    ],
    steps: [
      '고등어는 물기를 닦고 김치는 한입 크기로, 무는 도톰하게 썹니다.',
      '냄비에 김치와 무를 깔고 고등어를 올립니다.',
      '고춧가루·다진 마늘·국간장·물을 섞어 부어 끓입니다.',
      '끓어오르면 중약불에서 10분 조린 뒤 대파를 올립니다.',
    ],
    minutes: 25,
    difficulty: '보통',
  },
  {
    id: 'braised-potato',
    title: '감자조림',
    category: '구이·조림',
    key: ['감자'],
    ing: [
      ['감자', '3개'],
      ['양파', '1/2개'],
      ['대파', '1/2대'],
      ['진간장', '2큰술', 'p'],
      ['올리고당', '1큰술', 'p'],
      ['고춧가루', '1작은술', 'p'],
      ['다진 마늘', '1작은술', 'p'],
      ['물', '200ml', 'p'],
    ],
    steps: [
      '감자는 깍둑 썰어 찬물에 5분 담갔다가 물기를 뺍니다.',
      '냄비에 진간장·올리고당·고춧가루·다진 마늘·물을 넣고 끓입니다.',
      '감자와 양파를 넣고 중불에서 10분 조립니다.',
      '국물이 자작해지면 대파를 올려 마무리합니다.',
    ],
    minutes: 20,
    difficulty: '쉬움',
  },
  {
    id: 'chicken-steak',
    title: '닭가슴살 스테이크',
    category: '구이·조림',
    key: ['닭가슴살'],
    ing: [
      ['닭가슴살', '2조각'],
      ['방울토마토', '6알'],
      ['브로콜리', '1/2송이'],
      ['소금', '약간', 'p'],
      ['후추', '약간', 'p'],
      ['올리브유', '1큰술', 'p'],
      ['다진 마늘', '1작은술', 'p'],
    ],
    steps: [
      '닭가슴살은 두툼한 부분을 가로로 갈라 소금·후추·다진 마늘로 밑간합니다.',
      '팬에 올리브유를 두르고 닭가슴살을 중약불에서 앞뒤로 4분씩 굽습니다.',
      '브로콜리는 끓는 물에 1분 데치고 방울토마토는 반으로 자릅니다.',
      '닭가슴살을 그릇에 담고 브로콜리·방울토마토를 곁들입니다.',
    ],
    minutes: 20,
    difficulty: '쉬움',
    tip: '불을 줄여 천천히 익혀야 속까지 촉촉합니다.',
  },
  {
    id: 'braised-eomuk',
    title: '어묵 조림',
    category: '구이·조림',
    key: ['어묵'],
    ing: [
      ['어묵', '200g'],
      ['무', '100g'],
      ['청양고추', '1개'],
      ['진간장', '2큰술', 'p'],
      ['올리고당', '1큰술', 'p'],
      ['다진 마늘', '1작은술', 'p'],
      ['물', '150ml', 'p'],
    ],
    steps: [
      '어묵은 한입 크기로, 무는 얇게 썹니다.',
      '냄비에 진간장·올리고당·다진 마늘·물을 넣고 끓입니다.',
      '무를 먼저 넣어 5분 익힌 뒤 어묵을 넣고 5분 조립니다.',
      '청양고추를 어슷 썰어 넣고 1분 더 졸입니다.',
    ],
    minutes: 18,
    difficulty: '쉬움',
  },

  /* ---------------- 무침·샐러드 ---------------- */
  {
    id: 'kongnamul-muchim',
    title: '콩나물무침',
    category: '무침·샐러드',
    key: ['콩나물'],
    ing: [
      ['콩나물', '200g'],
      ['대파', '1/2대'],
      ['고춧가루', '1큰술', 'p'],
      ['다진 마늘', '1작은술', 'p'],
      ['참기름', '1큰술', 'p'],
      ['소금', '약간', 'p'],
      ['통깨', '약간', 'p'],
    ],
    steps: [
      '콩나물은 씻어 끓는 물에 소금을 약간 넣고 4분 삶습니다.',
      '찬물에 헹궈 물기를 꼭 짭니다.',
      '볼에 콩나물·고춧가루·다진 마늘·참기름·소금을 넣고 조물조물 무칩니다.',
      '송송 썬 대파와 통깨를 뿌려 담아냅니다.',
    ],
    minutes: 12,
    difficulty: '쉬움',
  },
  {
    id: 'cucumber-muchim',
    title: '오이무침',
    category: '무침·샐러드',
    key: ['오이'],
    ing: [
      ['오이', '2개'],
      ['양파', '1/4개'],
      ['고춧가루', '1큰술', 'p'],
      ['식초', '1큰술', 'p'],
      ['설탕', '1작은술', 'p'],
      ['다진 마늘', '1작은술', 'p'],
      ['참기름', '1작은술', 'p'],
      ['소금', '약간', 'p'],
    ],
    steps: [
      '오이는 반달 모양으로 얇게 썰어 소금에 5분 절입니다.',
      '물기를 가볍게 짜고 양파를 얇게 썹니다.',
      '고춧가루·식초·설탕·다진 마늘·참기름을 섞어 양념을 만듭니다.',
      '오이와 양파를 넣고 가볍게 버무립니다.',
    ],
    minutes: 10,
    difficulty: '쉬움',
  },
  {
    id: 'spinach-namul',
    title: '시금치나물',
    category: '무침·샐러드',
    key: ['시금치'],
    ing: [
      ['시금치', '1단'],
      ['다진 마늘', '1작은술', 'p'],
      ['참기름', '1큰술', 'p'],
      ['소금', '약간', 'p'],
      ['통깨', '약간', 'p'],
    ],
    steps: [
      '시금치는 뿌리를 다듬어 끓는 물에 소금을 넣고 30초 데칩니다.',
      '찬물에 헹궈 물기를 꼭 짜고 5cm 길이로 썹니다.',
      '볼에 시금치·다진 마늘·참기름·소금을 넣고 무칩니다.',
      '통깨를 뿌려 담아냅니다.',
    ],
    minutes: 10,
    difficulty: '쉬움',
  },
  {
    id: 'seaweed-muchim',
    title: '새콤 미역무침',
    category: '무침·샐러드',
    key: ['미역'],
    ing: [
      ['자른미역', '10g'],
      ['오이', '1/2개'],
      ['양파', '1/4개'],
      ['식초', '2큰술', 'p'],
      ['올리고당', '1큰술', 'p'],
      ['국간장', '1큰술', 'p'],
      ['참기름', '1작은술', 'p'],
      ['통깨', '약간', 'p'],
    ],
    steps: [
      '자른미역은 찬물에 10분 불려 끓는 물에 30초 데칩니다.',
      '찬물에 헹궈 물기를 꼭 짭니다.',
      '오이는 얇게 썰고 양파는 채 썹니다.',
      '식초·올리고당·국간장·참기름을 섞어 미역과 버무리고 통깨를 뿌립니다.',
    ],
    minutes: 15,
    difficulty: '쉬움',
  },
  {
    id: 'crab-salad',
    title: '맛살 샐러드',
    category: '무침·샐러드',
    key: ['맛살'],
    ing: [
      ['맛살', '1팩'],
      ['오이', '1/2개'],
      ['양파', '1/4개'],
      ['마요네즈', '3큰술'],
      ['머스타드', '1작은술'],
      ['설탕', '1작은술', 'p'],
      ['후추', '약간', 'p'],
    ],
    steps: [
      '맛살은 결대로 찢고 오이는 얇게 썰어 소금에 살짝 절입니다.',
      '양파는 얇게 썰어 찬물에 5분 담가 매운맛을 뺍니다.',
      '마요네즈·머스타드·설탕·후추를 섞어 소스를 만듭니다.',
      '물기를 뺀 재료에 소스를 넣고 가볍게 버무립니다.',
    ],
    minutes: 12,
    difficulty: '쉬움',
  },
  {
    id: 'chicken-salad',
    title: '닭가슴살 샐러드',
    category: '무침·샐러드',
    key: ['닭가슴살'],
    ing: [
      ['닭가슴살', '1조각'],
      ['방울토마토', '6알'],
      ['양상추', '3장'],
      ['오이', '1/2개'],
      ['오리엔탈드레싱', '2큰술'],
      ['소금', '약간', 'p'],
      ['후추', '약간', 'p'],
      ['올리브유', '1작은술', 'p'],
    ],
    steps: [
      '닭가슴살은 소금·후추를 뿌려 팬에 앞뒤로 익힌 뒤 한입 크기로 찢습니다.',
      '양상추는 한입 크기로 뜯고 오이와 방울토마토를 썹니다.',
      '볼에 채소와 닭가슴살을 담습니다.',
      '오리엔탈드레싱을 두르고 가볍게 버무립니다.',
    ],
    minutes: 15,
    difficulty: '쉬움',
  },
  {
    id: 'potato-salad',
    title: '감자 샐러드',
    category: '무침·샐러드',
    key: ['감자'],
    ing: [
      ['감자', '3개'],
      ['계란', '2알'],
      ['오이', '1/2개'],
      ['양파', '1/4개'],
      ['마요네즈', '4큰술'],
      ['소금', '약간', 'p'],
      ['후추', '약간', 'p'],
    ],
    steps: [
      '감자는 껍질을 벗겨 2cm 크기로 썰어 15분 삶습니다.',
      '계란은 10분 삶아 껍질을 벗기고 으깹니다.',
      '오이와 양파는 잘게 썰어 소금에 살짝 절였다 물기를 짭니다.',
      '뜨거운 감자를 가볍게 으깬 뒤 모든 재료와 마요네즈를 넣고 버무립니다.',
    ],
    minutes: 25,
    difficulty: '쉬움',
  },

  /* ---------------- 밥·죽 ---------------- */
  {
    id: 'omurice',
    title: '오므라이스',
    category: '밥·죽',
    key: ['계란'],
    ing: [
      ['계란', '3알'],
      ['밥', '1공기'],
      ['양파', '1/4개'],
      ['당근', '1/5개'],
      ['스팸', '1/4캔'],
      ['케첩', '3큰술'],
      ['버터', '1조각', 'p'],
      ['소금', '약간', 'p'],
      ['식용유', '1큰술', 'p'],
    ],
    steps: [
      '양파·당근·스팸은 잘게 다집니다.',
      '팬에 기름을 두르고 채소와 스팸을 볶다가 밥과 케첩 2큰술을 넣어 볶음밥을 만듭니다.',
      '볼에 계란을 풀고 소금을 약간 넣어 섞습니다.',
      '약불 팬에 버터를 녹이고 계란물을 부어 반쯤 익으면 밥을 가운데에 얹어 한쪽으로 접습니다.',
      '접시에 옮기고 케첩을 뿌립니다.',
    ],
    minutes: 20,
    difficulty: '보통',
  },
  {
    id: 'soy-egg-rice',
    title: '간장 계란밥',
    category: '밥·죽',
    key: ['계란'],
    ing: [
      ['계란', '2알'],
      ['밥', '1공기'],
      ['진간장', '1큰술', 'p'],
      ['참기름', '1큰술', 'p'],
      ['김자반', '약간'],
      ['대파', '1/2대'],
      ['통깨', '약간', 'p'],
    ],
    steps: [
      '팬에 기름을 살짝 두르고 계란 프라이를 반숙으로 부칩니다.',
      '따뜻한 밥에 진간장과 참기름을 넣어 먼저 비빕니다.',
      '계란 프라이와 김자반, 송송 썬 대파를 올립니다.',
      '통깨를 뿌려 비벼 먹습니다.',
    ],
    minutes: 8,
    difficulty: '쉬움',
  },
  {
    id: 'tuna-mayo-rice',
    title: '참치마요 덮밥',
    category: '밥·죽',
    key: ['참치'],
    ing: [
      ['참치캔', '1캔'],
      ['밥', '1공기'],
      ['계란', '1알'],
      ['마요네즈', '2큰술'],
      ['김자반', '약간'],
      ['대파', '1/2대'],
      ['진간장', '1작은술', 'p'],
      ['참기름', '1작은술', 'p'],
    ],
    steps: [
      '참치캔은 기름을 빼고 마요네즈와 진간장을 섞어 버무립니다.',
      '따뜻한 밥에 참기름을 살짝 두르고 그릇에 담습니다.',
      '참치 마요와 반숙 계란 프라이, 김자반, 송송 썬 대파를 올립니다.',
    ],
    minutes: 10,
    difficulty: '쉬움',
  },
  {
    id: 'kimjaban-jumeokbap',
    title: '김자반 주먹밥',
    category: '밥·죽',
    key: ['김자반'],
    ing: [
      ['김자반', '3큰술'],
      ['밥', '1공기'],
      ['참기름', '1큰술', 'p'],
      ['소금', '약간', 'p'],
      ['통깨', '약간', 'p'],
    ],
    steps: [
      '따뜻한 밥에 참기름과 소금을 넣고 가볍게 섞습니다.',
      '김자반과 통깨를 넣어 고루 버무립니다.',
      '한입 크기로 동그랗게 뭉쳐 주먹밥을 만듭니다.',
    ],
    minutes: 10,
    difficulty: '쉬움',
  },
  {
    id: 'oatmeal-porridge',
    title: '오트밀 죽',
    category: '밥·죽',
    key: ['오트밀'],
    ing: [
      ['오트밀', '1/2컵'],
      ['우유', '200ml'],
      ['꿀', '1큰술'],
      ['소금', '한 꼬집', 'p'],
      ['블루베리', '약간'],
    ],
    steps: [
      '냄비에 우유 200ml와 물 100ml를 넣고 약불로 데웁니다.',
      '오트밀과 소금 한 꼬집을 넣고 5분간 저어가며 끓입니다.',
      '걸쭉해지면 불을 끄고 꿀을 넣어 섞습니다.',
      '그릇에 담고 블루베리를 올립니다.',
    ],
    minutes: 10,
    difficulty: '쉬움',
  },
  {
    id: 'overnight-oats',
    title: '오버나이트 오트밀',
    category: '밥·죽',
    key: ['오트밀'],
    ing: [
      ['오트밀', '1/2컵'],
      ['우유', '150ml'],
      ['요거트', '3큰술'],
      ['꿀', '1큰술'],
      ['블루베리', '약간'],
      ['치아씨드', '1작은술'],
    ],
    steps: [
      '밀폐 용기에 오트밀과 우유, 요거트를 넣고 섞습니다.',
      '꿀과 치아씨드를 넣고 한 번 더 저어 냉장고에 넣습니다.',
      '6시간 이상(밤새) 불린 뒤 꺼내 블루베리를 올려 먹습니다.',
    ],
    minutes: 5,
    difficulty: '쉬움',
    tip: '전날 밤에 만들어 두면 아침에 바로 먹을 수 있습니다.',
  },
  {
    id: 'chia-pudding',
    title: '치아씨드 푸딩',
    category: '간식·음료',
    key: ['치아씨드'],
    ing: [
      ['치아씨드', '2큰술'],
      ['우유', '200ml'],
      ['꿀', '1큰술'],
      ['블루베리', '약간'],
    ],
    steps: [
      '용기에 우유와 치아씨드를 넣고 잘 섞습니다.',
      '10분 뒤 한 번 더 저어 씨앗이 뭉치지 않게 합니다.',
      '냉장고에 2시간 이상 두어 걸쭉해지면 꿀과 블루베리를 올립니다.',
    ],
    minutes: 5,
    difficulty: '쉬움',
  },
  {
    id: 'blueberry-smoothie',
    title: '블루베리 스무디',
    category: '간식·음료',
    key: ['블루베리'],
    ing: [
      ['블루베리', '1컵'],
      ['우유', '200ml'],
      ['요거트', '3큰술'],
      ['꿀', '1큰술'],
    ],
    steps: [
      '블루베리는 냉동이면 2분 실온에 두어 살짝 풀어 줍니다.',
      '믹서에 블루베리·우유·요거트·꿀을 넣고 곱게 갈아 줍니다.',
      '컵에 담아 바로 마십니다.',
    ],
    minutes: 5,
    difficulty: '쉬움',
  },
  {
    id: 'oat-pancake',
    title: '오트밀 팬케이크',
    category: '전·부침',
    key: ['오트밀', '계란'],
    ing: [
      ['오트밀', '1컵'],
      ['계란', '2알'],
      ['우유', '100ml'],
      ['베이킹파우더', '1작은술'],
      ['꿀', '1큰술'],
      ['식용유', '1큰술', 'p'],
      ['소금', '한 꼬집', 'p'],
    ],
    steps: [
      '오트밀을 믹서나 절구로 곱게 갈아 가루로 만듭니다.',
      '볼에 오트밀 가루·계란·우유·베이킹파우더·소금을 넣고 반죽합니다.',
      '약불로 달군 팬에 기름을 얇게 두르고 반죽을 한 국자씩 부칩니다.',
      '표면에 기포가 생기면 뒤집어 1분 더 익히고 꿀을 뿌립니다.',
    ],
    minutes: 15,
    difficulty: '쉬움',
  },
  {
    id: 'oat-banana-cookie',
    title: '오트밀 바나나 쿠키',
    category: '간식·음료',
    key: ['오트밀', '바나나'],
    ing: [
      ['오트밀', '1컵'],
      ['바나나', '2개'],
      ['치아씨드', '1큰술'],
      ['꿀', '1큰술'],
    ],
    steps: [
      '바나나는 볼에 넣고 포크로 곱게 으깹니다.',
      '오트밀과 치아씨드, 꿀을 넣고 반죽이 뭉쳐지게 섞습니다.',
      '180도 오븐 팬에 반죽을 숟가락으로 떠서 납작하게 놓습니다.',
      '15분 구워 식힙니다.',
    ],
    minutes: 25,
    difficulty: '쉬움',
  },

  /* ---------------- 면·파스타 ---------------- */
  {
    id: 'tomato-spaghetti',
    title: '토마토 스파게티',
    category: '면·파스타',
    key: ['파스타면', '토마토'],
    ing: [
      ['파스타면', '100g'],
      ['토마토', '3개'],
      ['양파', '1/2개'],
      ['마늘', '4쪽', 'p'],
      ['올리브유', '2큰술', 'p'],
      ['소금', '약간', 'p'],
      ['설탕', '1작은술', 'p'],
      ['파슬리', '약간'],
    ],
    steps: [
      '끓는 물에 소금을 넣고 파스타면을 포장 시간보다 1분 짧게 삶습니다.',
      '토마토는 데쳐 껍질을 벗기고 잘게 썰고, 양파와 마늘은 다집니다.',
      '팬에 올리브유를 두르고 마늘과 양파를 볶아 향을 냅니다.',
      '토마토와 설탕, 소금을 넣고 10분 졸여 소스를 만듭니다.',
      '삶은 면과 면수 2큰술을 넣고 2분 볶아 파슬리를 뿌립니다.',
    ],
    minutes: 25,
    difficulty: '보통',
  },
  {
    id: 'aglio-e-olio',
    title: '알리오 올리오',
    category: '면·파스타',
    key: ['파스타면'],
    ing: [
      ['파스타면', '100g'],
      ['마늘', '6쪽', 'p'],
      ['올리브유', '4큰술', 'p'],
      ['페페론치노', '2개'],
      ['소금', '약간', 'p'],
      ['파슬리', '약간'],
    ],
    steps: [
      '끓는 물에 소금을 넣고 파스타면을 삶습니다.',
      '팬에 올리브유와 얇게 썬 마늘을 넣고 약불에서 노릇하게 볶습니다.',
      '페페론치노를 잘라 넣고 30초 볶습니다.',
      '삶은 면과 면수 3큰술을 넣고 2분간 버무리듯 볶아 파슬리를 뿌립니다.',
    ],
    minutes: 15,
    difficulty: '쉬움',
    tip: '마늘은 약불에서 천천히 볶아야 쌉싸름하지 않습니다.',
  },
  {
    id: 'cream-pasta',
    title: '베이컨 크림 파스타',
    category: '면·파스타',
    key: ['파스타면', '베이컨'],
    ing: [
      ['파스타면', '100g'],
      ['베이컨', '100g'],
      ['생크림', '200ml'],
      ['우유', '100ml'],
      ['양파', '1/2개'],
      ['마늘', '3쪽', 'p'],
      ['소금', '약간', 'p'],
      ['후추', '약간', 'p'],
    ],
    steps: [
      '끓는 물에 소금을 넣고 파스타면을 삶습니다.',
      '팬에 베이컨을 넣고 노릇하게 볶아 기름을 냅니다.',
      '다진 마늘과 양파를 넣고 2분 볶습니다.',
      '생크림과 우유를 부어 약불에서 끓입니다.',
      '삶은 면을 넣고 소금·후추로 간해 2분 볶습니다.',
    ],
    minutes: 20,
    difficulty: '보통',
  },
  {
    id: 'shrimp-tomato-pasta',
    title: '새우 토마토 파스타',
    category: '면·파스타',
    key: ['파스타면', '새우'],
    ing: [
      ['파스타면', '100g'],
      ['새우', '10마리'],
      ['토마토', '2개'],
      ['양파', '1/2개'],
      ['마늘', '3쪽', 'p'],
      ['올리브유', '2큰술', 'p'],
      ['소금', '약간', 'p'],
      ['후추', '약간', 'p'],
    ],
    steps: [
      '새우는 내장을 빼고 소금·후추로 밑간합니다.',
      '끓는 물에 소금을 넣고 파스타면을 삶습니다.',
      '팬에 올리브유를 두르고 마늘을 볶다가 새우를 넣어 익힙니다.',
      '토마토와 양파를 넣고 7분 졸여 소스를 만듭니다.',
      '삶은 면을 넣고 2분 볶아 간을 맞춥니다.',
    ],
    minutes: 25,
    difficulty: '보통',
  },
  {
    id: 'japchae',
    title: '잡채',
    category: '면·파스타',
    key: ['당면'],
    ing: [
      ['당면', '100g'],
      ['돼지고기', '100g'],
      ['양파', '1개'],
      ['당근', '1/2개'],
      ['시금치', '1/3단'],
      ['진간장', '3큰술', 'p'],
      ['설탕', '1큰술', 'p'],
      ['참기름', '2큰술', 'p'],
      ['통깨', '약간', 'p'],
    ],
    steps: [
      '당면은 찬물에 20분 불려 끓는 물에 5분 삶습니다.',
      '돼지고기는 진간장과 설탕으로 밑간합니다.',
      '팬에 기름을 두르고 돼지고기, 양파, 당근을 순서대로 볶습니다.',
      '삶은 당면을 넣고 간장·설탕·참기름으로 간해 센 불에서 3분 볶습니다.',
      '데친 시금치와 통깨를 넣어 마무리합니다.',
    ],
    minutes: 35,
    difficulty: '보통',
  },
  {
    id: 'eomuk-udon',
    title: '어묵 우동',
    category: '면·파스타',
    key: ['어묵'],
    ing: [
      ['어묵', '100g'],
      ['우동사리', '1개'],
      ['대파', '1대'],
      ['국간장', '2큰술', 'p'],
      ['다진 마늘', '1작은술', 'p'],
      ['물', '700ml', 'p'],
    ],
    steps: [
      '어묵은 한입 크기로, 대파는 어슷하게 썹니다.',
      '냄비에 물 700ml와 국간장을 넣고 끓입니다.',
      '어묵과 우동사리를 넣어 4분 끓입니다.',
      '대파를 넣고 한소끔 더 끓여 마무리합니다.',
    ],
    minutes: 12,
    difficulty: '쉬움',
  },
  {
    id: 'potato-soup',
    title: '감자 수프',
    category: '국·찌개',
    key: ['감자'],
    ing: [
      ['감자', '3개'],
      ['양파', '1/2개'],
      ['우유', '200ml'],
      ['버터', '1조각', 'p'],
      ['소금', '약간', 'p'],
      ['후추', '약간', 'p'],
    ],
    steps: [
      '감자와 양파는 얇게 썹니다.',
      '냄비에 버터를 녹이고 양파를 볶다가 감자를 넣어 3분 볶습니다.',
      '물 300ml를 부어 감자가 익을 때까지 12분 끓입니다.',
      '믹서에 갈아 다시 냄비에 담고 우유를 넣어 데웁니다.',
      '소금·후추로 간합니다.',
    ],
    minutes: 25,
    difficulty: '쉬움',
  },
  {
    id: 'tomato-soup',
    title: '토마토 수프',
    category: '국·찌개',
    key: ['토마토'],
    ing: [
      ['토마토', '4개'],
      ['양파', '1개'],
      ['마늘', '2쪽', 'p'],
      ['버터', '1조각', 'p'],
      ['우유', '150ml'],
      ['소금', '약간', 'p'],
      ['후추', '약간', 'p'],
    ],
    steps: [
      '토마토는 데쳐 껍질을 벗기고 양파와 마늘은 잘게 썹니다.',
      '냄비에 버터를 녹이고 양파와 마늘을 볶아 향을 냅니다.',
      '토마토를 넣고 10분 끓여 부드러워지면 믹서에 갈아 줍니다.',
      '다시 냄비에 담아 우유를 넣고 데우며 소금·후추로 간합니다.',
    ],
    minutes: 25,
    difficulty: '보통',
  },

  /* ---------------- 전·부침 ---------------- */
  {
    id: 'egg-roll',
    title: '계란말이',
    category: '전·부침',
    key: ['계란'],
    ing: [
      ['계란', '4알'],
      ['대파', '1/2대'],
      ['당근', '1/4개'],
      ['소금', '약간', 'p'],
      ['식용유', '1큰술', 'p'],
    ],
    steps: [
      '계란을 풀고 송송 썬 대파와 잘게 다진 당근, 소금을 넣어 섞습니다.',
      '약불로 달군 팬에 기름을 얇게 두르고 계란물을 부어 줍니다.',
      '반쯤 익으면 한쪽부터 천천히 말아 줍니다.',
      '남은 계란물을 이어 부어가며 두툼하게 말아 한 김 식힌 뒤 썰어 냅니다.',
    ],
    minutes: 12,
    difficulty: '보통',
    tip: '약불에서 천천히 말아야 부서지지 않습니다.',
  },
  {
    id: 'egg-jiim',
    title: '뚝배기 계란찜',
    category: '전·부침',
    key: ['계란'],
    ing: [
      ['계란', '3알'],
      ['대파', '1/2대'],
      ['물', '150ml', 'p'],
      ['새우젓', '1작은술'],
      ['참기름', '1작은술', 'p'],
      ['통깨', '약간', 'p'],
    ],
    steps: [
      '계란을 풀고 물 150ml와 새우젓을 넣어 곱게 섞습니다.',
      '뚝배기에 부어 약불에 올리고 주걱으로 저어가며 익힙니다.',
      '몽글몽글하게 익으면 송송 썬 대파와 참기름, 통깨를 올립니다.',
    ],
    minutes: 12,
    difficulty: '쉬움',
  },
  {
    id: 'zucchini-jeon',
    title: '애호박전',
    category: '전·부침',
    key: ['애호박'],
    ing: [
      ['애호박', '1개'],
      ['계란', '2알'],
      ['부침가루', '1/2컵'],
      ['소금', '약간', 'p'],
      ['식용유', '2큰술', 'p'],
    ],
    steps: [
      '애호박은 1cm 두께로 썰어 소금을 살짝 뿌립니다.',
      '부침가루를 앞뒤로 묻히고 계란물에 적십니다.',
      '팬에 기름을 두르고 애호박을 올려 앞뒤로 노릇하게 부칩니다.',
      '키친타월에 잠시 올려 기름을 뺀 뒤 담아냅니다.',
    ],
    minutes: 18,
    difficulty: '쉬움',
  },
  {
    id: 'kimchi-jeon',
    title: '김치전',
    category: '전·부침',
    key: ['김치'],
    ing: [
      ['배추김치', '1컵'],
      ['부침가루', '1컵'],
      ['대파', '1/2대'],
      ['물', '1/2컵', 'p'],
      ['식용유', '3큰술', 'p'],
    ],
    steps: [
      '김치는 잘게 썰고 대파는 송송 썹니다.',
      '볼에 부침가루와 물을 섞어 반죽하고 김치와 대파를 넣습니다.',
      '팬에 기름을 넉넉히 두르고 반죽을 펴서 중불에서 부칩니다.',
      '아래면이 노릇해지면 뒤집어 2분 더 부쳐 냅니다.',
    ],
    minutes: 15,
    difficulty: '쉬움',
  },
  {
    id: 'potato-jeon',
    title: '감자전',
    category: '전·부침',
    key: ['감자'],
    ing: [
      ['감자', '3개'],
      ['부침가루', '2큰술'],
      ['소금', '약간', 'p'],
      ['식용유', '2큰술', 'p'],
    ],
    steps: [
      '감자는 껍질을 벗겨 강판이나 믹서로 곱게 갈아 줍니다.',
      '물기를 살짝 따라내고 부침가루와 소금을 넣어 반죽합니다.',
      '팬에 기름을 두르고 반죽을 얇게 펴서 앞뒤로 노릇하게 부칩니다.',
    ],
    minutes: 20,
    difficulty: '쉬움',
    tip: '갈아 둔 감자의 물을 조금 남기면 전이 더 쫀득합니다.',
  },

  /* ---------------- 한 그릇·기타 ---------------- */
  {
    id: 'caprese',
    title: '카프레제',
    category: '무침·샐러드',
    key: ['토마토', '치즈'],
    ing: [
      ['토마토', '2개'],
      ['모차렐라치즈', '1봉'],
      ['바질', '약간'],
      ['올리브유', '2큰술', 'p'],
      ['발사믹식초', '1큰술'],
      ['소금', '약간', 'p'],
      ['후추', '약간', 'p'],
    ],
    steps: [
      '토마토는 1cm 두께로 썰고 모차렐라치즈도 같은 두께로 썹니다.',
      '접시에 토마토와 치즈를 번갈아 담습니다.',
      '올리브유와 발사믹식초, 소금·후추를 뿌립니다.',
      '바질을 올려 마무리합니다.',
    ],
    minutes: 10,
    difficulty: '쉬움',
  },
  {
    id: 'chicken-curry',
    title: '닭가슴살 카레',
    category: '볶음',
    key: ['닭가슴살'],
    ing: [
      ['닭가슴살', '200g'],
      ['감자', '2개'],
      ['양파', '1개'],
      ['당근', '1/2개'],
      ['카레가루', '2큰술'],
      ['식용유', '1큰술', 'p'],
      ['물', '500ml', 'p'],
    ],
    steps: [
      '닭가슴살과 채소를 한입 크기로 썹니다.',
      '냄비에 기름을 두르고 닭가슴살을 볶다가 양파·당근·감자를 넣어 3분 볶습니다.',
      '물 500ml를 부어 끓어오르면 10분 끓입니다.',
      '카레가루를 물에 풀어 넣고 3분 더 끓입니다.',
    ],
    minutes: 25,
    difficulty: '쉬움',
  },
  {
    id: 'soy-egg-jang',
    title: '간장 계란장',
    category: '간식·음료',
    key: ['계란'],
    ing: [
      ['계란', '6알'],
      ['진간장', '3큰술', 'p'],
      ['물', '3큰술', 'p'],
      ['올리고당', '1큰술', 'p'],
      ['대파', '1/2대'],
      ['청양고추', '1개'],
      ['마늘', '3쪽', 'p'],
      ['통깨', '약간', 'p'],
    ],
    steps: [
      '계란은 끓는 물에 7분 삶아 반숙으로 익혀 찬물에 식힌 뒤 껍질을 벗깁니다.',
      '진간장·물·올리고당을 섞어 양념장을 만듭니다.',
      '송송 썬 대파와 청양고추, 편 썬 마늘을 넣습니다.',
      '계란을 넣고 냉장고에 6시간 이상 담가 둡니다.',
    ],
    minutes: 15,
    difficulty: '쉬움',
    tip: '찬밥에 계란장 하나면 든든한 한 끼가 됩니다.',
  },
  {
    id: 'egg-tofu-jiim',
    title: '두부 계란찜',
    category: '전·부침',
    key: ['두부', '계란'],
    ing: [
      ['두부', '1/2모'],
      ['계란', '2알'],
      ['대파', '1/2대'],
      ['새우젓', '1작은술'],
      ['참기름', '1작은술', 'p'],
      ['물', '100ml', 'p'],
    ],
    steps: [
      '두부는 으깨고 계란을 풀어 함께 곱게 섞습니다.',
      '물 100ml와 새우젓을 넣고 체에 걸러 부드러운 계란물을 만듭니다.',
      '뚝배기에 부어 약불에서 저어가며 7분 익힙니다.',
      '대파와 참기름을 올려 마무리합니다.',
    ],
    minutes: 15,
    difficulty: '쉬움',
  },
  {
    id: 'tuna-mayo-kimbap',
    title: '참치마요 주먹밥',
    category: '밥·죽',
    key: ['참치'],
    ing: [
      ['참치캔', '1캔'],
      ['밥', '1공기'],
      ['마요네즈', '2큰술'],
      ['김자반', '2큰술'],
      ['참기름', '1작은술', 'p'],
      ['소금', '약간', 'p'],
    ],
    steps: [
      '참치캔은 기름을 빼고 마요네즈와 섞습니다.',
      '따뜻한 밥에 참기름과 소금을 넣고 가볍게 섞습니다.',
      '김자반을 넣고 버무린 뒤 참치 마요를 가운데 넣어 주먹밥을 뭉칩니다.',
    ],
    minutes: 12,
    difficulty: '쉬움',
  },
  {
    id: 'seaweed-doenjang-soup',
    title: '미역 된장국',
    category: '국·찌개',
    key: ['미역', '된장'],
    ing: [
      ['자른미역', '5g'],
      ['두부', '1/2모'],
      ['대파', '1/2대'],
      ['된장', '1.5큰술', 'p'],
      ['다진 마늘', '1작은술', 'p'],
      ['물', '600ml', 'p'],
    ],
    steps: [
      '미역은 찬물에 5분 불려 물기를 뺍니다.',
      '냄비에 물 600ml를 끓이고 된장을 풀어 넣습니다.',
      '미역을 넣고 5분 끓인 뒤 두부와 다진 마늘을 넣어 3분 더 끓입니다.',
      '대파를 송송 썰어 올려 마무리합니다.',
    ],
    minutes: 12,
    difficulty: '쉬움',
  },
  {
    id: 'kimchi-noodle',
    title: '김치 비빔국수',
    category: '면·파스타',
    key: ['김치'],
    ing: [
      ['배추김치', '1/2컵'],
      ['소면', '100g'],
      ['오이', '1/2개'],
      ['계란', '1알'],
      ['고추장', '1큰술', 'p'],
      ['고춧가루', '1큰술', 'p'],
      ['식초', '1큰술', 'p'],
      ['올리고당', '1큰술', 'p'],
      ['참기름', '1큰술', 'p'],
    ],
    steps: [
      '소면은 끓는 물에 3분 삶아 찬물에 헹궈 물기를 뺍니다.',
      '김치는 잘게 썰고 오이는 채 썹니다.',
      '고추장·고춧가루·식초·올리고당·참기름을 섞어 양념을 만듭니다.',
      '면과 김치·오이를 양념에 버무리고 계란 프라이를 올립니다.',
    ],
    minutes: 15,
    difficulty: '쉬움',
  },
  {
    id: 'crab-vegetable-stirfry',
    title: '맛살 야채볶음',
    category: '볶음',
    key: ['맛살'],
    ing: [
      ['맛살', '1팩'],
      ['양파', '1/2개'],
      ['애호박', '1/2개'],
      ['당근', '1/4개'],
      ['다진 마늘', '1작은술', 'p'],
      ['소금', '약간', 'p'],
      ['식용유', '1큰술', 'p'],
      ['통깨', '약간', 'p'],
    ],
    steps: [
      '맛살은 결대로 찢고 애호박·양파·당근은 채 썹니다.',
      '팬에 기름을 두르고 당근과 양파를 먼저 1분 볶습니다.',
      '애호박과 다진 마늘을 넣고 2분 더 볶습니다.',
      '맛살을 넣고 소금으로 간해 1분 볶은 뒤 통깨를 뿌립니다.',
    ],
    minutes: 12,
    difficulty: '쉬움',
  },
  {
    id: 'crab-egg-roll',
    title: '맛살 계란말이',
    category: '전·부침',
    key: ['맛살', '계란'],
    ing: [
      ['맛살', '1/2팩'],
      ['계란', '4알'],
      ['대파', '1/2대'],
      ['소금', '약간', 'p'],
      ['식용유', '1큰술', 'p'],
    ],
    steps: [
      '맛살은 잘게 찢고 대파는 송송 썹니다.',
      '계란을 풀어 맛살과 대파, 소금을 넣고 섞습니다.',
      '약불로 달군 팬에 기름을 얇게 두르고 계란물을 부어 반쯤 익으면 한쪽부터 말아 줍니다.',
      '한 김 식혀 도톰하게 썰어 냅니다.',
    ],
    minutes: 12,
    difficulty: '보통',
  },
  {
    id: 'fried-mandu',
    title: '군만두',
    category: '전·부침',
    key: ['만두'],
    ing: [
      ['냉동 만두', '6개'],
      ['식용유', '2큰술', 'p'],
      ['간장', '1큰술', 'p'],
      ['식초', '1큰술', 'p'],
    ],
    steps: [
      '냉동 만두는 겉면에 물을 살짝 묻힙니다.',
      '팬에 기름을 두르고 만두를 놓은 뒤 물 3큰술을 붓고 뚜껑을 덮어 5분 찝니다.',
      '물이 거의 사라지면 뚜껑을 열고 바닥을 노릇하게 굽습니다.',
      '간장과 식초를 섞어 양념장을 만들어 곁들입니다.',
    ],
    minutes: 12,
    difficulty: '쉬움',
  },
  {
    id: 'mandu-soup',
    title: '만두국',
    category: '국·찌개',
    key: ['만두'],
    ing: [
      ['냉동 만두', '6개'],
      ['계란', '1알'],
      ['대파', '1/2대'],
      ['국간장', '1큰술', 'p'],
      ['다진 마늘', '1작은술', 'p'],
      ['물', '700ml', 'p'],
    ],
    steps: [
      '냄비에 물 700ml와 국간장, 다진 마늘을 넣고 끓입니다.',
      '냉동 만두를 넣고 5분 끓입니다.',
      '계란을 풀어 국물에 천천히 풀고 송송 썬 대파를 넣습니다.',
      '한소끔 더 끓여 간을 확인합니다.',
    ],
    minutes: 15,
    difficulty: '쉬움',
  },
  {
    id: 'beef-bulgogi-rice',
    title: '소불고기 덮밥',
    category: '밥·죽',
    key: ['소고기'],
    ing: [
      ['소고기', '200g'],
      ['양파', '1개'],
      ['대파', '1대'],
      ['진간장', '3큰술', 'p'],
      ['설탕', '1큰술', 'p'],
      ['맛술', '2큰술', 'p'],
      ['다진 마늘', '1큰술', 'p'],
      ['참기름', '1큰술', 'p'],
      ['밥', '1공기'],
    ],
    steps: [
      '진간장·설탕·맛술·다진 마늘·참기름을 섞어 양념장을 만듭니다.',
      '소고기를 양념장에 10분 재웁니다.',
      '달군 팬에 소고기를 넣고 센 불에서 2분 볶습니다.',
      '양파와 대파를 넣고 2분 더 볶아 밥 위에 얹습니다.',
    ],
    minutes: 20,
    difficulty: '쉬움',
  },
];

const REAL_RECIPES: RealRecipe[] = DRAFTS.map(toRecipe);

/** 요리 이름으로 카탈로그에서 찾는다 (최근 추천 제외·중복 방지용) */
function findCatalogRecipe(title: string): RealRecipe | undefined {
  const target = stripAmount(title).replace(/\s+/g, '');
  if (!target) return undefined;
  return REAL_RECIPES.find((r) => r.title.replace(/\s+/g, '') === target);
}

/* ==================================================================
 * 3. 매칭·추천 엔진
 * ================================================================== */

interface PreparedFridgeItem {
  name: string;
  key: string;
  status: string;
  expiring: boolean;
  readyMeal: boolean;
}

function makeRandom(seed: number): () => number {
  let a = (Math.abs(Math.trunc(seed)) || 0x9e3779b9) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface RecipeMatchContext {
  fridge: PreparedFridgeItem[];
  expiringNames: string[];
}

interface RecipeEvaluation {
  recipe: RealRecipe;
  coverage: number;
  keyHit: number;
  score: number;
  ownedNames: string[];
  missing: RealRecipeIngredient[];
  expiringUsed: string[];
  hasKey: boolean;
}

function prepareFridge(inventory: FridgeItemLike[]): PreparedFridgeItem[] {
  return (inventory || [])
    .filter((item) => item && item.name && String(item.name).trim())
    .map((item) => {
      const rawName = String(item.name).trim();
      const status = String(item.status || '').trim();
      return {
        name: rawName,
        key: canonicalIngredientKey(rawName),
        status,
        expiring: status === 'warning' || status === 'expired',
        readyMeal: isReadyMeal(rawName),
      };
    });
}

function evaluateRecipe(recipe: RealRecipe, ctx: RecipeMatchContext): RecipeEvaluation {
  const usableFridge = ctx.fridge.filter((i) => !i.readyMeal);
  const ownedNames: string[] = [];
  const missing: RealRecipeIngredient[] = [];
  const expiringUsed = new Set<string>();

  recipe.ingredients.forEach((ing) => {
    const ingredientKey = canonicalIngredientKey(ing.name);
    const isRice = isPlainRiceName(ing.name);
    const pantry = ing.pantry || isPantryIngredient(ing.name) || isRice;

    const hit = usableFridge.find((item) => keysMatch(item.key, ingredientKey));
    if (hit) {
      if (!ownedNames.includes(hit.name)) ownedNames.push(hit.name);
      if (hit.expiring) expiringUsed.add(hit.name);
      return;
    }
    if (!pantry) missing.push(ing);
  });

  const countable = recipe.ingredients.filter(
    (ing) => !(ing.pantry || isPantryIngredient(ing.name) || isPlainRiceName(ing.name))
  );
  const coverage = countable.length === 0 ? 1 : (countable.length - missing.length) / countable.length;

  const matchedKeys = recipe.keyIngredients.filter((key) => {
    const target = canonicalIngredientKey(key);
    if (isPlainRiceName(key) || isPantryIngredient(key)) return true;
    return usableFridge.some((item) => keysMatch(item.key, target));
  });
  const keyHit = recipe.keyIngredients.length === 0 ? 1 : matchedKeys.length / recipe.keyIngredients.length;
  const hasKey = matchedKeys.length > 0;

  const expiringBonus = expiringUsed.size > 0 ? 1 : 0;
  const score = 0.45 * coverage + 0.35 * keyHit + 0.2 * expiringBonus;

  return {
    recipe,
    coverage,
    keyHit,
    score,
    ownedNames,
    missing,
    expiringUsed: Array.from(expiringUsed),
    hasKey,
  };
}

function weightedPick<T>(items: T[], weights: number[], rand: () => number): T {
  const total = weights.reduce((sum, w) => sum + Math.max(0, w), 0);
  if (total <= 0) return items[Math.min(items.length - 1, Math.floor(rand() * items.length))];
  let point = rand() * total;
  for (let i = 0; i < items.length; i += 1) {
    point -= Math.max(0, weights[i]);
    if (point <= 0) return items[i];
  }
  return items[items.length - 1];
}

interface RecommendOptions {
  variation?: number;
  seed?: number;
  excludeTitles?: string[];
  /** 사용자가 지정한 메인 재료 (있으면 그 재료가 주재료인 레시피만) */
  mainIngredients?: string[];
  /** 뽑을 레시피 수 (기본 5) */
  count?: number;
}

/**
 * 냉장고 재료로 실제 레시피 5개를 고른다.
 * - 주재료가 냉장고에 있는 레시피만 후보
 * - 부족 재료 3개 이하 우선(부족하면 5개까지 완화)
 * - 최근 추천 제외 + 점수 비례 가중 랜덤 → 새로고침마다 달라진다
 */
function recommendRealRecipes(
  inventory: FridgeItemLike[],
  options: RecommendOptions = {}
): RealRecipe[] {
  const count = Math.max(1, options.count || 5);
  const fridge = prepareFridge(inventory);
  const ctx: RecipeMatchContext = {
    fridge,
    expiringNames: fridge.filter((i) => i.expiring && !i.readyMeal).map((i) => i.name),
  };
  const rand = makeRandom(
    Math.abs(Math.trunc(options.variation || 0)) * 7919 +
      Math.abs(Math.trunc(options.seed || 0)) * 104729 +
      17
  );

  const requested = (options.mainIngredients || [])
    .map((name) => canonicalIngredientKey(name))
    .filter(Boolean);

  const evaluations = REAL_RECIPES.map((recipe) => evaluateRecipe(recipe, ctx)).filter((ev) => {
    if (requested.length === 0) return true;
    const keys = ev.recipe.keyIngredients.map((k) => canonicalIngredientKey(k));
    const names = ev.recipe.ingredients.map((i) => canonicalIngredientKey(i.name));
    return requested.some((req) => keys.some((k) => keysMatch(k, req)) || names.some((n) => keysMatch(n, req)));
  });

  const recent = (options.excludeTitles || [])
    .filter((t): t is string => typeof t === 'string')
    .map((t) => stripAmount(t).replace(/\s+/g, ''))
    .filter(Boolean);
  const isRecent = (recipe: RealRecipe) => {
    const compact = recipe.title.replace(/\s+/g, '');
    return recent.some((title) => title.includes(compact) || compact.includes(title));
  };

  // 후보 단계: 부족 재료가 적고 주재료가 있는 레시피 → 없으면 단계적으로 완화
  const tiers: ((ev: RecipeEvaluation) => boolean)[] = [
    (ev) => ev.hasKey && ev.missing.length <= 1,
    (ev) => ev.hasKey && ev.missing.length <= 2,
    (ev) => ev.hasKey && ev.missing.length <= 4,
    (ev) => ev.hasKey,
    (ev) => ev.coverage > 0,
  ];

  let candidates: RecipeEvaluation[] = [];
  for (const tier of tiers) {
    candidates = evaluations.filter(tier);
    if (candidates.length >= count * 2) break;
  }
  if (candidates.length === 0) {
    candidates = evaluations.slice().sort((a, b) => b.score - a.score).slice(0, count * 2);
  }

  const fresh = candidates.filter((ev) => !isRecent(ev.recipe));
  const pool = fresh.length >= count ? fresh : candidates;

  const picked: RecipeEvaluation[] = [];
  const usedCategories = new Map<string, number>();
  const usedKeyIngredients = new Set<string>();
  const usedMissingKeys = new Set<string>();
  const usedMissingSignatures = new Set<string>();

  const pickOne = (
    source: RecipeEvaluation[],
    opts: {
      requireFullKey?: boolean;
      minMissing?: number;
      maxMissing?: number;
      allowFallback?: boolean;
      /** true면 점수 차이를 완만하게 반영해 후보가 골고루 돌아간다 */
      soft?: boolean;
    } = {}
  ): RecipeEvaluation | null => {
    const remaining = source.filter((ev) => !picked.includes(ev));
    if (remaining.length === 0) return null;
    const signatureOf = (ev: RecipeEvaluation) =>
      ev.missing.map((ing) => canonicalIngredientKey(ing.name)).sort().join('|');
    const baseFiltered = remaining.filter((ev) => {
      if (opts.requireFullKey && ev.keyHit < 1) return false;
      if (opts.minMissing !== undefined && ev.missing.length < opts.minMissing) return false;
      if (opts.maxMissing !== undefined && ev.missing.length > opts.maxMissing) return false;
      return true;
    });
    if (baseFiltered.length === 0 && !opts.allowFallback) return null;
    const list = baseFiltered.length > 0 ? baseFiltered : remaining;

    const weights = list.map((ev) => {
      const categoryPenalty = usedCategories.has(ev.recipe.category) ? 0.55 : 1;
      const sharedKey = ev.recipe.keyIngredients.some((k) =>
        usedKeyIngredients.has(canonicalIngredientKey(k))
      );
      const keyPenalty = sharedKey ? 0.6 : 1;
      const expiringBoost = ev.expiringUsed.length > 0 ? 2.2 : 1;
      const overlap = ev.missing.length === 0
        ? 0
        : ev.missing.filter((ing) => usedMissingKeys.has(canonicalIngredientKey(ing.name))).length /
          ev.missing.length;
      // 장보기 목록이 앞 카드와 겹치면 뒤로 미룬다 (세 카드가 모두 '대파'만 사는 목록이 되지 않게)
      const shoppingPenalty = 1 - 0.7 * overlap;
      const sameListPenalty = usedMissingSignatures.has(signatureOf(ev)) ? 0.5 : 1;
      const jitter = 0.75 + rand() * 0.5;
      const base = opts.soft ? Math.pow(ev.score, 1.1) : ev.score * ev.score;
      return Math.max(
        0.05,
        base * categoryPenalty * keyPenalty * expiringBoost * shoppingPenalty * sameListPenalty * jitter
      );
    });

    const chosen = weightedPick(list, weights, rand);
    picked.push(chosen);
    usedCategories.set(chosen.recipe.category, (usedCategories.get(chosen.recipe.category) || 0) + 1);
    chosen.recipe.keyIngredients.forEach((k) => usedKeyIngredients.add(canonicalIngredientKey(k)));
    chosen.missing.forEach((ing) => usedMissingKeys.add(canonicalIngredientKey(ing.name)));
    usedMissingSignatures.add(
      chosen.missing.map((ing) => canonicalIngredientKey(ing.name)).sort().join('|')
    );
    return chosen;
  };

  // 1) 기한 임박 구출 — 임박 재료를 실제로 쓰는 레시피를 먼저 고른다.
  //    (임박 재료가 없으면 일반 추천에서 고른다. 그 안에서도 가중 랜덤이라 매번 달라진다.)
  const hasFullKeyRecipe = pool.some((ev) => ev.keyHit >= 1);
  // 기한 임박 재료가 있으면 그것을 쓰는 레시피 중에서 고른다(구출 카드).
  // 후보가 여럿이면 가중 랜덤으로 돌아가므로 매번 같은 요리가 나오지 않는다.
  const expiringPool = evaluations.filter(
    (ev) => ev.expiringUsed.length > 0 && ev.hasKey && !isRecent(ev.recipe)
  );
  pickOne(expiringPool.length > 0 ? expiringPool : pool, {
    requireFullKey: true,
    maxMissing: 2,
    allowFallback: !hasFullKeyRecipe,
    soft: true,
  });
  // 2) 남은 재료 한 끼 — 주재료를 모두 갖춘 다른 레시피
  pickOne(pool, { requireFullKey: true, maxMissing: 3, allowFallback: !hasFullKeyRecipe });
  // 3) '재료 몇 개만 더 사면' — 실제로 1~4개만 더 사면 되는 레시피
  while (picked.length < Math.min(count, 5)) {
    if (!pickOne(pool, { minMissing: 1, maxMissing: 4 })) break;
  }

  // 카탈로그가 아주 작은 냉장고에서도 5개를 채운다 (실제 레시피 안에서만)
  if (picked.length < count) {
    const rest = evaluations
      .slice()
      .sort((a, b) => b.score - a.score)
      .filter((ev) => !picked.includes(ev));
    while (picked.length < count && rest.length > 0) picked.push(rest.shift() as RecipeEvaluation);
  }

  return picked.map((ev) => ev.recipe);
}

/* ==================================================================
 * 4. 앱 응답 형태로 변환
 * ================================================================== */

interface RealRecipeBundle {
  urgentRecipe: {
    title: string;
    usedExpiringIngredients: string[];
    ingredients: string[];
    steps: string[];
    estimatedTimeMinutes: number;
    difficulty: RecipeDifficulty;
    chefTip?: string;
  };
  alternativeRecipe: {
    title: string;
    ingredients: string[];
    steps: string[];
    estimatedTimeMinutes: number;
    difficulty: RecipeDifficulty;
    chefTip?: string;
  };
  expansionRecipes: {
    title: string;
    currentIngredientsUsed: string[];
    missingIngredientsToBuy: string[];
    briefSteps: string;
    estimatedTimeMinutes: number;
    difficulty: RecipeDifficulty;
  }[];
  shoppingList: { item: string; reason: string }[];
  pickedTitles: string[];
}

const ingredientLine = (ing: RealRecipeIngredient) => `${ing.name} ${ing.amount}`.trim();

/** 실제 레시피 5개를 '구출 + 남은 재료 한 끼 + 재료 몇 개만 더 사면 3개'로 묶는다 */
function buildRealRecipeBundle(
  inventory: FridgeItemLike[],
  options: RecommendOptions = {}
): RealRecipeBundle {
  const picks = recommendRealRecipes(inventory, { ...options, count: 5 });
  const ctx: RecipeMatchContext = {
    fridge: prepareFridge(inventory),
    expiringNames: [],
  };

  const [urgentRecipe, alternativeRecipe, ...expansions] = picks;

  const urgentEval = evaluateRecipe(urgentRecipe, ctx);
  const altEval = evaluateRecipe(alternativeRecipe, ctx);

  const expansionRecipes = expansions.map((recipe) => {
    const ev = evaluateRecipe(recipe, ctx);
    const missing = ev.missing.slice(0, 4).map(ingredientLine);
    return {
      title: recipe.title,
      currentIngredientsUsed: ev.ownedNames.slice(0, 8),
      missingIngredientsToBuy: missing,
      briefSteps: recipe.steps.join('\n'),
      estimatedTimeMinutes: recipe.minutes,
      difficulty: recipe.difficulty,
    };
  });

  const shoppingList: { item: string; reason: string }[] = [];
  expansionRecipes.forEach((exp) => {
    exp.missingIngredientsToBuy.forEach((item) => {
      if (!shoppingList.some((entry) => entry.item === item)) {
        shoppingList.push({ item, reason: `‘${exp.title}’에 필요한 재료` });
      }
    });
  });

  return {
    urgentRecipe: {
      title: urgentRecipe.title,
      usedExpiringIngredients: urgentEval.expiringUsed,
      ingredients: urgentRecipe.ingredients.map(ingredientLine),
      steps: urgentRecipe.steps,
      estimatedTimeMinutes: urgentRecipe.minutes,
      difficulty: urgentRecipe.difficulty,
      chefTip: urgentRecipe.tip,
    },
    alternativeRecipe: {
      title: alternativeRecipe.title,
      ingredients: alternativeRecipe.ingredients.map(ingredientLine),
      steps: alternativeRecipe.steps,
      estimatedTimeMinutes: alternativeRecipe.minutes,
      difficulty: alternativeRecipe.difficulty,
      chefTip: alternativeRecipe.tip,
    },
    expansionRecipes,
    shoppingList: shoppingList.slice(0, 6),
    pickedTitles: picks.map((p) => p.title),
  };
}

/** 카탈로그 안내용 — 만개의 레시피 검색 링크 */
function recipeSourceUrl(title: string): string {
  return `https://www.10000recipe.com/recipe/list.html?q=${encodeURIComponent(title)}`;
}

/* === INLINE realRecipes END === */

// Smart fallback generator that strictly respects actual inventory ingredients without hallucination
function generateSmartChefFallback(
  textPrompt?: string,
  extraContext?: string,
  mainIngredients?: string[],
  currentIngredients?: FallbackIngredient[],
  mode?: 'extract' | 'recommend',
  variation = 0,
  excludeTitles: string[] = [],
  seed = 0
) {
  const combined = [textPrompt, extraContext].filter(Boolean).join(' ');
  const now = new Date();

  // 1. Gather concrete inventory items
  let inventory: FallbackIngredient[] = [];

  // In extract mode, ALWAYS parse newly entered textPrompt/extraContext first!
  if (mode === 'extract' && combined.trim()) {
    const tokens = combined
      .split(/[,;\n]+/)
      .map((t) => t.trim())
      .filter((t) => t.length > 0 && !t.includes('http') && !t.includes('{') && !t.includes('}'));

    inventory = tokens.slice(0, 20).map((t, idx) => parseSpokenIngredientToken(t, idx));
  } else if (Array.isArray(currentIngredients) && currentIngredients.length > 0) {
    inventory = currentIngredients
      .filter((i) => i && i.name && i.name.trim())
      .map((i) => ({
        name: i.name.trim(),
        quantity: i.quantity || '1개',
        expiryDate: i.expiryDate || addDaysToDate(estimateShelfLifeDaysWithDefault(i.name), now),
        status: (i.status as any) || 'fresh',
        itemType: i.itemType || 'ingredient',
      }));
  }

  // If no inventory gathered yet, parse from prompt text
  if (inventory.length === 0 && combined.trim()) {
    const tokens = combined
      .split(/[,;\n]+/)
      .map((t) => t.trim())
      .filter((t) => t.length > 0 && !t.includes('http') && !t.includes('{') && !t.includes('}'));

    inventory = tokens.slice(0, 20).map((t, idx) => parseSpokenIngredientToken(t, idx));
  }

  // 2. 실제 레시피 카탈로그에서 추천을 고른다.
  //    - 재료 이름을 요리 템플릿에 끼워 넣지 않는다. 카탈로그에 있는 실제 요리만 쓴다.
  const bundle = buildRealRecipeBundle(inventory, {
    variation,
    seed,
    excludeTitles,
    mainIngredients: Array.isArray(mainIngredients) ? mainIngredients : [],
  });

  return {
    parsedIngredients: inventory.map((item) => ({
      name: item.name,
      expiryDate:
        item.expiryDate || addDaysToDate(estimateShelfLifeDaysWithDefault(item.name), now),
      status: item.status || 'fresh',
      quantity: item.quantity || '1개',
      itemType: item.itemType || 'ingredient',
    })),
    recipes: {
      urgentRecipe: bundle.urgentRecipe,
      alternativeRecipe: bundle.alternativeRecipe,
      expansionRecipes: bundle.expansionRecipes,
    },
    shoppingList: bundle.shoppingList,
  };
}

// 밀키트·완제품이 있으면 '곁들임 사이드 한상' 조합을 붙인다 (폴백·Gemini 공통)
function attachMealKitPairing(
  data: any,
  inventory: any,
  offset: number = 0
) {
  if (!data || !data.recipes) return data;
  const pair = mealKitEngine.buildMealKitPairing(inventory || [], offset);
  if (pair) data.recipes.mealKitPair = pair;
  return data;
}

// '먹고 싶은 음식' 맞춤 레시피를 응답에 붙인다 (폴백·Gemini 공통)
function attachDesiredDish(
  data: any,
  desiredDish: string | undefined,
  inventory: any[] | null | undefined
) {
  const wanted = typeof desiredDish === 'string' ? desiredDish.trim() : '';
  if (!wanted || !data || !data.recipes) return data;
  const dish = buildDishRecipe(wanted, inventory || []);
  if (dish) data.recipes.dishRecipe = dish;
  return data;
}

// Gemini가 만든 dishRecipe를 실제 재고와 대조하고, 없으면 스마트 셰프 엔진으로 채운다.
function ensureDesiredDish(
  data: any,
  desiredDish: string | undefined,
  inventory: any[] | null | undefined
) {
  const wanted = typeof desiredDish === 'string' ? desiredDish.trim() : '';
  if (!wanted || !data || !data.recipes) return data;
  const sanitized = data.recipes.dishRecipe
    ? sanitizeDishRecipe(data.recipes.dishRecipe, inventory || [])
    : null;
  data.recipes.dishRecipe = sanitized || buildDishRecipe(wanted, inventory || []);
  return data;
}

// Helper to parse image input safely avoiding Gemini 400 base64 errors on SVGs
function parseImagePayload(imageBase64?: string, mimeType?: string): {
  inlineData?: { mimeType: string; data: string };
  extractedText?: string;
} {
  if (!imageBase64) return {};

  // Check if it's an SVG data URI or raw SVG XML
  if (imageBase64.includes('image/svg+xml') || imageBase64.includes('<svg')) {
    try {
      const decoded = decodeURIComponent(imageBase64);
      const matches = decoded.match(/<text[^>]*>(.*?)<\/text>/gi);
      const labels = matches
        ? matches.map((m) => m.replace(/<[^>]+>/g, '').trim()).filter(Boolean)
        : [];
      return {
        extractedText: labels.length > 0
          ? `[제출된 이미지(영수증/선반) 텍스트 라벨 추출]:\n${labels.join(', ')}`
          : undefined,
      };
    } catch (_) {
      return {};
    }
  }

  // Handle standard raster base64 data URLs: data:image/png;base64,...
  const match = imageBase64.match(/^data:([^;]+);base64,(.+)$/);
  if (match) {
    const detectedMime = match[1].toLowerCase();
    const rawData = match[2].trim();
    // Only accept valid raster image MIME types supported by Gemini
    if (
      detectedMime.includes('jpeg') ||
      detectedMime.includes('jpg') ||
      detectedMime.includes('png') ||
      detectedMime.includes('webp') ||
      detectedMime.includes('heic') ||
      detectedMime.includes('heif')
    ) {
      return {
        inlineData: {
          mimeType: detectedMime,
          data: rawData,
        },
      };
    }
  }

  // If raw base64 string provided without prefix
  if (!imageBase64.startsWith('data:') && !imageBase64.includes('<')) {
    return {
      inlineData: {
        mimeType: mimeType || 'image/jpeg',
        data: imageBase64.trim(),
      },
    };
  }

  return {};
}

async function handleAnalyze(body: any, res: any) {
  try {
    const { text, imageBase64, mimeType, mainIngredients, currentIngredients, mode, desiredDish, pairingOffset, variation, excludeTitles, seed } =
      body;
    const recipeVariation = Number(variation) || 0;
    const varietySeed = Number(seed) || 0;
    const avoidTitles: string[] = Array.isArray(excludeTitles)
      ? excludeTitles.filter((t: any) => typeof t === 'string').slice(0, 24)
      : [];
    const isExtractMode = mode === 'extract';
    const wantedDish =
      !isExtractMode && typeof desiredDish === 'string' ? desiredDish.trim() : '';
    const todayStr = formatDateLocal(new Date());

    const inventoryList: FallbackIngredient[] | null =
      Array.isArray(currentIngredients) && currentIngredients.length > 0
        ? currentIngredients
        : null;

    const parsedImage = parseImagePayload(imageBase64, mimeType);
    const combinedContext = [text, parsedImage.extractedText].filter(Boolean).join('\n');
    const mainDirective =
      Array.isArray(mainIngredients) && mainIngredients.length > 0
        ? `\n[★ 중요: 사용자가 지정한 메인 식재료: ${mainIngredients.join(', ')}]\n반드시 지정된 메인 식재료(${mainIngredients.join(', ')})를 주인공으로 삼아 맛있는 요리 레시피를 제안하세요.`
        : '';

    const dishDirective =
      wantedDish && !isExtractMode
        ? `\n\n[★ 사용자가 지금 먹고 싶어 하는 음식: "${wantedDish}" ★]
- recipes.dishRecipe에 반드시 "${wantedDish}" 레시피를 작성하세요. 다른 음식으로 바꾸지 마세요.
- 냉장고 보유 재료를 최대한 활용하고, 없는 재료는 보유 재료로 대체(substitutions)하거나 부족 재료(missingIngredientsToBuy)로 나누세요.
- steps에는 실제 보유·대체 재료 이름을 넣어 4~6단계로 구체적으로 쓰세요.`
        : '';

    const extractDirective = isExtractMode
      ? `\n\n[★ 신규 등록 추출 모드 ★]
- parsedIngredients 배열에는 오직 사용자가 지금 입력한 텍스트/음성 메모나 사진 속 신규 식재료들만 추출해 주세요(기존 냉장고 보유 목록을 중복 복사하지 마세요).
- 날짜가 적혀 있지 않은 품목도 오늘(${todayStr}) 기준으로 품목 특성에 맞는 예상 소비기한(YYYY-MM-DD)을 반드시 자동으로 채워주세요.`
      : '';

    // If current registered ingredients exist, construct a strict inventory list directive
    let inventoryDirective = '';
    if (!isExtractMode && inventoryList && inventoryList.length > 0) {
      const itemsFormatted = inventoryList
        .map(
          (i) =>
            `- ${i.name} (수량: ${i.quantity || '1개'}, 유통기한/보관일: ${i.expiryDate || '정보 없음'}, 상태: ${i.status || '확인 필요'}, 구분: ${i.itemType === 'side_dish' ? '반찬' : '식재료'})`
        )
        .join('\n');

      inventoryDirective = `\n\n[★ 사용자의 실제 냉장고 보유 식재료 목록 (총 ${inventoryList.length}개) ★]\n${itemsFormatted}\n
[★ 엄격 준수 규칙 - 식재료 임의 날조 절대 금지 ★]
1. 위 보유 식재료 목록에 존재하지 않는 재료(예: 콩나물이 없는데 콩나물 요리를 추천하거나, 콩나물을 usedExpiringIngredients에 넣는 행위)를 절대로 '유통기한 임박 레시피(urgentRecipe)'의 구출 재료(usedExpiringIngredients)나 주재료로 날조하지 마세요!
2. '유통기한 임박 레시피(urgentRecipe)'는 반드시 사용자의 실제 재고 중 유통기한이 가장 임박하거나 지난 재료(또는 사용자가 지정한 메인 재료)만을 최우선 구출 재료(usedExpiringIngredients)로 지정해야 합니다.
3. 기본 양념(소금, 간장, 참기름, 식용유, 설탕, 고춧가루, 다진 마늘, 밥 등)을 제외한 모든 새로운 재료는 오직 '확장 레시피(expansionRecipes)'의 '추가 구매 필요 재료(missingIngredientsToBuy)'나 '쇼핑 리스트(shoppingList)'에만 위치해야 합니다.
4. 사용자의 실제 재고(${inventoryList.map((i) => i.name).join(', ')})만을 바탕으로 최고의 레시피를 제안하세요.
5. 보유 목록에 샌드위치·칼국수·파스타·만두·피자·돈까스·볶음밥·떡볶이·찌개 같은 '완제품/밀키트'가 있으면 일반 요리 주재료로 볶거나 끓이지 말고, 포장대로 데워 먹는 품목으로만 다루세요. 이 품목의 곁들임 사이드 조합은 별도 카드로 표시됩니다.`;
    }

    // Gemini 연결 시에도 매번 다른 메뉴가 나오도록 이번 추천의 '변주'를 지시한다.
    const varietyStyles = [
      '담백한 구이·조림',
      '얼큰한 국물·찌개',
      '간단한 덮밥·볶음밥',
      '새콤한 무침·샐러드',
      '든든한 전골·볶음',
      '고소한 버터·간장 풍미',
    ];
    const styleHint =
      varietyStyles[Math.abs(recipeVariation * 7 + varietySeed + (isExtractMode ? 1 : 0)) % varietyStyles.length];
    const varietyDirective = isExtractMode
      ? ''
      : `\n\n[★ 이번 추천 변주 ★]\n- 이번에는 '${styleHint}' 쪽으로 메뉴를 구성해 주세요.\n- 최근에 추천한 메뉴(${avoidTitles.length ? avoidTitles.join(', ') : '없음'})와 겹치지 않게 서로 다른 요리를 제안하세요.`;

    const ai = getAIClient();
    if (!ai) {
      console.warn('GEMINI_API_KEY not found. Using intelligent chef fallback.');
      const fallback = generateSmartChefFallback(
        text,
        parsedImage.extractedText,
        mainIngredients,
        inventoryList || undefined,
        isExtractMode ? 'extract' : 'recommend',
        recipeVariation,
        avoidTitles,
        varietySeed
      );
      attachDesiredDish(fallback, wantedDish, inventoryList);
      attachMealKitPairing(fallback, inventoryList, Number(pairingOffset) || 0);
      return sendJson(res, 200, { success: true, data: fallback });
    }

    const contents: any[] = [];

    if (parsedImage.inlineData) {
      contents.push({
        inlineData: parsedImage.inlineData,
      });
      contents.push({
        text: `다음 냉장고 내부 또는 영수증 사진을 정밀 분석해주세요. 
식재료 이름과 추정 유통기한/상태를 파악하고, 유통기한 임박 레시피, 남은 재료 대체 레시피, 확장 레시피 및 쇼핑 리스트를 도출하세요.${mainDirective}${dishDirective}${extractDirective}${inventoryDirective}${varietyDirective}
사용자 추가 메모: ${combinedContext || '없음'}`,
      });
    } else {
      contents.push({
        text: `다음 냉장고 보관 식재료 텍스트(또는 음성 메모)를 정밀 분석해주세요:
"${combinedContext || '냉장고 재료'}"${mainDirective}${dishDirective}${extractDirective}${inventoryDirective}${varietyDirective}

식재료 이름, 수량, 유통기한(날짜 미입력 항목은 오늘 ${todayStr} 기준 품목별 예상 소비기한 자동 지정)을 파악하고, 3가지 핵심 레시피와 쇼핑 리스트를 도출하세요.`,
      });
    }

    // Wrap in Promise.race with a generous 18-second timeout to allow complete recipe generation
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Gemini API timeout - using smart chef engine')), 18000)
    );

    const geminiCall = ai.models.generateContent({
      model: 'gemini-3.8-flash',
      contents: { parts: contents },
      config: {
        systemInstruction: buildChefSystemInstruction(todayStr),
        responseMimeType: 'application/json',
        temperature: 0.7,
      },
    });

    const response = await Promise.race([geminiCall, timeoutPromise]);
    const outputText = response.text || '';
    let parsed: any;

    try {
      // Clean up markdown fences if present
      const cleaned = outputText
        .replace(/```json/gi, '')
        .replace(/```/g, '')
        .trim();
      parsed = JSON.parse(cleaned);
      if (Array.isArray(parsed?.parsedIngredients)) {
        parsed.parsedIngredients = ensureParsedIngredientsHaveExpiry(parsed.parsedIngredients);
      }
      if (parsed?.recipes && !isExtractMode) {
        parsed.recipes = sanitizeRecipesAgainstInventory(parsed.recipes, inventoryList);
        ensureDesiredDish(parsed, wantedDish, inventoryList);
      }
    } catch (parseErr) {
      console.error('Failed to parse model JSON:', parseErr, outputText);
      parsed = generateSmartChefFallback(
        text,
        parsedImage.extractedText,
        mainIngredients,
        inventoryList || undefined,
        isExtractMode ? 'extract' : 'recommend',
        recipeVariation,
        avoidTitles,
        varietySeed
      );
    }
    attachDesiredDish(parsed, wantedDish, inventoryList);
    if (!isExtractMode) attachMealKitPairing(parsed, inventoryList, Number(pairingOffset) || 0);

    return sendJson(res, 200, { success: true, data: parsed });
  } catch (err: any) {
    console.warn('Handling request with smart chef engine fallback:', err?.message || err);
    const parsedImage = parseImagePayload(body?.imageBase64, body?.mimeType);
    const fallback = generateSmartChefFallback(
      body?.text,
      parsedImage.extractedText,
      body?.mainIngredients,
      body?.currentIngredients,
      body?.mode === 'extract' ? 'extract' : 'recommend',
      Number(body?.variation) || 0,
      Array.isArray(body?.excludeTitles)
        ? body.excludeTitles.filter((t: any) => typeof t === 'string').slice(0, 24)
        : [],
      Number(body?.seed) || 0
    );
    attachDesiredDish(fallback, body?.desiredDish, body?.currentIngredients);
    attachMealKitPairing(fallback, body?.currentIngredients, Number(body?.pairingOffset) || 0);
    return sendJson(res, 200, {
      success: true,
      data: fallback,
      note: '스마트 셰프 레시피 엔진이 즉시 가동되었습니다.',
    });
  }
}

async function handleImage(body: any, res: any) {
  try {
    const { ingredientName } = body;
    if (!ingredientName) {
      return sendJson(res, 400, { error: 'ingredientName is required' });
    }

    const ai = getAIClient();
    if (!ai) {
      return sendJson(res, 200, { success: true, imageUrl: null });
    }

    const prompt = `A charming, stylized, illustrative culinary illustration of food ingredient "${ingredientName}". Cute storybook vector and watercolor art style, cozy kitchen aesthetic, isolated on a clean soft cream background, studio lighting, appetizing and whimsical food sticker, vibrant colors, high quality.`;

    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Image generation timeout')), 4500)
    );

    const callPromise = ai.models.generateContent({
      model: 'gemini-3.1-flash-lite-image',
      contents: {
        parts: [{ text: prompt }],
      },
      config: {
        imageConfig: {
          aspectRatio: '1:1',
        },
      },
    });

    const response = await Promise.race([callPromise, timeoutPromise]);
    let base64Data: string | null = null;

    if (response?.candidates?.[0]?.content?.parts) {
      for (const part of response.candidates[0].content.parts) {
        if (part.inlineData?.data) {
          const mime = part.inlineData.mimeType || 'image/png';
          base64Data = `data:${mime};base64,${part.inlineData.data}`;
          break;
        }
      }
    }

    return sendJson(res, 200, { success: true, imageUrl: base64Data });
  } catch (err: any) {
    console.warn('Image generation fallback used:', err?.message || err);
    return sendJson(res, 200, { success: true, imageUrl: null });
  }
}

async function handleTts(body: any, res: any) {
  try {
    const { text, voiceName = 'Kore' } = body;
    if (!text) {
      return sendJson(res, 400, { error: 'Text is required for TTS' });
    }

    const ai = getAIClient();
    if (!ai) {
      return sendJson(res, 503, { error: 'AI Client unavailable' });
    }

    const response = await ai.models.generateContent({
      model: 'gemini-3.8-flash-lite-tts',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `친절하고 명쾌한 한국인 셰프 어조로 말해주세요: ${text}`,
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: voiceName as any },
          },
        },
      },
    });

    const base64Audio =
      response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

    if (!base64Audio) {
      return sendJson(res, 500, { error: 'Audio generation failed' });
    }

    return sendJson(res, 200, { success: true, audioBase64: base64Audio });
  } catch (err: any) {
    console.error('TTS error:', err);
    return sendJson(res, 500, { error: err.message || 'TTS failed' });
  }
}

export default async function handler(req: any, res: any) {
  const path = String(req.url || '').split('?')[0].replace(/\/$/, '');
  try {
    if (path.endsWith('/api/health') || path.endsWith('/health')) {
      return sendJson(res, 200, {
        ok: true,
        runtime: 'vercel',
        hasGeminiKey: !!process.env.GEMINI_API_KEY,
        today: formatDateLocal(new Date()),
        routes: ['/api/health', '/api/analyze-fridge', '/api/generate-ingredient-image', '/api/tts'],
      });
    }

    const body = await readJsonBody(req);

    if (path.endsWith('/api/analyze-fridge')) return await handleAnalyze(body, res);
    if (path.endsWith('/api/generate-ingredient-image')) return await handleImage(body, res);
    if (path.endsWith('/api/tts')) return await handleTts(body, res);

    return sendJson(res, 404, { error: 'Unknown API route', path });
  } catch (error: any) {
    console.error('API error:', error);
    return sendJson(res, 500, { error: String(error?.message || error) });
  }
}
