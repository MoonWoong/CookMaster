/**
 * 재료 아이콘 · 카테고리 엔진
 *
 * - 아이콘: 이름에서 가장 길게 일치하는 키워드를 찾아 이모지를 붙입니다. (긴 키워드 우선 → '양파'가 '파'보다, '파스타면'이 '파'보다 우선)
 *   '소스 · 양념 · 오일'처럼 이름 끝에 붙는 유형 접미사는 priority를 더 줘서 주재료 키워드보다 우선하게 했습니다.
 *   (예: '불고기양념' → 고기가 아니라 양념, '파프리카시즈닝' → 채소가 아니라 시즈닝, '참치액' → 참치가 아니라 액젓)
 * - 카테고리: 냉장고 화면에서 묶어 볼 6개 분류. 이름이 '냉동'으로 시작하는 완제품·간편식과 반찬(itemType='side_dish')은
 *   '냉동 · 밀키트 · 간편식'으로, '냉동 새우'·'냉동 블루베리'처럼 날것 재료는 원래 분류(수산·과일)로 둡니다.
 */

export type IngredientCategoryKey = 'produce' | 'protein' | 'frozen' | 'pantry' | 'seasoning' | 'drink';

export interface IngredientCategory {
  key: IngredientCategoryKey;
  /** 상세 라벨 (섹션 헤더용) */
  label: string;
  /** 칩용 짧은 라벨 */
  short: string;
  icon: string;
}

export const INGREDIENT_CATEGORIES: IngredientCategory[] = [
  { key: 'produce', label: '채소 · 과일', short: '채소·과일', icon: '🥬' },
  { key: 'protein', label: '육류 · 수산 · 달걀/두부', short: '육류·수산', icon: '🥩' },
  { key: 'frozen', label: '냉동 · 밀키트 · 간편식', short: '냉동·간편식', icon: '❄️' },
  { key: 'pantry', label: '면 · 곡물 · 건식품', short: '면·곡물', icon: '🍜' },
  { key: 'seasoning', label: '소스 · 양념 · 오일', short: '소스·양념', icon: '🧂' },
  { key: 'drink', label: '음료 · 유제품 · 기타', short: '음료·기타', icon: '🥛' },
];

export const CATEGORY_ORDER: IngredientCategoryKey[] = INGREDIENT_CATEGORIES.map((c) => c.key);

export const CATEGORY_LABEL: Record<IngredientCategoryKey, string> = INGREDIENT_CATEGORIES.reduce(
  (acc, c) => ({ ...acc, [c.key]: c.label }),
  {} as Record<IngredientCategoryKey, string>
);

export const CATEGORY_SHORT: Record<IngredientCategoryKey, string> = INGREDIENT_CATEGORIES.reduce(
  (acc, c) => ({ ...acc, [c.key]: c.short }),
  {} as Record<IngredientCategoryKey, string>
);

export const CATEGORY_ICON: Record<IngredientCategoryKey, string> = INGREDIENT_CATEGORIES.reduce(
  (acc, c) => ({ ...acc, [c.key]: c.icon }),
  {} as Record<IngredientCategoryKey, string>
);

export interface IconMatch {
  recognized: boolean;
  icon: string | null;
  /** 카테고리 상세 라벨 (기존 호환용) */
  category: string;
  categoryKey: IngredientCategoryKey;
}

interface IconRule {
  keywords: string[];
  icon: string;
  category: IngredientCategoryKey;
  /** 같은 길이 키워드 충돌 시 우선순위 (소스·양념 접미사 등은 3 이상) */
  priority?: number;
  /** 이름 '끝'에 붙는 유형 접미사 (소스·양념·찜·조림 …) — 중간에 나오는 같은 글자('찌개용 두부')에는 적용하지 않음 */
  suffix?: boolean;
}

/** 유형 접미사(소스·양념·시즈닝 등) 기본 가중치 */
const TYPE_BONUS = 3;
/** 여러 글자 키워드보다 우선해야 하는 복합 품목 */
const SPECIFIC_BONUS = 4;

