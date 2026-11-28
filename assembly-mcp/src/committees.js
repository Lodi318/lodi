// 상임위원회 이름·약칭·분야 매핑
// 위원회 명칭은 정부조직 개편으로 바뀔 수 있어, 실행 시 '위원회 현황' API의 실제 명칭과 부분일치로 맞춘다.

export const COMMITTEE_ALIASES = [
  { name: "국회운영위원회", aliases: ["운영위", "운영"], fields: ["국회운영"] },
  { name: "법제사법위원회", aliases: ["법사위", "법사"], fields: ["법무", "사법", "검찰"] },
  { name: "정무위원회", aliases: ["정무위", "정무"], fields: ["금융", "공정거래", "보훈"] },
  { name: "재정경제기획위원회", aliases: ["재경위", "기재위", "기획재정위원회", "기획재정"], fields: ["재정", "경제", "조세", "세제", "예산정책"] },
  { name: "교육위원회", aliases: ["교육위"], fields: ["교육", "대학"] },
  { name: "과학기술정보방송통신위원회", aliases: ["과방위", "과학기술"], fields: ["과학", "방송", "통신", "AI", "인공지능"] },
  { name: "외교통일위원회", aliases: ["외통위", "외교", "통일"], fields: ["외교", "통일"] },
  { name: "국방위원회", aliases: ["국방위"], fields: ["국방", "병무"] },
  { name: "행정안전위원회", aliases: ["행안위", "행정안전"], fields: ["지방자치", "지방재정", "지방세", "행정", "안전", "재난", "경찰", "선거"] },
  { name: "문화체육관광위원회", aliases: ["문체위", "문화체육"], fields: ["문화", "체육", "관광"] },
  { name: "농림축산식품해양수산위원회", aliases: ["농해수위", "농림", "해양수산"], fields: ["농업", "농촌", "어업", "해양", "수산", "축산"] },
  { name: "산업통상자원중소벤처기업위원회", aliases: ["산자위", "산업통상", "산업", "중기"], fields: ["산업", "통상", "중소기업", "소상공인"] },
  { name: "보건복지위원회", aliases: ["복지위", "보복위", "보건복지"], fields: ["복지", "보건", "의료", "돌봄", "저출생"] },
  { name: "기후에너지환경노동위원회", aliases: ["환노위", "기후노동위", "환경노동", "기후에너지"], fields: ["환경", "노동", "고용", "기후", "에너지"] },
  { name: "국토교통위원회", aliases: ["국토위", "국토교통"], fields: ["국토", "교통", "주택", "부동산", "건설"] },
  { name: "정보위원회", aliases: ["정보위"], fields: ["정보"] },
  { name: "성평등가족위원회", aliases: ["성평등위", "여가위", "여성가족위원회", "여성가족"], fields: ["여성", "가족", "성평등", "청소년"] },
  { name: "예산결산특별위원회", aliases: ["예결위", "예결"], fields: ["예산", "결산"] },
];

/** 사용자가 입력한 위원회·약칭·분야를 정식 명칭으로 바꾼다. liveNames가 있으면 실제 명칭을 우선한다. */
export function resolveCommittee(input, liveNames = []) {
  if (!input) return null;
  const q = String(input).replace(/\s/g, "");
  // 1) 실제 명칭과 정확/부분 일치
  const exact = liveNames.find((n) => n === q);
  if (exact) return exact;
  // 2) 약칭·분야 표
  let entry = COMMITTEE_ALIASES.find((c) => c.name === q || c.aliases.includes(q))
    || COMMITTEE_ALIASES.find((c) => c.fields.includes(q))
    || COMMITTEE_ALIASES.find((c) => c.name.includes(q) || c.aliases.some((a) => q.includes(a)));
  const candidates = entry ? [entry.name, ...entry.aliases] : [q];
  for (const c of candidates) {
    const hit = liveNames.find((n) => n === c) || liveNames.find((n) => n.includes(c) && /위원회$/.test(n));
    if (hit) return hit;
  }
  if (entry) return entry.name;
  const partial = liveNames.find((n) => n.includes(q));
  return partial || (q.endsWith("위원회") ? q : q);
}

export function committeeGuide() {
  return COMMITTEE_ALIASES.map((c) => `- ${c.name} (약칭: ${c.aliases.join(", ")} / 분야: ${c.fields.join(", ")})`).join("\n");
}

// 지방의회·지방자치단체에 영향이 큰 의안을 고르는 기본 키워드
export const LOCAL_KEYWORDS = [
  "지방자치", "지방재정", "지방세", "지방교부세", "교부금", "지방의회", "지방자치단체", "지자체",
  "시·도", "시ㆍ도", "광역", "조례", "경상남도", "경남", "창원", "균형발전", "지방소멸", "인구감소",
  "특별자치", "국고보조", "보조금", "지방공무원", "행정체제", "통합특별시", "주민자치", "주민투표",
  "지방공기업", "지역사랑상품권", "고향사랑", "지방분권", "자치경찰", "지방시대", "지방",
];
