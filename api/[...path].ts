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
  양파: ['양파', '적양파'],
  대파: ['대파', '쪽파', '실파'],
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
  if (!target) return false;
  if (target.length <= 1) return stock === target;
  if (stock.includes(target)) {
    // 짧은 재료명이 가공품 이름의 앞부분일 뿐이면(고추→고추장) 보유로 보지 않는다
    if (target.length <= 3 && stock.startsWith(target)) {
      const rest = stock.slice(target.length);
      if (PROCESSED_SUFFIXES.some((suffix) => rest.startsWith(suffix))) return false;
    }
    return true;
  }
  return target.includes(stock);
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
    대파: ['대파', '쪽파', '실파'],
    양파: ['양파', '적양파'],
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
    if (!target) return false;
    if (target.length <= 1) return stock === target;
    if (stock.includes(target)) {
      if (target.length <= 3 && stock.startsWith(target)) {
        const rest = stock.slice(target.length);
        if (PROCESSED_SUFFIXES.some((suffix) => rest.startsWith(suffix))) return false;
      }
      return true;
    }
    return target.includes(stock);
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

/** 양념·향신 채소는 '구출 레시피' 주인공으로 쓰지 않는다 (STAPLES + 손질 채소) */
const HERO_EXCLUDE_PATTERN =
  /^(소금|설탕|간장|진간장|국간장|참기름|들기름|식용유|올리브유|올리브오일|고춧가루|후추|후춧가루|통깨|깨소금|물|고추장|초고추장|된장|쌈장|춘장|굴소스|맛술|미림|올리고당|물엿|식초|양조식초|발사믹식초|전분|밀가루|부침가루|버터|마늘|다진\s?마늘|대파|쪽파|청양고추|홍고추|베트남건고추|건대추|치아씨드|와사비|케첩|마요네즈|머스타드|홀그레인머스타드)$/;

/** 소스·양념·밀키트·완제품 이름에는 요리 주인공으로 쓰기 어려운 품목이 많다 */
const HERO_EXCLUDE_INCLUDES =
  /케첩|마요|와사비|머스타드|소스|드레싱|양념|액젓|액$|시럽|잼|식초|맛술|미림|올리고당|물엿|청$|가루|시즈닝|주스|김자반|구운김|샌드위치|치아바타|바게트|핫도그|브리또|또띠아|칼국수|빠네|파스타|피자|돈까스|만두|교자|떡볶이|리조또|그라탕|즉석|블루베리|딸기|망고|바나나|포도|키위/;