const RULES: IconRule[] = [
  // ── 채소 · 과일 ───────────────────────────────────────────────
  { keywords: ['양파', '햇양파', '적양파', '자색양파'], icon: '🧅', category: 'produce' },
  { keywords: ['마늘', '통마늘', '다진마늘', '깐마늘', '마늘쫑'], icon: '🧄', category: 'produce' },
  { keywords: ['생강', '편생강'], icon: '🫚', category: 'produce' },
  { keywords: ['대파', '쪽파', '실파', '부추', '정구지', '파'], icon: '🥬', category: 'produce', priority: -1 },
  { keywords: ['배추', '알배기', '알배추', '양배추', '청경채', '상추', '깻잎', '시금치', '로메인', '쌈채', '케일', '청상추'], icon: '🥬', category: 'produce' },
  { keywords: ['열무', '총각무', '무우', '무'], icon: '🥬', category: 'produce', priority: -1 },
  { keywords: ['콩나물', '숙주', '새싹', '어린잎', '베이비채소', '완두콩', '스냅콩'], icon: '🌱', category: 'produce' },
  { keywords: ['당근', '미니당근'], icon: '🥕', category: 'produce' },
  { keywords: ['감자', '수미감자', '알감자', '햇감자'], icon: '🥔', category: 'produce' },
  { keywords: ['고구마', '밤고구마', '호박고구마'], icon: '🍠', category: 'produce' },
  { keywords: ['오이', '백오이', '취청오이', '피클오이'], icon: '🥒', category: 'produce' },
  { keywords: ['애호박', '단호박', '호박', '주키니'], icon: '🎃', category: 'produce' },
  { keywords: ['가지'], icon: '🍆', category: 'produce' },
  { keywords: ['방울토마토', '대추토마토', '토마토'], icon: '🍅', category: 'produce' },
  { keywords: ['파프리카', '피망', '청피망', '홍피망'], icon: '🫑', category: 'produce' },
  { keywords: ['베트남건고추', '건고추', '건새우', '건표고', '건무화과'], icon: '🌶️', category: 'pantry', priority: 2 },
  { keywords: ['파래', '매생이'], icon: '🍃', category: 'pantry' },
  { keywords: ['브로콜리', '콜리플라워'], icon: '🥦', category: 'produce' },
  { keywords: ['버섯', '팽이', '표고', '새송이', '느타리', '양송이', '목이', '만가닥'], icon: '🍄', category: 'produce' },
  { keywords: ['옥수수', '초당옥수수', '찐옥수수'], icon: '🌽', category: 'produce' },
  { keywords: ['아보카도'], icon: '🥑', category: 'produce' },
  { keywords: ['셀러리', '아스파라거스', '연근', '우엉', '도라지', '더덕', '비트'], icon: '🥬', category: 'produce' },
  { keywords: ['바질', '파슬리', '로즈마리', '타임', '오레가노', '민트', '딜', '허브'], icon: '🌿', category: 'produce' },
  { keywords: ['김치', '겉절이', '백김치', '열무김치', '총각김치', '깍두기'], icon: '🥬', category: 'produce' },
  { keywords: ['사과', '부사', '홍로'], icon: '🍎', category: 'produce' },
  { keywords: ['배', '신고배', '원황'], icon: '🍐', category: 'produce', priority: -1 },
  { keywords: ['바나나'], icon: '🍌', category: 'produce' },
  { keywords: ['딸기'], icon: '🍓', category: 'produce' },
  { keywords: ['포도', '샤인머스캣', '거봉', '청포도'], icon: '🍇', category: 'produce' },
  { keywords: ['블루베리', '베리', '크랜베리', '라즈베리'], icon: '🫐', category: 'produce' },
  { keywords: ['레몬', '라임'], icon: '🍋', category: 'produce' },
  { keywords: ['귤', '오렌지', '한라봉', '천혜향', '레드향', '감'], icon: '🍊', category: 'produce', priority: -1 },
  { keywords: ['키위'], icon: '🥝', category: 'produce' },
  { keywords: ['망고'], icon: '🥭', category: 'produce' },
  { keywords: ['복숭아', '자두', '천도'], icon: '🍑', category: 'produce' },
  { keywords: ['체리'], icon: '🍒', category: 'produce' },
  { keywords: ['수박'], icon: '🍉', category: 'produce' },
  { keywords: ['멜론', '참외'], icon: '🍈', category: 'produce' },
  { keywords: ['파인애플'], icon: '🍍', category: 'produce' },
  { keywords: ['코코넛'], icon: '🥥', category: 'produce' },
  { keywords: ['청양고추', '꽈리고추', '오이고추', '풋고추', '할라피뇨', '고추'], icon: '🌶️', category: 'produce' },

  // ── 육류 · 수산 · 달걀/두부 ──────────────────────────────────
  { keywords: ['삼겹살', '목살', '앞다리', '항정살', '오겹살', '대패', '돼지고기', '한돈', '족발'], icon: '🥩', category: 'protein' },
  { keywords: ['소고기', '한우', '차돌', '사태', '양지', '등심', '안심', '스테이크', '갈비살'], icon: '🥩', category: 'protein' },
  { keywords: ['닭다리', '닭가슴살', '닭날개', '닭봉', '닭고기', '닭볶음탕', '닭'], icon: '🍗', category: 'protein' },
  { keywords: ['오리고기', '훈제오리', '오리'], icon: '🦆', category: 'protein' },
  { keywords: ['양고기', '양꼬치'], icon: '🍖', category: 'protein' },
  { keywords: ['불고기', '주물럭'], icon: '🥩', category: 'protein' },
  { keywords: ['스팸', '햄', '소시지', '베이컨', '비엔나', '프랑크', '살라미', '페퍼로니'], icon: '🥓', category: 'protein' },
  { keywords: ['계란', '달걀', '신선란', '특란', '왕란', '대란', '훈제란', '구운란', '메추리알'], icon: '🥚', category: 'protein' },
  { keywords: ['두부', '순두부', '연두부', '찌개두부', '포두부', '유부', '콩두부'], icon: '🧊', category: 'protein' },
  { keywords: ['새우', '대하', '칵테일새우', '건새우', '보리새우'], icon: '🦐', category: 'protein' },
  { keywords: ['오징어', '한치', '낙지', '문어', '쭈꾸미', '주꾸미'], icon: '🦑', category: 'protein' },
  { keywords: ['꼬막장', '젓조개'], icon: '🦪', category: 'frozen', priority: 4 },
  { keywords: ['조갯살', '바지락', '꼬막', '홍합', '전복', '관자', '가리비', '키조개', '굴', '조개'], icon: '🦪', category: 'protein' },
  { keywords: ['게맛살', '맛살', '꽃게', '대게', '킹크랩', '홍게', '게'], icon: '🦀', category: 'protein' },
  { keywords: ['연어', '송어', '참치', '고등어', '갈치', '조기', '삼치', '꽁치', '광어', '우럭', '도미', '명태', '대구', '동태', '임연수', '아귀', '장어', '멸치', '생선'], icon: '🐟', category: 'protein' },
  { keywords: ['새우젓', '명란', '젓갈', '어리굴젓', '창란젓'], icon: '🐟', category: 'protein' },
  { keywords: ['어묵', '오뎅', '맛어묵'], icon: '🍥', category: 'frozen' },

  // ── 냉동 · 밀키트 · 간편식 ────────────────────────────────────
  { keywords: ['왕교자', '교자', '만두', '군만두', '물만두', '김치만두'], icon: '🥟', category: 'frozen' },
  { keywords: ['샌드위치', '샌드위치세트', '치아바타샌드위치'], icon: '🥪', category: 'frozen' },
  { keywords: ['빠네파스타', '빠네'], icon: '🍝', category: 'frozen' },
  { keywords: ['피자'], icon: '🍕', category: 'frozen' },
  { keywords: ['햄버거', '버거'], icon: '🍔', category: 'frozen' },
  { keywords: ['핫도그', '콘도그'], icon: '🌭', category: 'frozen' },
  { keywords: ['돈까스', '돈가스', '탕수육', '까스'], icon: '🍖', category: 'frozen' },
  { keywords: ['너겟', '치킨텐더', '텐더'], icon: '🍗', category: 'frozen' },
  { keywords: ['볶음밥', '덮밥', '김밥', '주먹밥', '컵밥', '도시락', '죽'], icon: '🍚', category: 'frozen', priority: 2 },
  { keywords: ['치킨', '후라이드', '양념치킨'], icon: '🍗', category: 'frozen' },
  { keywords: ['찜', '조림', '볶음', '무침', '구이', '전골', '찌개', '스프', '탕'], icon: '🍲', category: 'frozen', priority: TYPE_BONUS, suffix: true },
  { keywords: ['떡볶이', '떡볶이밀키트'], icon: '🍲', category: 'frozen' },
  { keywords: ['밀키트', '밀플랜', '완제품', '간편식', '레토르트'], icon: '🍲', category: 'frozen', priority: TYPE_BONUS, suffix: true },
  { keywords: ['샐러드', '샐러드팩'], icon: '🥗', category: 'frozen' },

  // ── 면 · 곡물 · 건식품 ────────────────────────────────────────
  { keywords: ['라면', '진라면', '신라면', '짜파게티', '너구리', '안성탕면', '삼양라면', '컵라면', '사리'], icon: '🍜', category: 'pantry' },
  { keywords: ['비빔면', '막국수', '메밀면', '냉면', '쫄면', '우동', '소면', '중면', '칼국수', '국수', '당면', '분모자', '짜장면', '짬뽕'], icon: '🍜', category: 'pantry', priority: 1 },
  { keywords: ['파스타면', '스파게티면', '링귀네', '펜네', '마카로니', '푸실리', '파스타', '스파게티'], icon: '🍝', category: 'pantry' },
  { keywords: ['오트밀'], icon: '🥣', category: 'pantry' },
  { keywords: ['귀리', '퀴노아', '율무', '보리', '잡곡', '현미', '쌀', '햇반', '공기밥'], icon: '🌾', category: 'pantry' },
  { keywords: ['밥'], icon: '🍚', category: 'pantry', priority: -1 },
  { keywords: ['가래떡', '떡국떡', '떡볶이떡', '떡'], icon: '🍡', category: 'pantry' },
  { keywords: ['식빵', '바게트', '베이글', '크루아상', '모닝빵', '치아바타', '빵', '토스트'], icon: '🍞', category: 'pantry' },
  { keywords: ['김자반', '구운김', '소금김', '조미김', '전장김', '재래김'], icon: '🍃', category: 'pantry', priority: 2 },
  { keywords: ['김'], icon: '🍃', category: 'pantry', priority: -2 },
  { keywords: ['자른미역', '미역', '다시마', '톳', '해초', '곤약', '우뭇가사리'], icon: '🍃', category: 'pantry' },
  { keywords: ['건대추', '대추', '건포도', '무화과', '건살구'], icon: '🌰', category: 'pantry' },
  { keywords: ['치아씨드', '아마씨', '호박씨', '해바라기씨', '씨드', '참깨', '통깨', '들깨', '깨'], icon: '🌱', category: 'pantry' },
  { keywords: ['아몬드', '호두', '캐슈', '피스타치오', '땅콩', '견과', '혼합넛'], icon: '🥜', category: 'pantry' },
  { keywords: ['밀가루', '부침가루', '튀김가루', '빵가루', '전분', '녹말', '베이킹파우더', '이스트', '가루'], icon: '🌾', category: 'pantry' },
  { keywords: ['오트밀크'], icon: '🥛', category: 'drink' },

  // ── 소스 · 양념 · 오일 ────────────────────────────────────────
  { keywords: ['진간장', '국간장', '양조간장', '재래간장', '간장'], icon: '🍶', category: 'seasoning', priority: TYPE_BONUS, suffix: true },
  { keywords: ['고추장', '초고추장', '쌈장', '된장', '청국장', '춘장'], icon: '🥫', category: 'seasoning', priority: TYPE_BONUS, suffix: true },
  { keywords: ['참치액', '멸치액젓', '까나리액젓', '액젓', '피시소스', '남플라'], icon: '🐟', category: 'seasoning', priority: TYPE_BONUS, suffix: true },
  { keywords: ['양조식초', '발사믹', '사과식초', '현미식초', '매실식초', '식초'], icon: '🍶', category: 'seasoning', priority: TYPE_BONUS, suffix: true },
  { keywords: ['맛술', '미림', '요리술', '청주'], icon: '🍶', category: 'seasoning', priority: TYPE_BONUS, suffix: true },
  { keywords: ['매실액', '매실청', '올리고당', '물엿', '조청', '꿀'], icon: '🍯', category: 'seasoning' },
  { keywords: ['설탕', '황설탕', '흑설탕', '슈가'], icon: '🍬', category: 'seasoning', priority: 4 },
  { keywords: ['참기름', '들기름', '식용유', '올리브유', '올리브오일', '포도씨유', '카놀라유', '코코넛오일', '트러플오일', '기름'], icon: '🫒', category: 'seasoning', priority: TYPE_BONUS, suffix: true },
  { keywords: ['마요네즈', '마요'], icon: '🥫', category: 'seasoning' },
  { keywords: ['홀그레인머스타드', '홀그레인', '머스타드'], icon: '🥫', category: 'seasoning' },
  { keywords: ['겨자'], icon: '🌿', category: 'seasoning' },
  { keywords: ['케첩', '토마토소스'], icon: '🍅', category: 'seasoning' },
  { keywords: ['스위트칠리소스', '스리라차소스', '칠리소스', '핫소스', '타바스코'], icon: '🌶️', category: 'seasoning', priority: TYPE_BONUS },
  { keywords: ['굴소스'], icon: '🦪', category: 'seasoning', priority: 4 },
  { keywords: ['돈까스소스', '데리야끼소스', '우스터소스', '스테이크소스', '바베큐소스'], icon: '🍶', category: 'seasoning', priority: TYPE_BONUS, suffix: true },
  { keywords: ['오리엔탈드레싱', '발사믹드레싱', '시저드레싱', '드레싱'], icon: '🥗', category: 'seasoning', priority: TYPE_BONUS, suffix: true },
  { keywords: ['소스'], icon: '🍶', category: 'seasoning', priority: TYPE_BONUS, suffix: true },
  { keywords: ['와사비', '고추냉이', '겨자소스'], icon: '🌿', category: 'seasoning' },
  { keywords: ['불고기양념', '갈비양념', '닭갈비양념', '제육양념', '양념'], icon: '🥫', category: 'seasoning', priority: TYPE_BONUS, suffix: true },
  { keywords: ['파프리카시즈닝', '시즈닝', '스파이스'], icon: '🧂', category: 'seasoning', priority: TYPE_BONUS, suffix: true },
  { keywords: ['고춧가루', '고추가루', '후춧가루'], icon: '🌶️', category: 'seasoning' },
  { keywords: ['소금', '천일염', '맛소금', '후추', '통후추', '조미료', '다시다', '미원', '치킨스톡'], icon: '🧂', category: 'seasoning' },
  { keywords: ['카레', '咖喱'], icon: '🍛', category: 'seasoning', priority: 1 },

  // ── 음료 · 유제품 · 기타 ──────────────────────────────────────
  { keywords: ['우유', '저지방우유', '멸균우유', '두유', '아몬드브리즈'], icon: '🥛', category: 'drink' },
  { keywords: ['치즈', '모짜렐라', '체다', '파마산', '크림치즈', '스트링'], icon: '🧀', category: 'drink' },
  { keywords: ['버터', '마가린'], icon: '🧈', category: 'drink' },
  { keywords: ['요거트', '요구르트', '그릭요거트', '스키르'], icon: '🥣', category: 'drink' },
  { keywords: ['생크림', '휘핑크림', '사워크림', '크림'], icon: '🥛', category: 'drink', priority: -1 },
  { keywords: ['주스', '에이드', '스무디'], icon: '🧃', category: 'drink', priority: TYPE_BONUS, suffix: true },
  { keywords: ['탄산수', '사이다', '콜라', '스프라이트', '에너지드링크', '이온음료'], icon: '🥤', category: 'drink' },
  { keywords: ['맥주', '수제맥주'], icon: '🍺', category: 'drink' },
  { keywords: ['소주', '막걸리', '하이볼'], icon: '🍶', category: 'drink' },
  { keywords: ['와인'], icon: '🍷', category: 'drink' },
  { keywords: ['커피', '원두', '콜드브루', '믹스커피', '에스프레소'], icon: '☕', category: 'drink' },
  { keywords: ['녹차', '홍차', '보리차', '둥굴레차', '티백', '차'], icon: '🍵', category: 'drink', priority: -1 },
  { keywords: ['생수', '물'], icon: '💧', category: 'drink', priority: -2 },
];

