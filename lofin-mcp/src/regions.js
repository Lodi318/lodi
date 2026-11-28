// 자치단체 이름 처리. 지방재정365는 시도명(wa_laf_hg_nm)을 '경남'처럼 줄여 쓰고,
// 자치단체명(laf_hg_nm)은 '경남본청', '경남창원시'처럼 시도명을 앞에 붙인다.

export const SIDO = [
  ["서울", ["서울특별시", "서울시", "서울"]],
  ["부산", ["부산광역시", "부산시", "부산"]],
  ["대구", ["대구광역시", "대구시", "대구"]],
  ["인천", ["인천광역시", "인천시", "인천"]],
  ["광주", ["광주광역시", "광주시", "광주"]],
  ["대전", ["대전광역시", "대전시", "대전"]],
  ["울산", ["울산광역시", "울산시", "울산"]],
  ["세종", ["세종특별자치시", "세종시", "세종"]],
  ["경기", ["경기도", "경기"]],
  ["강원", ["강원특별자치도", "강원도", "강원"]],
  ["충북", ["충청북도", "충북"]],
  ["충남", ["충청남도", "충남"]],
  ["전북", ["전북특별자치도", "전라북도", "전북"]],
  ["전남", ["전라남도", "전남"]],
  ["경북", ["경상북도", "경북"]],
  ["경남", ["경상남도", "경남도", "경남"]],
  ["제주", ["제주특별자치도", "제주도", "제주"]],
];

export const GYEONGNAM = [
  "창원시", "진주시", "통영시", "사천시", "김해시", "밀양시", "거제시", "양산시",
  "의령군", "함안군", "창녕군", "고성군", "남해군", "하동군", "산청군", "함양군", "거창군", "합천군",
];

const clean = (s) => String(s || "").replace(/\s+/g, "");

export function sidoOf(text) {
  const t = clean(text);
  for (const [short, names] of SIDO) {
    for (const n of names) if (t.startsWith(n)) return { short, rest: t.slice(n.length) };
  }
  return null;
}

export const isProvinceRow = (r) => /본청$/.test(clean(r.laf_hg_nm));

/**
 * 지역 입력 → {wa, local, label, apiParams, match(row)}
 * '경남' '경상남도' '경남도청' → 경남본청(광역 본청)
 * '창원' '창원시' '경남 창원시' → 경남창원시
 * '경남 전체' '경남 시군' 같은 범위는 resolveScope를 쓴다.
 */
export function resolveRegion(input = "경남") {
  let t = clean(input).replace(/(도청|시청|군청|본청)$/, (m) => (m === "도청" || m === "본청" ? "" : m === "시청" ? "시" : "군"));
  const s = sidoOf(t);
  let wa = s?.short, rest = s ? s.rest : t;
  if (!wa) {
    // 시도 없이 시군명만: 경남 시군을 먼저 찾는다
    const g = GYEONGNAM.find((n) => n === rest || n.replace(/[시군]$/, "") === rest);
    if (g) { wa = "경남"; rest = g; }
  }
  if (wa && !rest) {
    return { wa, local: null, label: `${wa}본청`, apiParams: { wa_laf_hg_nm: wa }, match: (r) => clean(r.wa_laf_hg_nm).startsWith(wa) && isProvinceRow(r) };
  }
  if (wa === "경남") {
    const g = GYEONGNAM.find((n) => n === rest || n.replace(/[시군]$/, "") === rest);
    if (g) rest = g;
  }
  const key = rest.replace(/[시군구]$/, "");
  return {
    wa: wa || null,
    local: rest,
    label: `${wa || ""}${rest}`,
    apiParams: wa ? { wa_laf_hg_nm: wa } : {},
    match: (r) => {
      const n = clean(r.laf_hg_nm);
      if (wa && !clean(r.wa_laf_hg_nm).startsWith(wa) && !n.startsWith(wa)) return false;
      const body = wa && n.startsWith(wa) ? n.slice(wa.length) : n;
      return body === rest || body.replace(/[시군구]$/, "") === key || (!wa && body.includes(key));
    },
  };
}

/**
 * 비교 범위 → {label, apiParams, match(row)}
 * '시도'·'광역' → 17개 시도 본청
 * '경남시군'·'경남 시군' → 경남 18개 시군
 * '시군:충남' 처럼 '<시도> 시군' → 해당 시도 시군
 * '전국 시'·'전국 군'·'전국 자치구' → 전국 같은 유형
 */
export function resolveScope(input = "시도") {
  const t = clean(input);
  if (/^(시도|광역|광역시도|전국시도|시도본청|광역자치단체)$/.test(t)) {
    return { label: "전국 17개 시도(본청)", apiParams: {}, match: isProvinceRow };
  }
  const type = /자치구|구$/.test(t) ? "구" : /군$/.test(t) && !/시군$/.test(t) ? "군" : /시$/.test(t) && !/시군$/.test(t) ? "시" : null;
  if (/^전국/.test(t) && type) {
    return { label: `전국 ${type}`, apiParams: {}, match: (r) => !isProvinceRow(r) && clean(r.laf_hg_nm).endsWith(type) };
  }
  const s = sidoOf(t.replace(/^시군[:：]?/, ""));
  if (s) {
    return { label: `${s.short} 시군구`, apiParams: { wa_laf_hg_nm: s.short }, match: (r) => clean(r.wa_laf_hg_nm).startsWith(s.short) && !isProvinceRow(r) };
  }
  return { label: "전국 17개 시도(본청)", apiParams: {}, match: isProvinceRow };
}

export function shortName(r) {
  const n = clean(r.laf_hg_nm);
  const wa = clean(r.wa_laf_hg_nm);
  if (/본청$/.test(n)) return n.replace(/본청$/, "") + "(본청)";
  return wa && n.startsWith(wa) && n.length > wa.length ? `${wa} ${n.slice(wa.length)}` : n;
}
