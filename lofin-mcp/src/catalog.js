// 지방재정365 자료코드 목록(2026-11 공개 자료·커뮤니티 검증 자료 기준)
// fields: 응답 칸 이름 → 뜻. 모든 자료에 공통으로 fyr(회계연도), wa_laf_hg_nm(시도명), laf_cd(자치단체코드), laf_hg_nm(자치단체명)이 붙는다.

export const COMMON_FIELDS = {
  fyr: "회계연도",
  wa_laf_cd: "시도코드",
  wa_laf_hg_nm: "시도명",
  laf_cd: "자치단체코드",
  laf_hg_nm: "자치단체명",
};

export const DATASETS = {
  // ---------------- 세출 예산
  BEDDH: { name: "분야별 세출예산", cat: "세출예산", fields: { fld_cd: "분야코드", fld_nm: "분야명", bfae_totl_amt: "세출예산 총계", bfae_prsm_amt: "세출예산 순계" } },
  FDDDI: { name: "회계구분별 분야별 세출예산", cat: "세출예산", fields: { acnt_dv_nm: "회계구분", fld_cd: "분야코드", fld_nm: "분야명", bfae_totl_amt: "세출예산 총계", bfae_prsm_amt: "세출예산 순계" } },
  AIDFA: { name: "구조별 기능별 세출예산", cat: "세출예산", fields: { acnt_dv_nm: "회계구분", fld_nm: "분야명", sect_nm: "부문명", biz_bdg_tott_amt: "정책사업 총계", fin_acv_tott_amt: "행정운영경비 총계(칸 이름과 뜻이 엇갈림 주의)", padm_oper_exps_tott_amt: "재무활동 총계(칸 이름과 뜻이 엇갈림 주의)", biz_bdg_prsm_amt: "정책사업 순계" } },
  GJSCS: { name: "재원별 기능별 세출예산", cat: "세출예산", fields: { fld_nm: "분야명", gsa_amt: "국고보조금", zon_dvlp_spc_acnt_sbat_amt: "지역균형발전특별회계 보조금", fnd_sbat_amt: "기금보조금", spc_grsb_txam_amt: "특별교부세", ftg_safe_grsb_txam_amt: "소방안전교부세", capep: "시도비", spc_grsb_amt: "특별교부금", sggep: "시군구비", lgfd_amt: "지방채", pvcp_amt: "민자", etc_amt: "기타", lcl_dspr_cntrm_fnd_amt: "지방소멸대응기금" } },
  CEIGF: { name: "정책사업 예산 비중", cat: "세출예산", fields: { bdg_tott_amt: "정책사업 예산", self_biz_bdg_tott_amt: "자체사업", aid_biz_bdg_tott_amt: "보조사업", bfae_totl_amt: "일반회계 예산", rate: "정책사업 비중(%)" } },
  DIGNE: { name: "일반예비비·재해재난목적예비비(예산)", cat: "세출예산", fields: { smy_cntt_amt: "예비비 합계", smy_cntt_amt2: "일반예비비", smy_cntt_amt3: "재해·재난목적예비비", smy_cntt_amt_rt: "비율(%)", smy_cntt_amt_rt2: "비율2(%)" } },
  LIMHJ: { name: "사회보장적 수혜금 예산(301-03)", cat: "세출예산", fields: { smy_cntt_amt1: "금액1", smy_cntt_amt2: "금액2", smy_cntt_amt_rt: "비율(%)" } },
  UCMZQA: { name: "지방보조금 편성현황(2021년 이후)", cat: "세출예산", fields: {} },
  HCDIB: { name: "주민 1인당 세출", cat: "세출예산", fields: {} },

  // ---------------- 세출 집행
  QWGJK: { name: "세부사업별 세출현황(집행)", cat: "세출집행", fields: { bdg_cash_amt: "예산현액(최종예산+이월 등)", cpl_amt: "최종예산(당초+추경)" }, note: "매일 갱신. 금액 단위 원. 전일 자료는 다음날 오전 10시경 완성." },
  DJIELS: { name: "일반예비비·재해재난목적예비비 집행현황", cat: "세출집행", fields: { smy_cntt_amt: "합계", smy_cntt_amt2: "금액2", smy_cntt_amt3: "금액3", smy_cntt_amt_rt: "비율(%)", smy_cntt_amt_rt2: "비율2(%)" } },
  RHJDKD: { name: "사회보장적 수혜금 집행현황(결산)", cat: "세출집행", fields: { smy_cntt_amt1: "금액1", smy_cntt_amt2: "금액2", rate: "비율(%)" } },

  // ---------------- 세입
  ARBGT: { name: "회계별 세입", cat: "세입", fields: { pfa_amt1: "세입 총계", pfa_amt2: "일반회계", pfa_amt3: "공기업특별회계", pfa_amt4: "기타특별회계", pfa_amt5: "기금" } },
  IIBBH: { name: "회계별 세입결산", cat: "세입", fields: { total: "세입결산 총계", pfa_amt1: "일반회계", pfa_amt2: "공기업특별회계", pfa_amt3: "기타특별회계", pfa_amt4: "기금" } },
  FIACRV: { name: "재원별 회계별 세입결산(세목별)", cat: "세입", fields: { armk_cd: "세목코드", armk_nm: "세목명", lvl_no: "레벨", tott_sum_amt: "총계 합계", gen_acnt_tott_amt: "일반회계 총계", pbco_spc_acnt_tott_amt: "공기업특별회계 총계", etc_spc_acnt_tott_amt: "기타특별회계 총계", prsm_amt: "순계 합계" } },
  JAIDB: { name: "구분·세목별 세입", cat: "세입", fields: { gbn_nm: "구분", armk_nm: "세목명", ep_amt: "금액" } },
  DFGDGG: { name: "지방세 징수실적", cat: "세입", fields: { pfin_stl_amt2: "금액2", pfin_stl_amt3: "금액3", pfin_stl_amt4: "금액4", pfin_stl_amt5: "금액5", rate: "비율(%)" } },
  KAAAG: { name: "지방세 세목별 부과·징수", cat: "세입", fields: { dtmk_nm: "세목명", cltn_dcsn_aggr_amt: "부과액", rcvmt_aggr_amt: "징수액", rate: "징수율(%)" } },
  BJHJB: { name: "주민 1인당 지방세", cat: "세입", fields: { pptn_num: "인구" } },

  // ---------------- 재정지표
  DCFCE: { name: "재정자립도(당초)", cat: "재정지표", fields: { pfa_amt1: "자체수입(개편전)", pfa_amt2: "자치단체 예산규모", rate1: "재정자립도 개편전(%)", pfa_amt3: "자체수입(개편후)", rate2: "재정자립도 개편후(%)" } },
  JFIED: { name: "재정자립도(최종)", cat: "재정지표", fields: { pfa_amt1: "자체수입(개편전)", pfa_amt2: "자치단체 예산규모", rate1: "재정자립도 개편전(%)", pfa_amt3: "자체수입(개편후)", rate2: "재정자립도 개편후(%)" } },
  FNCST: { name: "재정자립도(결산)", cat: "재정지표", fields: { pfa_amt1: "자체수입(개편전)", pfa_amt2: "세입결산 규모", rate1: "재정자립도 개편전(%)", pfa_amt3: "자체수입(개편후)", rate2: "재정자립도 개편후(%)" } },
  EJAEE: { name: "재정자주도(최종)", cat: "재정지표", fields: { pfa_amt1: "자체수입(개편전)", pfa_amt2: "자주재원", pfa_amt3: "자치단체 예산규모", rate1: "재정자주도 개편전(%)", pfa_amt4: "자체수입(개편후)", rate2: "재정자주도 개편후(%)" } },
  FDOST: { name: "재정자주도(결산)", cat: "재정지표", fields: { pfa_amt1: "자체수입(개편전)", pfa_amt2: "자주재원", pfa_amt3: "세입결산 규모", rate1: "재정자주도 개편전(%)", pfa_amt4: "자체수입(개편후)", rate2: "재정자주도 개편후(%)" } },
  HFJGE: { name: "통합재정수지비율", cat: "재정지표", fields: { pfa_amt1: "세입", pfa_amt2: "지출", pfa_amt3: "순융자", pfa_amt4: "통합재정규모", rate: "통합재정수지비율(%)" } },
  EEHIA: { name: "통합재정수지비율(다른 기준)", cat: "재정지표", fields: { pfa_amt1: "세입", pfa_amt2: "지출", pfa_amt3: "순융자", pfa_amt4: "통합재정규모", rate: "통합재정수지비율(%)" } },
  HFBFE: { name: "출자·출연금 비율", cat: "재정지표", fields: { pfa_amt1: "출자금", pfa_amt2: "출연금", pfa_amt3: "세출결산액", rate: "출자출연금 비율(%)" } },

  // ---------------- 결산
  AUYPL: { name: "세입·세출 결산 및 결산상잉여금", cat: "결산", fields: { stl_amt1: "세입결산", stl_amt2: "세출결산", stl_amt3: "결산상잉여금" } },
  AJGCF: { name: "회계별 세출결산", cat: "결산", fields: { tot_pfa_amt: "세출결산 총계", pfa_amt1: "일반회계", pfa_amt2: "공기업특별회계", pfa_amt3: "기타특별회계", pfa_amt4: "기금" } },
  CDDFA: { name: "회계별 단체별 세출결산", cat: "결산", fields: { gen_ane_stl_amt: "일반회계", etc_ane_stl_amt: "기타특별회계", pbco_ane_stl_amt: "공기업특별회계" } },
  GGNSE: { name: "구조별 기능별 세출결산", cat: "결산", fields: { fld_nm: "분야명", pol_bizct: "정책사업", fin_acv_amt: "재무활동", padm_oper_exps: "행정운영경비" } },
  ACEXBG: { name: "회계별 세출총계", cat: "결산", fields: { ane_tott_amt: "세출총계", gen_acnt_amt: "일반회계", pbco_spc_acnt_amt: "공기업특별회계", etc_spc_acnt_amt: "기타특별회계", fnd_amt: "기금" } },

  // ---------------- 채무·부채
  HEDFC: { name: "예산 대비 채무비율", cat: "채무", fields: { pfa_amt1: "채무잔액", pfa_amt2: "최종예산액", rate: "예산대비 채무비율(%)" } },
  ACCAM: { name: "회계별 지방채 잔액", cat: "채무", fields: { lgfd_ramt_amt1: "일반회계", lgfd_ramt_amt2: "기타특별회계", lgfd_ramt_amt3: "공기업특별회계", lgfd_ramt_amt4: "기금회계" } },
  ACCBI: { name: "자산 대비 부채비율", cat: "채무", fields: { lat_amt: "부채", ast_amt: "자산", laf_lat_rt: "자산대비 부채비율(%)" } },
  JEDHI: { name: "지방공기업 부채", cat: "채무", fields: { pfa_amt1: "지방공기업 부채", pfa_amt2: "지방공기업 자산", rate: "부채비율(%)" } },
  JGFCE: { name: "공기업별 부채", cat: "채무", fields: { pbco_acnt_nm: "공기업명", com_dts_cd_nm: "구분", lat_amt: "부채", ast_amt: "자산", rate: "부채비율(%)" } },
  FBHFE: { name: "민자사업 재정부담", cat: "채무", fields: { tot_pfa_amt: "민자사업 재정부담액", pfa_amt1: "BTL 임대료·운영비", pfa_amt2: "BTO 재정지원금" } },
  KAABBD: { name: "통합부채(자치단체·교육청·공사공단·출자출연기관)", cat: "채무", fields: { smy_cntt_amt: "합계", smy_cntt_amt2: "자치단체", smy_cntt_amt3: "지방교육청", smy_cntt_amt4: "공사·공단", smy_cntt_amt5: "출자·출연기관" } },

  // ---------------- 기금
  DJAIH: { name: "기금 현재액·조성·사용", cat: "기금", fields: { pfa_amt1: "전년도 현재액", pfa_amt2: "증감액", pfa_amt3: "조성액", pfa_amt4: "사용액", pfa_amt5: "당해연도 현재액" } },
  CCJBA: { name: "기금(발생·소멸 기준)", cat: "기금", fields: { pfa_amt1: "전년도말 현재액", pfa_amt2: "증감액", pfa_amt3: "발생액", pfa_amt4: "소멸액", pfa_amt5: "당해연도 현재액" } },

  // ---------------- 공시·기타
  BUDLK: { name: "예산서(자치단체별 게시판 링크)", cat: "공시", fields: { lnk_nm: "자료명", lnk_url_nm: "링크" } },
  SETLK: { name: "결산서(자치단체별 게시판 링크)", cat: "공시", fields: { lnk_nm: "자료명", lnk_url_nm: "링크" } },
  FINLK: { name: "재정공시(자치단체별 게시판 링크)", cat: "공시", fields: { pba_dv_nm: "구분", lnk_nm: "자료명", lnk_url_nm: "링크" } },
  HHRNV: { name: "공공시설 운영현황(2024년 이후)", cat: "기타", fields: { fcl_ty_nm: "시설유형", fcl_dv_nm: "시설구분", tott_amt: "총액", ann_utzt_nop: "연간 이용인원" } },
  XFHHZC: { name: "공무원 국외여비(예산)", cat: "기타", fields: {} },
  JKAXRZ: { name: "의회 국외여비(결산)", cat: "기타", fields: {} },
  WCEGCF: { name: "계약 현황", cat: "기타", fields: {} },
  LLBSI: { name: "재정 인센티브", cat: "기타", fields: {} },
};