/** 이름 정규화: 소문자 + 공백/구분기호 제거 (단위·숫자는 키워드 매칭을 방해하지 않음) */
function normalizeIngredientName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[\s\-_·,./'"\[\]{}]/g, '')
    .replace(/\([^)]*\)/g, '')
    .trim();
}

/** 수량 표기를 뗀 이름 — 접미사 판정용 ('불고기양념 1병' → '불고기양념') */
function stripTrailingQuantity(cleanName: string): string {
  return cleanName.replace(/\(?(\d+(\.\d+)?)?(g|kg|ml|l|oz|lb|개|알|봉|팩|병|통|캔|장|모|공기|인분|줄|마리|단|근|컵|포기|송이|조각|쪽|입|매|박스|세트|봉지|구|토막|줄기|뿌리)?\)?$/i, '');
}

interface BestMatch {
  rule: IconRule;
  keyword: string;
  score: number;
}

function findBestRule(cleanName: string): BestMatch | null {
  let best: BestMatch | null = null;
  const tail = stripTrailingQuantity(cleanName);

  for (const rule of RULES) {
    for (const kw of rule.keywords) {
      if (!kw || !cleanName.includes(kw)) continue;
      // 유형 접미사 규칙은 이름 끝에 올 때만 적용 ('찌개용 두부'는 두부, '김치찌개'는 찌개)
      if (rule.suffix && !tail.endsWith(kw) && !cleanName.endsWith(kw)) continue;
      const score = kw.length * 2 + (rule.priority ?? 0);
      // 같은 점수면 더 긴 키워드, 그다음 먼저 선언된 규칙을 유지
      if (!best || score > best.score) {
        best = { rule, keyword: kw, score };
      }
    }
  }

  return best;
}