function isHeroIngredient(name?: string): boolean {
  const cleaned = (name || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return false;
  if (isStaple(cleaned.replace(/\s+/g, ''))) return false;
  if (HERO_EXCLUDE_PATTERN.test(cleaned)) return false;
  return !HERO_EXCLUDE_INCLUDES.test(cleaned);
}

/* =====================================================================
 * 추천 다양화 엔진 (2026-12-09)
 *  - 같은 냉장고 재료라도 '처음 추천'마다 다른 메뉴가 나오도록
 *    ① 주인공 재료를 '임박 우선 + 가중 랜덤'으로 뽑고
 *    ② 요리 모양(템플릿)도 가중 랜덤으로 골라 조합을 흩뜨린다.
 *  - variation(다시 추천 횟수)과 seed(세션 난수)로 시드를 만들어
 *    같은 요청은 재현되지만 새 세션에서는 다른 결과가 나온다.
 * ===================================================================== */

/** 재현 가능한 난수 생성기(mulberry32) */
function createVarietyRandom(seed: number): () => number {
  let a = (Math.abs(Math.trunc(seed)) || 0x9e3779b9) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickWithRandom<T>(items: T[], rand: () => number): T {
  return items[Math.min(items.length - 1, Math.max(0, Math.floor(rand() * items.length)))];
}

/** 가중치대로 하나 고른다 (임박 재료일수록 높은 가중치) */
function pickWeighted<T>(items: T[], weights: number[], rand: () => number): T {
  if (items.length === 0) throw new Error('pickWeighted: empty list');
  const total = weights.reduce((sum, w) => sum + Math.max(0, w), 0);
  if (total <= 0) return pickWithRandom(items, rand);
  let point = rand() * total;
  for (let i = 0; i < items.length; i += 1) {
    point -= Math.max(0, weights[i]);
    if (point <= 0) return items[i];
  }
  return items[items.length - 1];
}

function heroPriorityWeight(status?: string): number {
  if (status === 'expired') return 4;
  if (status === 'warning') return 2.4;
  return 1;
}

/** 요리 주인공 분류 — 재료에 맞는 메뉴 묶음을 고른다 */
function classifyHeroName(name: string): string {
  if (/김치|묵은지|깍두기|장조림|멸치볶음|진미채|장아찌|젓갈|나물|무침|조림|볶음|반찬/.test(name)) {
    return 'kimchi';
  }
  if (/삼겹살|목살|소고기|돼지고기|닭고기|스팸|햄|베이컨|차돌박이|고기|소시지|불고기|닭가슴살|안심|등심/.test(name)) {
    return 'meat';
  }
  if (/두부|순두부|연두부/.test(name)) return 'tofu';
  if (/계란|달걀|메추리/.test(name)) return 'egg';
  if (/버섯|팽이|표고|새송이|느타리|양송이/.test(name)) return 'mushroom';
  if (/고등어|갈치|오징어|새우|조개|바지락|참치|연어|명태|대구|멸치|해물|낙지|쭈꾸미|꽃게|홍합/.test(name)) {
    return 'seafood';
  }
  return 'veg';
}

interface FallbackMenuTemplate {
  dish: (hero: string, sec: string) => string;
  steps: (hero: string, sec: string) => string[];
  seasoning?: string;
  minutes?: number;
  /** 이 재료에는 어울리지 않는 요리 모양이면 제외한다 (예: 계란 + 달걀말이) */
  avoid?: RegExp;
}

const MEAT_MENUS: FallbackMenuTemplate[] = [
  {
    dish: (hero) => `${hero} 파기름 고소구이`,
    steps: (hero, sec) => [
      `팬을 달군 뒤 손질한 ${hero}을(를) 중불에 올려 기름이 배어 나올 때까지 3분간 굽습니다.`,
      `${sec}과(와) 다진 마늘 1스푼을 넣고 고기 기름에 달달 볶아 감칠맛을 더합니다.`,
      `진간장 1스푼과 후춧가루를 살짝 둘러 불맛을 입힙니다.`,
      `노릇하게 구워진 ${hero}에 참기름을 살짝 둘러 따뜻하게 담아냅니다.`,
    ],
    seasoning: '진간장 1스푼, 다진 마늘 1스푼, 참기름 1스푼, 식용유 1스푼, 후추 약간',
    minutes: 15,
  },
  {
    dish: (hero) => `${hero} 간장 버터구이`,
    steps: (hero, sec) => [
      `${hero}을(를) 키친타월로 눌러 물기를 닦고 한 입 크기로 썹니다.`,
      `팬에 버터 반 조각과 다진 마늘 1스푼을 넣고 중약불에서 향을 냅니다.`,
      `${hero}을(를) 올려 앞뒤로 2~3분씩 노릇하게 굽고 ${sec}을(를) 곁들여 볶습니다.`,
      `진간장 1스푼과 올리고당 반 스푼을 둘러 윤기 나게 졸인 뒤 통깨를 뿌립니다.`,
    ],
    seasoning: '버터 1조각, 다진 마늘 1스푼, 진간장 1스푼, 올리고당 반 스푼, 통깨 약간',
    minutes: 12,
  },
  {
    dish: (hero) => `${hero} 매콤 고추장 불고기`,
    steps: (hero, sec) => [
      `고추장 1스푼, 고춧가루 1스푼, 진간장 1스푼, 올리고당 1스푼, 다진 마늘 1스푼을 섞어 양념장을 만듭니다.`,
      `${hero}을(를) 먹기 좋게 썰어 양념장에 10분간 버무려 둡니다.`,
      `달군 팬에 ${sec}을(를) 먼저 볶아 향을 낸 뒤 양념한 ${hero}을(를) 넣고 센 불에서 3분간 볶습니다.`,
      `남은 양념에 물 3스푼을 넣어 자작하게 졸이고 참기름으로 마무리합니다.`,
    ],
    seasoning: '고추장 1스푼, 고춧가루 1스푼, 진간장 1스푼, 올리고당 1스푼, 다진 마늘 1스푼',
    minutes: 18,
  },
  {
    dish: (hero) => `${hero} 마늘 종지 볶음`,
    steps: (hero, sec) => [
      `다진 마늘 1스푼과 진간장 1스푼, 올리고당 반 스푼, 물 2스푼을 미리 섞어 둡니다.`,
      `팬에 기름을 두르고 ${sec}을(를) 센 불에 30초 볶아 향을 냅니다.`,
      `${hero}을(를) 넣고 센 불에서 겉면이 노릇해지도록 3분간 볶습니다.`,
      `미리 섞은 종지 양념을 부어 1분간 버무리듯 볶아 통깨를 뿌립니다.`,
    ],
    seasoning: '진간장 1스푼, 다진 마늘 1스푼, 올리고당 반 스푼, 식용유 1스푼, 통깨 약간',
    minutes: 12,
  },
];

const TOFU_MENUS: FallbackMenuTemplate[] = [
  {
    dish: (hero) => `${hero} 칼칼 조림 & 짜글이`,
    steps: (hero, sec) => [
      `냄비에 ${hero}을(를) 도톰하게 썰어 바닥에 깔아줍니다.`,
      `위에 ${sec}을(를) 얹고 고춧가루 1.5스푼, 진간장 2스푼, 다진 마늘 1스푼, 물 200ml를 부어줍니다.`,
      `센 불로 끓어오르면 중약불로 줄이고 양념이 배도록 5분간 졸여냅니다.`,
      `참기름과 통깨를 얹어 밥 위에 비벼 먹기 좋게 담아냅니다.`,
    ],
    seasoning: '고춧가루 1.5스푼, 진간장 2스푼, 다진 마늘 1스푼, 참기름 1스푼, 통깨 약간',
    minutes: 15,
  },
  {
    dish: (hero) => `${hero} 간장 버터 스테이크`,
    steps: (hero, sec) => [
      `${hero}을(를) 두툼하게 썰어 키친타월로 물기를 빼 줍니다.`,
      `달군 팬에 버터 반 조각을 녹이고 ${hero}을(를) 올려 앞뒤로 노릇하게 굽습니다.`,
      `${sec}과 다진 마늘 반 스푼을 넣고 1분간 함께 볶습니다.`,
      `진간장 1스푼과 후추를 살짝 둘러 불을 끄고 잔열로 마무리합니다.`,
    ],
    seasoning: '버터 1조각, 다진 마늘 반 스푼, 진간장 1스푼, 후추 약간',
    minutes: 12,
  },
  {
    dish: (hero) => `${hero} 달걀 탕`,
    steps: (hero, sec) => [
      `냄비에 물 500ml와 진간장 1스푼, 다진 마늘 반 스푼을 넣고 끓입니다.`,
      `${hero}을(를) 한 입 크기로 썰어 넣고 3분간 끓입니다.`,
      `계란 1알을 풀어 국물에 천천히 부어주고 ${sec}을(를) 송송 넣습니다.`,
      `소금으로 간을 맞추고 참기름을 몇 방울 떨어뜨려 마무리합니다.`,
    ],
    seasoning: '진간장 1스푼, 다진 마늘 반 스푼, 계란 1알, 소금 약간, 참기름 약간',
    minutes: 12,
  },
  {
    dish: (hero) => `${hero} 새송이 들기름 조림`,
    steps: (hero, sec) => [
      `${hero}을(를) 도톰하게 썰고 ${sec}은(는) 어슷하게 썹니다.`,
      `냄비 바닥에 들기름 반 스푼을 두르고 ${hero}을(를) 가지런히 깔아줍니다.`,
      `진간장 2스푼, 물 100ml, 대파를 넣고 중불에서 5분간 조립니다.`,
      `국물이 자작해지면 통깨를 뿌리고 들기름을 살짝 더 둘러냅니다.`,
    ],
    seasoning: '들기름 1스푼, 진간장 2스푼, 물 100ml, 통깨 약간',
    minutes: 15,
  },
];

const KIMCHI_MENUS: FallbackMenuTemplate[] = [
  {
    dish: (hero) => `${hero} 매콤 고소 볶음밥`,
    steps: (hero, sec) => [
      `팬에 식용유 2스푼을 두르고 송송 썬 ${sec}을(를) 볶아 향긋한 파기름을 만듭니다.`,
      `먹기 좋게 자른 ${hero}을(를) 넣고 센 불에서 2~3분간 달달 볶아 감칠맛을 냅니다.`,
      `따뜻한 밥 1공기를 넣고 주걱을 세워 고슬고슬하게 볶아줍니다.`,
      `진간장 반 스푼으로 불맛을 낸 뒤 참기름과 김가루를 둘러 완성합니다.`,
    ],
    seasoning: '진간장 반 스푼, 참기름 1스푼, 식용유 2스푼, 김가루 약간',
    minutes: 15,
  },
  {
    dish: (hero) => `${hero} 얼큰 찌개`,
    steps: (hero, sec) => [
      `냄비에 참기름 반 스푼을 두르고 ${hero}을(를) 2분간 볶아 감칠맛을 끌어올립니다.`,
      `물 500ml를 붓고 고춧가루 1스푼, 진간장 1스푼, 다진 마늘 1스푼을 넣어 끓입니다.`,
      `두부나 ${sec}이(가) 있으면 한 입 크기로 썰어 넣고 5분간 더 끓입니다.`,
      `계란을 풀어 넣거나 대파를 올려 마무리하면 든든한 한 끼가 됩니다.`,
    ],
    seasoning: '고춧가루 1스푼, 진간장 1스푼, 다진 마늘 1스푼, 참기름 반 스푼',
    minutes: 18,
  },
  {
    dish: (hero) => `${hero} 달걀말이`,
    steps: (hero, sec) => [
      `${hero}을(를) 잘게 다져 수분을 살짝 짜 둡니다.`,
      `계란 2알을 풀고 다진 ${hero}과 송송 썬 ${sec}, 소금 한 꼬집을 섞습니다.`,
      `약불로 달군 팬에 계란물을 부어 반쯤 익으면 한쪽부터 말아줍니다.`,
      `한 김 식혀 먹기 좋게 썰어내면 도시락 반찬으로도 좋습니다.`,
    ],
    seasoning: '계란 2알, 소금 한 꼬집, 식용유 1스푼, 참기름 약간',
    minutes: 12,
  },
  {
    dish: (hero) => `${hero} 두부 볶음`,
    steps: (hero, sec) => [
      `두부 반 모를 한 입 크기로 썰어 키친타월로 물기를 닦습니다.`,
      `팬에 기름을 두르고 두부를 노릇하게 구워 따로 덜어 둡니다.`,
      `${hero}과(와) ${sec}을(를) 넣고 센 불에서 2분간 볶습니다.`,
      `구운 두부를 다시 넣고 진간장 반 스푼, 참기름으로 간해 담아냅니다.`,
    ],
    seasoning: '두부 반 모, 진간장 반 스푼, 참기름 1스푼, 식용유 1스푼, 통깨 약간',
    minutes: 15,
  },
];

const EGG_MENUS: FallbackMenuTemplate[] = [
  {
    dish: (hero) => `${hero} 포슬포슬 스크램블`,
    steps: (hero, sec) => [
      `볼에 ${hero}을(를) 풀고 소금 한 꼬집과 참기름 반 스푼을 넣어 섞습니다.`,
      `송송 썬 ${sec}을(를) 계란물에 섞어 식감을 더합니다.`,
      `약불로 달군 팬에 계란물을 부어 포슬포슬하게 저어가며 익힙니다.`,
      `촉촉할 때 불을 끄고 잔열로 마무리해 담아냅니다.`,
    ],
    seasoning: '소금 한 꼬집, 참기름 반 스푼, 식용유 1스푼',
    minutes: 8,
  },
  {
    dish: (hero) => `${hero} 뚝배기 찜`,
    steps: (hero, sec) => [
      `${hero} 3알을 풀어 물 150ml와 소금 한 꼬집을 넣고 곱게 섞습니다.`,
      `뚝배기에 체에 걸러 붓고 다진 ${sec}을(를) 얹습니다.`,
      `약불에서 주걱으로 저어가며 6~7분간 몽글몽글하게 익힙니다.`,
      `불을 끄고 참기름과 통깨를 살짝 올려 완성합니다.`,
    ],
    seasoning: '물 150ml, 소금 한 꼬집, 참기름 약간, 통깨 약간',
    minutes: 12,
  },
  {
    dish: (hero) => `${hero}말이`,
    steps: (hero, sec) => [
      `${hero} 2알을 풀고 송송 썬 ${sec}, 소금 한 꼬집을 섞습니다.`,
      `약불로 달군 팬에 기름을 얇게 두르고 계란물을 부어줍니다.`,
      `반쯤 익으면 한쪽부터 천천히 말아 모양을 잡습니다.`,
      `한 김 식혀 도톰하게 썰어 담아냅니다.`,
    ],
    seasoning: '소금 한 꼬집, 식용유 1스푼, 참기름 약간',
    minutes: 10,
  },
  {
    dish: () => '간장 계란장 덮밥',
    steps: (hero, sec) => [
      `진간장 3스푼, 물 3스푼, 올리고당 1스푼, 다진 마늘 반 스푼을 섞어 양념장을 만듭니다.`,
      `${hero} 4알을 반숙으로 삶아 껍질을 벗기고 양념장에 10분간 담가 둡니다.`,
      `따뜻한 밥 위에 간장 계란과 송송 썬 ${sec}을(를) 올립니다.`,
      `양념장을 한 스푼 두르고 참기름과 통깨를 뿌려 비벼 먹습니다.`,
    ],
    seasoning: '진간장 3스푼, 올리고당 1스푼, 다진 마늘 반 스푼, 참기름 1스푼',
    minutes: 15,
  },
];

const MUSHROOM_MENUS: FallbackMenuTemplate[] = [
  {
    dish: (hero) => `${hero} 버터 갈릭 볶음`,
    steps: (hero, sec) => [
      `손질한 ${hero}의 밑동을 정리하고 먹기 좋게 찢어 준비합니다.`,
      `팬에 버터 1조각과 다진 마늘 1스푼을 중약불에서 볶아 풍미를 냅니다.`,
      `${hero}과(와) ${sec}을(를) 넣고 센 불에서 2분간 빠르게 볶습니다.`,
      `진간장 1스푼과 통깨, 후춧가루를 둘러 쫄깃한 식감을 살려냅니다.`,
    ],
    seasoning: '버터 1조각, 다진 마늘 1스푼, 진간장 1스푼, 통깨 약간, 후추 약간',
    minutes: 10,
  },
  {
    dish: (hero) => `${hero} 간장 버터구이`,
    steps: (hero, sec) => [
      `${hero}을(를) 반으로 갈라 겉면에 칼집을 살짝 냅니다.`,
      `팬에 버터를 녹이고 ${hero}을(를) 올려 앞뒤로 노릇하게 굽습니다.`,
      `진간장 1스푼과 올리고당 반 스푼을 섞어 앞뒤로 발라줍니다.`,
      `${sec}을(를) 곁들여 30초 볶고 통깨를 뿌려 담아냅니다.`,
    ],
    seasoning: '버터 1조각, 진간장 1스푼, 올리고당 반 스푼, 통깨 약간',
    minutes: 12,
  },
  {
    dish: (hero) => `${hero} 두부 찌개`,
    steps: (hero, sec) => [
      `냄비에 물 500ml와 된장 1스푼을 풀어 끓입니다.`,
      `${hero}과(와) ${sec}을(를) 한 입 크기로 썰어 넣고 5분간 끓입니다.`,
      `두부 반 모를 도톰하게 썰어 넣고 3분 더 끓입니다.`,
      `대파와 다진 마늘 반 스푼을 넣고 한소끔 끓여 마무리합니다.`,
    ],
    seasoning: '된장 1스푼, 두부 반 모, 다진 마늘 반 스푼, 대파 약간',
    minutes: 18,
  },
  {
    dish: (hero) => `${hero} 들기름 무침`,
    steps: (hero, sec) => [
      `${hero}을(를) 팬에 살짝 구워 수분을 날리고 한 김 식힙니다.`,
      `볼에 ${hero}, ${sec}, 들기름 1스푼을 넣습니다.`,
      `진간장 반 스푼과 통깨, 소금 한 꼬집으로 간을 맞춰 조물조물 무칩니다.`,
      `밥 위에 얹거나 반찬으로 곁들여 담아냅니다.`,
    ],
    seasoning: '들기름 1스푼, 진간장 반 스푼, 소금 한 꼬집, 통깨 약간',
    minutes: 10,
  },
];

const SEAFOOD_MENUS: FallbackMenuTemplate[] = [
  {
    dish: (hero) => `${hero} 노릇 구이`,
    steps: (hero, sec) => [
      `${hero}의 물기를 키친타월로 바싹 닦고 소금을 살짝 뿌립니다.`,
      `팬에 기름을 두르고 ${sec}을(를) 깔아 향이 나게 볶습니다.`,
      `${hero}을(를) 올려 중불에서 한 면당 3분씩 노릇하게 굽습니다.`,
      `레몬이나 식초를 살짝 두르고 참기름을 몇 방울 떨어뜨려 담아냅니다.`,
    ],
    seasoning: '소금 약간, 식용유 1스푼, 참기름 약간, 식초 약간',
    minutes: 15,
  },
  {
    dish: (hero) => `${hero} 간장 조림`,
    steps: (hero, sec) => [
      `냄비에 진간장 3스푼, 물 150ml, 올리고당 1스푼, 다진 마늘 1스푼을 넣고 끓입니다.`,
      `${hero}을(를) 넣고 중불에서 7분간 조립니다.`,
      `${sec}을(를) 큼직하게 썰어 넣고 3분 더 졸입니다.`,
      `국물이 자작해지면 불을 끄고 통깨를 뿌려 담아냅니다.`,
    ],
    seasoning: '진간장 3스푼, 올리고당 1스푼, 다진 마늘 1스푼, 통깨 약간',
    minutes: 20,
  },
  {
    dish: (hero) => `${hero} 칼칼 매운탕`,
    steps: (hero, sec) => [
      `냄비에 참기름 반 스푼을 두르고 ${hero}을(를) 살짝 볶습니다.`,
      `물 600ml를 붓고 고춧가루 1.5스푼, 진간장 1스푼, 다진 마늘 1스푼을 넣습니다.`,
      `${sec}과 두부를 넣고 7분간 보글보글 끓입니다.`,
      `대파를 넣고 한소끔 더 끓여 칼칼하게 마무리합니다.`,
    ],
    seasoning: '고춧가루 1.5스푼, 진간장 1스푼, 다진 마늘 1스푼, 참기름 반 스푼',
    minutes: 22,
  },
  {
    dish: (hero) => `${hero} 버터 구이`,
    steps: (hero, sec) => [
      `${hero}의 물기를 닦고 소금, 후추로 밑간합니다.`,
      `팬에 버터 1조각을 녹이고 다진 마늘 반 스푼을 볶습니다.`,
      `${hero}을(를) 올려 중불에서 앞뒤로 노릇하게 굽습니다.`,
      `${sec}을(를) 곁들여 볶고 진간장 반 스푼을 둘러 향을 더합니다.`,
    ],
    seasoning: '버터 1조각, 다진 마늘 반 스푼, 진간장 반 스푼, 소금·후추 약간',
    minutes: 12,
  },
];

const VEG_MENUS: FallbackMenuTemplate[] = [
  {
    dish: (hero) => `${hero} 감칠맛 볶음`,
    steps: (hero, sec) => [
      `달군 팬에 식용유 1스푼을 두르고 ${sec}을(를) 중약불에서 1분간 볶아 향을 냅니다.`,
      `손질한 ${hero}을(를) 넣고 센 불에서 2~3분간 노릇하게 볶습니다.`,
      `진간장 1.5스푼, 올리고당 1스푼, 다진 마늘 반 스푼을 넣고 2분간 볶아냅니다.`,
      `불을 끄고 참기름과 통깨를 둘러 담아냅니다.`,
    ],
    seasoning: '진간장 1.5스푼, 올리고당 1스푼, 다진 마늘 반 스푼, 참기름 1스푼, 통깨 약간',
    minutes: 12,
  },
  {
    dish: (hero) => `${hero} 산뜻 무침`,
    steps: (hero, sec) => [
      `${hero}을(를) 먹기 좋은 크기로 썰어 찬물에 3분 담갔다가 물기를 뺍니다.`,
      `볼에 ${hero}, ${sec}, 식초 1스푼을 넣습니다.`,
      `진간장 반 스푼, 올리고당 반 스푼, 참기름 1스푼, 통깨로 간을 맞춥니다.`,
      `살살 버무려 그릇에 담고 통깨를 한 번 더 뿌립니다.`,
    ],
    seasoning: '식초 1스푼, 진간장 반 스푼, 올리고당 반 스푼, 참기름 1스푼, 통깨 약간',
    minutes: 10,
  },
  {
    dish: (hero) => `${hero} 버터 간장구이`,
    steps: (hero, sec) => [
      `${hero}을(를) 도톰하게 썰어 물기를 닦습니다.`,
      `팬에 버터 반 조각을 녹이고 ${hero}을(를) 올려 앞뒤로 굽습니다.`,
      `진간장 1스푼과 올리고당 반 스푼을 둘러 윤기 나게 코팅합니다.`,
      `${sec}을(를) 곁들여 30초 볶고 후추를 살짝 뿌려 담아냅니다.`,
    ],
    seasoning: '버터 반 조각, 진간장 1스푼, 올리고당 반 스푼, 후추 약간',
    minutes: 10,
  },
  {
    dish: (hero) => `${hero} 된장 들깨국`,
    steps: (hero, sec) => [
      `냄비에 물 600ml를 끓이고 된장 1.5스푼을 체에 걸러 풉니다.`,
      `${hero}과(와) ${sec}을(를) 한 입 크기로 썰어 넣고 5분간 끓입니다.`,
      `들깨가루 2스푼을 넣고 고소하게 3분 더 끓입니다.`,
      `다진 마늘 반 스푼과 대파를 넣고 한소끔 끓여 마무리합니다.`,
    ],
    seasoning: '된장 1.5스푼, 들깨가루 2스푼, 다진 마늘 반 스푼, 대파 약간',
    minutes: 15,
  },
];

/** 요리 주인공 분류별 메뉴 묶음 */
const MENU_POOLS: Record<string, FallbackMenuTemplate[]> = {
  meat: MEAT_MENUS,
  tofu: TOFU_MENUS,
  kimchi: KIMCHI_MENUS,
  egg: EGG_MENUS,
  mushroom: MUSHROOM_MENUS,
  seafood: SEAFOOD_MENUS,
  veg: VEG_MENUS,
};

/** '남은 재료 한 끼' 대체 레시피 템플릿 */
const ALT_MENUS: FallbackMenuTemplate[] = [
  {
    dish: (alt) => `든든한 ${alt} 덮밥`,
    steps: (alt) => [
      `팬에 ${alt}을(를) 먹기 좋은 크기로 손질해 노릇하게 볶아냅니다.`,
      `간장과 굴소스를 살짝 둘러 양념이 코팅되도록 센 불로 1분간 마무리합니다.`,
      `넓은 그릇에 따뜻한 밥을 담고 볶아낸 ${alt}을(를) 푸짐하게 얹습니다.`,
      `참기름과 김가루를 솔솔 뿌려 간편하게 비벼 드세요.`,
    ],
    seasoning: '굴소스 반 스푼, 진간장 1스푼, 참기름 1스푼, 김가루 약간',
    minutes: 15,
  },
  {
    dish: (alt) => `${alt} 달걀말이`,
    steps: (alt) => [
      `${alt}을(를) 잘게 다져 수분을 살짝 빼 둡니다.`,
      `계란 2알을 풀고 다진 ${alt}과 소금 한 꼬집을 섞습니다.`,
      `약불로 달군 팬에 계란물을 부어 반쯤 익으면 한쪽부터 말아줍니다.`,
      `한 김 식혀 도톰하게 썰어 담아냅니다.`,
    ],
    seasoning: '계란 2알, 소금 한 꼬집, 식용유 1스푼',
    minutes: 12,
    avoid: /계란|달걀/,
  },
  {
    dish: (alt) => `${alt} 산뜻 무침`,
    avoid: /계란|달걀|고기|삼겹살|목살|스팸|고등어|갈치/,
    steps: (alt) => [
      `${alt}을(를) 먹기 좋게 썰어 끓는 물에 1분 데친 뒤 찬물에 헹굽니다.`,
      `물기를 꼭 짜고 볼에 담습니다.`,
      `식초 1스푼, 진간장 반 스푼, 올리고당 반 스푼, 참기름 1스푼을 넣습니다.`,
      `통깨를 뿌려 조물조물 무쳐 담아냅니다.`,
    ],
    seasoning: '식초 1스푼, 진간장 반 스푼, 올리고당 반 스푼, 참기름 1스푼',
    minutes: 10,
  },
  {
    dish: (alt) => `${alt} 뚝배기 계란찜`,
    avoid: /계란|달걀|고기|삼겹살|목살|스팸|고등어|갈치|김치|묵은지/,
    steps: (alt) => [
      `${alt}을(를) 잘게 썰어 뚝배기에 담습니다.`,
      `계란 2알을 풀어 물 150ml와 함께 붓고 소금으로 간합니다.`,
      `약불에서 주걱으로 저어가며 6분간 몽글몽글하게 익힙니다.`,
      `참기름과 통깨를 살짝 올려 마무리합니다.`,
    ],
    seasoning: '계란 2알, 물 150ml, 소금 약간, 참기름 약간',
    minutes: 12,
  },
  {
    dish: (alt) => `${alt} 간장 버터 볶음`,
    steps: (alt) => [
      `${alt}을(를) 한 입 크기로 썰어 준비합니다.`,
      `팬에 버터 반 조각과 다진 마늘 반 스푼을 넣고 향을 냅니다.`,
      `${alt}을(를) 넣고 센 불에서 2분간 볶습니다.`,
      `진간장 1스푼과 후추를 둘러 1분 더 볶아 담아냅니다.`,
    ],
    seasoning: '버터 반 조각, 다진 마늘 반 스푼, 진간장 1스푼, 후추 약간',
    minutes: 10,
  },
];

interface FallbackExpansionTemplate {
  title: (hero: string) => string;
  used: (hero: string, sec: string) => string[];
  missing: string[];
  brief: (hero: string) => string;
  minutes?: number;
  /** 이 재료에는 어울리지 않는 요리면 제외한다 (예: 김치찜 크림 수프) */
  avoid?: RegExp;
}

/** 확장 레시피 후보 — 이 중 2~3개를 랜덤으로 골라 보여 준다. */
const EXPANSION_MENUS: FallbackExpansionTemplate[] = [
  {
    title: (hero) => `바삭 ${hero} 부침전`,
    used: (hero, sec) => [hero, sec],
    missing: ['부침가루 500g', '홍고추 1팩'],
    brief: (hero) => `${hero}을(를) 잘게 썰어 부침가루 반죽에 섞은 뒤 앞뒤로 노릇하게 부쳐냅니다.`,
  },
  {
    title: (hero) => `얼큰 ${hero} 뚝배기 전골`,
    used: (hero) => [hero],
    missing: ['느타리버섯 1팩', '알배기배추 1통'],
    brief: (hero) => `칼칼한 육수에 ${hero}과(와) 채소를 넣고 7분간 보글보글 끓여냅니다.`,
  },
  {
    title: (hero) => `고소한 ${hero} 치즈 리조또`,
    used: (hero) => [hero],
    missing: ['즉석밥 2개', '모차렐라 치즈 1봉'],
    brief: (hero) => `${hero}을(를) 볶아 밥과 함께 볶다가 우유와 치즈를 넣어 걸쭉하게 마무리합니다.`,
  },
  {
    title: (hero) => `${hero} 오믈렛`,
    used: (hero) => [hero],
    missing: ['달걀 6알', '우유 200ml'],
    brief: (hero) => `${hero}을(를) 볶아 달걀물에 섞고 약불에서 폭신하게 익혀 반으로 접어냅니다.`,
    minutes: 15,
  },
  {
    title: (hero) => `${hero} 볶음우동`,
    avoid: /계란|달걀/,
    used: (hero, sec) => [hero, sec],
    missing: ['우동사리 2개', '굴소스 1병'],
    brief: (hero) => `${hero}과(와) 채소를 볶다가 삶은 우동을 넣고 굴소스로 간해 볶아냅니다.`,
  },
  {
    title: (hero) => `${hero} 감자 샐러드`,
    avoid: /김치|묵은지|찌개|반찬|조림|볶음|김$|계란|달걀/,
    used: (hero) => [hero],
    missing: ['감자 3개', '마요네즈 1병'],
    brief: (hero) => `삶은 감자를 으깨고 ${hero}을(를) 다져 마요네즈와 버무려 샐러드로 냅니다.`,
    minutes: 25,
  },
  {
    title: (hero) => `${hero} 카레 덮밥`,
    used: (hero) => [hero],
    missing: ['카레가루 1봉', '양파 1개'],
    brief: (hero) => `${hero}과(와) 채소를 볶아 물을 붓고 카레가루를 풀어 밥 위에 얹어냅니다.`,
    minutes: 25,
  },
  {
    title: (hero) => `${hero} 크림 수프`,
    avoid: /김치|묵은지|찌개|반찬|조림|볶음|김$|계란|달걀|고등어|갈치/,
    used: (hero) => [hero],
    missing: ['우유 500ml', '생크림 200ml'],
    brief: (hero) => `${hero}을(를) 볶아 우유와 함께 끓인 뒤 믹서에 갈아 부드러운 수프로 냅니다.`,
    minutes: 25,
  },
];

/**
 * 주인공 재료를 고른다.
 * - 유통기한 임박·경고 재료는 우선순위 가중치를 높게 주되,
 * - 상위 후보군(최대 6개) 안에서 가중 랜덤으로 뽑아 매번 다른 재료가 뽑히게 한다.
 * - 최근 추천 제목(excludeTitles)에 이름이 들어간 재료는 뒤로 미룬다.
 */
function pickHeroByTurn(
  inventory: FallbackIngredient[],
  variation: number,
  excludeTitles: string[],
  seed = 0
): FallbackIngredient {
  const pool = inventory.filter((i) => isHeroIngredient(i.name));
  const candidates = pool.length > 0 ? pool : inventory;
  const rand = createVarietyRandom(Math.abs(Math.trunc(variation)) * 7919 + seed * 104729 + 17);
  // 같은 우선순위 안에서는 순서를 섞어, 유통기한이 하루 이른 재료만 계속 뽑히지 않게 한다.
  const shuffled = [...candidates];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const ordered = [...shuffled].sort(
    (a, b) => heroPriorityWeight(b.status) - heroPriorityWeight(a.status)
  );
  const isSeen = (item: FallbackIngredient) =>
    excludeTitles.some((title) => typeof title === 'string' && title.includes(item.name));
  const topN = Math.max(3, Math.min(6, ordered.length));
  const top = ordered.slice(0, topN);
  let picks = top.filter((item) => !isSeen(item));
  if (picks.length === 0) picks = ordered.filter((item) => !isSeen(item));
  if (picks.length === 0) picks = top;
  // 우선순위 가중치 + 약한 난수 흔들림으로 상위 후보군 안에서 매번 다르게 뽑는다.
  const weights = picks.map((item) => heroPriorityWeight(item.status) * (0.85 + rand() * 0.3));
  return pickWeighted(picks, weights, rand);
}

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

  // 2. Identify Hero Item (Strictly from actual inventory)
  let hero: FallbackIngredient;
  if (Array.isArray(mainIngredients) && mainIngredients.length > 0) {
    const requested = mainIngredients[0].trim();
    const matched = inventory.find((i) => i.name.toLowerCase().includes(requested.toLowerCase()));
    hero = matched || {
      name: requested,
      quantity: '1인분',
      expiryDate: addDaysToDate(estimateShelfLifeDaysWithDefault(requested), now),
      status: 'fresh',
      itemType: 'ingredient',
    };
    if (!matched) {
      inventory.unshift(hero);
    }
  } else if (inventory.length > 0) {
    hero = pickHeroByTurn(inventory, variation, excludeTitles);
  } else {
    // True empty fallback (only when no input at all)
    hero = { name: '달걀', quantity: '2알', expiryDate: addDaysToDate(14, now), status: 'fresh' };
    inventory = [
      hero,
      { name: '대파', quantity: '1/2대', expiryDate: addDaysToDate(7, now), status: 'fresh' },
    ];
  }

  const turn = Math.abs(Math.trunc(variation));
  /** 완제품·반찬·긴 상품명은 다른 레시피의 '곁들임 재료'로 쓰지 않는다 */
  const isSimpleIngredient = (i: FallbackIngredient) => {
    const name = (i.name || '').trim();
    if (!name) return false;
    if (i.itemType === 'side_dish') return false;
    if (name.includes('냉동')) return false;
    if (name.length > 12) return false;
    return true;
  };
  const secondaryItems = inventory.filter(
    (i) => i.name !== hero.name && isHeroIngredient(i.name) && isSimpleIngredient(i)
  );
  const secPool = secondaryItems.length > 0
    ? secondaryItems
    : inventory.filter((i) => i.name !== hero.name && isSimpleIngredient(i));
  const sec1 =
    secPool.length > 0
      ? pickWithRandom(secPool, createVarietyRandom(turn * 7919 + Number(seed || 0) * 104729 + 31))
      : { name: '대파', quantity: '송송 썬 것' };

  // 3. 주인공 재료에 맞는 메뉴 묶음에서 '가중 랜덤'으로 요리를 고른다.
  const heroName = hero.name;
  const heroIsExpiring = hero.status === 'expired' || hero.status === 'warning';
  const heroTag = heroIsExpiring ? '기한 임박' : '오늘의 추천';
  const varietyRand = createVarietyRandom(turn * 7919 + Number(seed || 0) * 104729 + 17);
  const compactText = (value: string) => String(value || '').replace(/[\s[\](){}·]/g, '');
  const recentTitles = excludeTitles.filter((t): t is string => typeof t === 'string');
  const isRecentDish = (dishName: string) => {
    const target = compactText(dishName);
    if (!target) return false;
    return recentTitles.some((title) => compactText(title).includes(target));
  };

  const menuPool = MENU_POOLS[classifyHeroName(heroName)] || VEG_MENUS;
  const freshMenus = menuPool.filter(
    (menu) =>
      !isRecentDish(menu.dish(heroName, sec1.name)) && !(menu.avoid && menu.avoid.test(heroName))
  );
  const menu = pickWithRandom(freshMenus.length > 0 ? freshMenus : menuPool, varietyRand);

  const formatIngLabel = (name: string, qty?: string) => {
    if (!qty || name.includes(qty)) return name;
    return `${name} ${qty}`;
  };
  const secLabel = sec1.name && sec1.name !== heroName ? sec1.name : '대파';
  const secQty = sec1.name && sec1.name !== heroName ? sec1.quantity || '약간' : '약간';

  // 4. 레시피 조립 — 구출·대체·확장 모두 시드 난수로 조합을 흩뜨린다.
  const urgentRecipe = {
    title: `${heroTag} ${menu.dish(heroName, secLabel)}`,
    usedExpiringIngredients: heroIsExpiring ? [heroName] : [],
    ingredients: [
      formatIngLabel(heroName, hero.quantity || '1~2인분'),
      formatIngLabel(secLabel, secQty),
      menu.seasoning || '진간장 1.5스푼, 다진 마늘 1스푼, 참기름 1스푼, 식용유 1스푼, 통깨 약간',
    ],
    steps: menu.steps(heroName, secLabel),
    estimatedTimeMinutes: menu.minutes || 15,
    difficulty: '쉬움' as const,
  };

  // 대체 레시피: 주인공과 다른 재료 + 다른 요리 모양
  const altCandidates = secPool.filter((item) => item.name !== heroName);
  const altFresh = altCandidates.filter(
    (item) => !recentTitles.some((title) => typeof title === 'string' && title.includes(item.name))
  );
  const altPool = altFresh.length > 0 ? altFresh : altCandidates;
  const altHero =
    altPool.length > 0
      ? pickWeighted(
          altPool,
          altPool.map((item, index) => Math.max(0.8, heroPriorityWeight(item.status) - index * 0.2)),
          varietyRand
        ).name
      : heroName;
  const altMenuPool = ALT_MENUS.filter(
    (template) =>
      !isRecentDish(template.dish(altHero, secLabel)) && !(template.avoid && template.avoid.test(altHero))
  );
  const altMenu = pickWithRandom(altMenuPool.length > 0 ? altMenuPool : ALT_MENUS, varietyRand);
  const alternativeRecipe = {
    title: altMenu.dish(altHero, secLabel),
    ingredients: [
      `${altHero} 1인분`,
      '따뜻한 밥 1공기',
      altMenu.seasoning || '굴소스 반 스푼, 진간장 1스푼, 참기름, 김가루',
    ],
    steps: altMenu.steps(altHero, secLabel),
    estimatedTimeMinutes: altMenu.minutes || 15,
    difficulty: '쉬움' as const,
  };

  // 확장 레시피: 후보 8종 중 2~3개를 랜덤으로 골라 매번 다른 조합을 보여 준다.
  const expansionCount = varietyRand() > 0.65 ? 3 : 2;
  const expansionPick: FallbackExpansionTemplate[] = [];
  const expansionRest = EXPANSION_MENUS.filter(
    (template) => !(template.avoid && template.avoid.test(heroName))
  );
  while (expansionPick.length < expansionCount && expansionRest.length > 0) {
    const idx = Math.min(expansionRest.length - 1, Math.floor(varietyRand() * expansionRest.length));
    expansionPick.push(expansionRest.splice(idx, 1)[0]);
  }
  const expansionRecipes = expansionPick.map((template) => ({
    title: template.title(heroName),
    currentIngredientsUsed: Array.from(new Set(template.used(heroName, secLabel).filter(Boolean))),
    missingIngredientsToBuy: template.missing,
    briefSteps: template.brief(heroName),
    estimatedTimeMinutes: template.minutes || 20,
  }));

  const shoppingList = Array.from(
    new Set(expansionPick.flatMap((template) => template.missing).slice(0, 3))
  ).map((item) => ({
    item,
    reason: '확장 레시피를 함께 만들 때 필요한 재료',
  }));
  if (shoppingList.length === 0) {
    shoppingList.push({ item: `신선한 ${heroName} 보충팩`, reason: '냉장고 재고 보충용' });
  }

  // 5. 조사 보정·대괄호 정리 — 폴백 엔진이 만든 모든 문장에 공통 적용
  const naturalizeText = (value: string) =>
    polishKorean(String(value).replace(/\[([^\]]+)\]/g, '$1'))
      .replace(/\s{2,}/g, ' ')
      .trim();

  const naturalizeRecipe = (recipe: any) => ({
    ...recipe,
    title: naturalizeText(String(recipe.title || '')),
    ingredients: Array.isArray(recipe.ingredients)
      ? recipe.ingredients.map((s: any) => naturalizeText(String(s)))
      : recipe.ingredients,
    steps: Array.isArray(recipe.steps)
      ? recipe.steps.map((s: any) => naturalizeText(String(s)))
      : recipe.steps,
    briefSteps: recipe.briefSteps ? naturalizeText(String(recipe.briefSteps)) : recipe.briefSteps,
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
      urgentRecipe: naturalizeRecipe(urgentRecipe),
      alternativeRecipe: naturalizeRecipe(alternativeRecipe),
      expansionRecipes: expansionRecipes.map(naturalizeRecipe),
    },
    shoppingList: shoppingList.map((s) => ({
      ...s,
      item: naturalizeText(s.item),
      reason: naturalizeText(s.reason),
    })),
  };
}

// '먹고 싶은 음식' 맞춤 레시피를 응답에 붙인다 (폴백·Gemini 공통)
function attachDesiredDish(
  data: any,
  desiredDish: string | undefined,
  inventory: FallbackIngredient[] | null | undefined
) {
  const wanted = typeof desiredDish === 'string' ? desiredDish.trim() : '';
  if (!wanted || !data || !data.recipes) return data;
  const dish = buildDishRecipe(wanted, (inventory || []) as any[]);
  if (dish) data.recipes.dishRecipe = dish;
  return data;
}

// Gemini가 만든 dishRecipe를 실제 재고와 대조하고, 없으면 스마트 셰프 엔진으로 채운다.
function ensureDesiredDish(
  data: any,
  desiredDish: string | undefined,
  inventory: FallbackIngredient[] | null | undefined
) {
  const wanted = typeof desiredDish === 'string' ? desiredDish.trim() : '';
  if (!wanted || !data || !data.recipes) return data;
  const sanitized = data.recipes.dishRecipe
    ? sanitizeDishRecipe(data.recipes.dishRecipe, (inventory || []) as any[])
    : null;
  data.recipes.dishRecipe =
    sanitized || buildDishRecipe(wanted, (inventory || []) as any[]);
  return data;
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