// 핵심 지표: 비교·시계열·프로필에서 쓰는 단일 수치
// better: 'high' 높을수록 양호 / 'low' 낮을수록 양호
export const INDICATORS = {
  재정자립도: { code: "JFIED", field: ["rate2", "rate1"], unit: "%", better: "high", label: "재정자립도(최종예산, 개편후)" },
  재정자립도_당초: { code: "DCFCE", field: ["rate2", "rate1"], unit: "%", better: "high", label: "재정자립도(당초예산)" },
  재정자립도_결산: { code: "FNCST", field: ["rate2", "rate1"], unit: "%", better: "high", label: "재정자립도(결산)" },
  재정자주도: { code: "EJAEE", field: ["rate2", "rate1"], unit: "%", better: "high", label: "재정자주도(최종예산, 개편후)" },
  재정자주도_결산: { code: "FDOST", field: ["rate2", "rate1"], unit: "%", better: "high", label: "재정자주도(결산)" },
  채무비율: { code: "HEDFC", field: ["rate"], unit: "%", better: "low", label: "예산 대비 채무비율" },
  채무잔액: { code: "HEDFC", field: ["pfa_amt1"], unit: "금액", better: "low", label: "채무잔액" },
  통합재정수지비율: { code: "HFJGE", field: ["rate"], unit: "%", better: "high", label: "통합재정수지비율" },
  부채비율: { code: "ACCBI", field: ["laf_lat_rt"], unit: "%", better: "low", label: "자산 대비 부채비율" },
  공기업부채비율: { code: "JEDHI", field: ["rate"], unit: "%", better: "low", label: "지방공기업 부채비율" },
  출자출연금비율: { code: "HFBFE", field: ["rate"], unit: "%", better: "low", label: "출자·출연금 비율" },
  정책사업비중: { code: "CEIGF", field: ["rate"], unit: "%", better: "high", label: "정책사업 예산 비중" },
  결산상잉여금: { code: "AUYPL", field: ["stl_amt3"], unit: "금액", better: "low", label: "결산상잉여금" },
  잉여금비율: { code: "AUYPL", derive: (r) => ratio(r.stl_amt3, r.stl_amt1), unit: "%", better: "low", label: "세입결산 대비 결산상잉여금 비율" },
  기금현재액: { code: "DJAIH", field: ["pfa_amt5"], unit: "금액", better: null, label: "기금 당해연도 현재액", sum: true },
  민자재정부담: { code: "FBHFE", field: ["tot_pfa_amt"], unit: "금액", better: "low", label: "민자사업 재정부담액" },
  예비비비율: { code: "DIGNE", field: ["smy_cntt_amt_rt"], unit: "%", better: null, label: "예비비 비율" },
  세입규모: { code: "ARBGT", field: ["pfa_amt1"], unit: "금액", better: null, label: "세입 총계(예산)" },
};