/** '냉동/기한없음' 처럼 날짜가 아닌 보관 표시인지 */
export function isNoExpiryStorage(expiryDate?: string): boolean {
  if (!expiryDate) return false;
  const v = expiryDate.trim().toLowerCase();
  return v.includes('냉동') || v.includes('기한없음') || v.includes('기한 없음');
}

/**
 * Checks if the ingredient name has a recognizable standard culinary icon
 */
export function getRecognizableIcon(ingredientName: string): IconMatch {
  if (!ingredientName || !ingredientName.trim()) {
    return { recognized: false, icon: null, category: '기타', categoryKey: 'drink' };
  }

  const cleanName = normalizeIngredientName(ingredientName);
  const best = findBestRule(cleanName);

  if (!best) {
    return { recognized: false, icon: null, category: '기타', categoryKey: 'drink' };
  }

  return {
    recognized: true,
    icon: best.rule.icon,
    category: CATEGORY_LABEL[best.rule.category],
    categoryKey: best.rule.category,
  };
}

export interface CategoryHint {
  /** 유통기한 칸이 '냉동/기한없음' 인지 */
  frozen?: boolean;
  /** 반찬(itemType === 'side_dish') */
  sideDish?: boolean;
}

const RAW_INGREDIENT_CATEGORIES: IngredientCategoryKey[] = ['produce', 'protein'];

