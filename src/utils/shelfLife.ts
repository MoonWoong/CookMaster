export interface ShelfLifeRecommendation {
  days: number;
  categoryLabel: string;
}

export const QUICK_EXPIRY_CHIPS = [
  { label: '+3일', days: 3 },
  { label: '+1주', days: 7 },
  { label: '+2주', days: 14 },
  { label: '+1달', days: 30 },
  { label: '+3달', days: 90 },
  { label: '+6달', days: 180 },
] as const;

/**
 * 앱의 '오늘'은 항상 한국 시간(Asia/Seoul) 기준이다.
 * 서버(Vercel)가 UTC로 돌아도 00:00~09:00에 하루 밀리지 않도록 시간대를 고정한다.
 */
export const APP_TIME_ZONE = 'Asia/Seoul';

const KST_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: APP_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * Formats a Date object as YYYY-MM-DD in Asia/Seoul time.
 */
export function formatDateLocal(date: Date = new Date()): string {
  const parts = KST_DATE_FORMATTER.formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

/**
 * Returns YYYY-MM-DD string offset by `days` from `baseDate` (Asia/Seoul).
 */
export function addDaysToDate(days: number, baseDate: Date = new Date()): string {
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

/**
 * Recommends typical shelf life days based on Korean ingredient name.
 * Returns null if no known food category matches.
 */
export function recommendShelfLife(name: string): ShelfLifeRecommendation | null {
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
export function estimateShelfLifeDaysWithDefault(name: string): number {
  const rec = recommendShelfLife(name);
  return rec ? rec.days : 7;
}