export const INDICATOR_ALIASES = {
  자립도: "재정자립도", 자주도: "재정자주도", 채무: "채무비율", 부채: "부채비율", 통합재정수지: "통합재정수지비율",
  잉여금: "잉여금비율", 순세계잉여금: "잉여금비율", 기금: "기금현재액", 출자출연: "출자출연금비율", 민자: "민자재정부담", 예비비: "예비비비율",
};

export function resolveIndicator(name) {
  if (!name) return null;
  const k = String(name).replace(/\s/g, "");
  if (INDICATORS[k]) return { key: k, ...INDICATORS[k] };
  if (INDICATOR_ALIASES[k]) return { key: INDICATOR_ALIASES[k], ...INDICATORS[INDICATOR_ALIASES[k]] };
  const hit = Object.keys(INDICATORS).find((x) => x.includes(k) || k.includes(x));
  return hit ? { key: hit, ...INDICATORS[hit] } : null;
}

function ratio(a, b) {
  const x = Number(String(a ?? "").replace(/,/g, "")), y = Number(String(b ?? "").replace(/,/g, ""));
  return Number.isFinite(x) && Number.isFinite(y) && y ? (x / y) * 100 : NaN;
}

export function fieldLabel(code, field) {
  return DATASETS[code]?.fields?.[field] || COMMON_FIELDS[field] || field;
}