/**
 * 냉장고 재료를 6개 카테고리 중 하나로 분류합니다.
 * - 반찬(김치찜 등)과 '냉동' 이름의 완제품·간편식은 '냉동 · 밀키트 · 간편식'으로.
 * - '냉동 새우'·'냉동 블루베리'처럼 날것 재료는 원래 분류(수산·과일)로.
 * - 아이콘 규칙에 없는 품목은 '냉동/기한없음' 여부에 따라 냉동 또는 기타로.
 */
export function getIngredientCategoryKey(ingredientName: string, hint: CategoryHint = {}): IngredientCategoryKey {
  const name = (ingredientName || '').trim();
  const cleanName = normalizeIngredientName(name);
  const best = findBestRule(cleanName);
  const looksFrozen = cleanName.includes('냉동') || Boolean(hint.frozen);

  if (hint.sideDish) return 'frozen';

  if (best) {
    const ruleCategory = best.rule.category;
    if (ruleCategory === 'frozen') return 'frozen';
    // '냉동 ___' 완제품·간편식은 냉동 칸으로 (새우·블루베리 같은 날것 재료는 원래 분류 유지)
    if (cleanName.includes('냉동') && !RAW_INGREDIENT_CATEGORIES.includes(ruleCategory)) return 'frozen';
    return ruleCategory;
  }

  return looksFrozen ? 'frozen' : 'drink';
}

