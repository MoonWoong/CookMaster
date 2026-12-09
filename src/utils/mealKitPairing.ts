/**
 * 밀키트·완제품 + 곁들임 사이드 한상 조합 엔진
 * - 냉장고에 샌드위치·칼국수·파스타·만두·피자 같은 완제품/밀키트가 있으면,
 *   데우기만 하면 되는 그 품목에 5분 컷 곁들임(샐러드·반숙 계란·양념장 등)을 짝지어 준다.
 * - 사이드에 필요한 재료는 냉장고 보유 재료와 매칭하고, 없는 것만 부족 재료(장바구니)로 넘긴다.
 * - 추천마다 offset을 돌려 키트·사이드 조합이 매번 같지 않게 섞는다.
 * - 외부 의존성 없는 순수 TS 모듈이라 브라우저(Node)·Vercel 함수·개발 서버에서 공통으로 쓴다.
 * - api/[...path].ts 안에 동일 내용이 인라인되어 있다(서버리스 번들 제약). 고칠 때 함께 고칠 것.
 */

import { isPlainRice } from './quantity';

export interface MealKitItemLike {
  name: string;
  quantity?: string;
  expiryDate?: string;
  status?: string;
  itemType?: string;
}

export interface MealKitSubstitution {
  required: string;
  use: string;
  note?: string;
}

export interface MealKitPairing {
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

export interface DetectedMealKit {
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

export function detectMealKits(inventory: MealKitItemLike[] | null | undefined): DetectedMealKit[] {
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
export function buildMealKitPairing(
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
export function buildMealKitPairings(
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