/** 카드 하단에 표시할 짧은 분류명 */
export function getIngredientCategoryLabel(ingredientName: string, hint: CategoryHint = {}): string {
  return CATEGORY_LABEL[getIngredientCategoryKey(ingredientName, hint)];
}

/**
 * Generates an aesthetic, stylized pastel vector SVG illustration for unindexed or custom ingredients
 */
export function generateStylizedFoodSvg(name: string): string {
  const hash = Array.from(name).reduce((acc, char) => acc + char.charCodeAt(0), 0);

  const palettes = [
    { bg: '#fef3c7', fill: '#f59e0b', stroke: '#d97706', accent: '#fde68a' }, // warm amber
    { bg: '#e0f2fe', fill: '#0284c7', stroke: '#0369a1', accent: '#bae6fd' }, // fresh sky
    { bg: '#dcfce7', fill: '#16a34a', stroke: '#15803d', accent: '#bbf7d0' }, // emerald herb
    { bg: '#fce7f3', fill: '#db2777', stroke: '#be185d', accent: '#fbcfe8' }, // berry rose
    { bg: '#f3e8ff', fill: '#9333ea', stroke: '#7e22ce', accent: '#e9d5ff' }, // lavender
    { bg: '#ffedd5', fill: '#ea580c', stroke: '#c2410c', accent: '#fed7aa' }, // terracotta
  ];

  const p = palettes[hash % palettes.length];
  const firstLetter = name.trim().charAt(0) || '식';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200">
    <defs>
      <linearGradient id="g_${hash}" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${p.bg}" />
        <stop offset="100%" stop-color="${p.accent}" />
      </linearGradient>
      <filter id="f_${hash}" x="-10%" y="-10%" width="120%" height="120%">
        <feDropShadow dx="0" dy="4" stdDeviation="6" flood-color="${p.stroke}" flood-opacity="0.15" />
      </filter>
    </defs>
    <rect width="200" height="200" rx="32" fill="url(#g_${hash})" />
    <g filter="url(#f_${hash})">
      <circle cx="100" cy="95" r="54" fill="${p.accent}" stroke="${p.stroke}" stroke-width="3" stroke-dasharray="2 3" opacity="0.6"/>
      <path d="M 70,125 C 60,80 140,80 130,125 C 120,140 80,140 70,125 Z" fill="${p.fill}" stroke="${p.stroke}" stroke-width="4" />
      <circle cx="85" cy="100" r="4" fill="#ffffff" />
      <circle cx="115" cy="100" r="4" fill="#ffffff" />
      <path d="M 94,110 Q 100,116 106,110" stroke="#ffffff" stroke-width="3" fill="none" stroke-linecap="round" />
      <path d="M 100,75 Q 108,60 118,65" stroke="${p.stroke}" stroke-width="4" fill="none" stroke-linecap="round" />
      <circle cx="120" cy="64" r="5" fill="#22c55e" />
    </g>
    <rect x="25" y="152" width="150" height="28" rx="14" fill="#ffffff" opacity="0.9" />
    <text x="100" y="171" font-family="'Pretendard', sans-serif" font-size="12" font-weight="bold" fill="${p.stroke}" text-anchor="middle">${name.slice(0, 10)}</text>
  </svg>`;

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
