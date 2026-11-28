// 보고용 도구 로직. 모든 함수는 마크다운 문자열을 돌려준다.
// 관점: 납세자·주민 관점 재정감시(예산은 숫자로 된 정책). 결론 우선, 개조식.
import { num, fmt, pct, todayKST, currentYear } from "./api.js";
import { DATASETS, INDICATORS, COMMON_FIELDS, resolveIndicator, fieldLabel } from "./catalog.js";
import { resolveRegion, resolveScope, isProvinceRow, shortName, sidoOf } from "./regions.js";

const UNIT_NOTE = "금액은 지방재정365 원자료 단위 그대로입니다(자료마다 천원·백만원 등 다를 수 있어, 보고서에 옮길 때는 포털 화면과 단위를 한 번 대조하세요).";
const src = (codes) => `\n\n---\n> 출처: 행정안전부 지방재정365(lofin365.go.kr) Open API ${[...new Set(codes)].map((c) => `${c}(${DATASETS[c]?.name || ""})`).join(", ")} · 조회일 ${todayKST()}`;
const clean = (s) => String(s ?? "").replace(/\s+/g, "");
const entKey = (r) => r.laf_cd || clean(r.laf_hg_nm);

function table(headers, rows) {
  if (!rows.length) return "_(자료 없음)_";
  const esc = (x) => String(x ?? "-").replace(/\|/g, "／").replace(/\n/g, " ");
  return [`| ${headers.join(" | ")} |`, `| ${headers.map(() => "---").join(" | ")} |`, ...rows.map((r) => `| ${r.map(esc).join(" | ")} |`)].join("\n");
}
const showVal = (v, unit) => (unit === "%" ? pct(v, 2) : fmt(v));
const signed = (d, unit) => (!Number.isFinite(d) ? "-" : `${d > 0 ? "+" : ""}${unit === "%" ? d.toFixed(2) + "%p" : fmt(d)}`);
const rate = (a, b) => (Number.isFinite(a) && Number.isFinite(b) && b ? (a / b) * 100 : NaN);

// ---------------------------------------------------------------- 공통 조회
async function fetchYear(client, code, year, apiParams = {}, opts = {}) {
  const { rows } = await client.callAll(code, { fyr: year, ...apiParams }, opts);
  return rows.filter((r) => r.fyr === undefined || String(r.fyr).slice(0, 4) === String(year));
}

/** 해당 자료에서 match에 맞는 행이 있는 가장 최근 연도 */
async function latestYear(client, code, apiParams, match, start = currentYear()) {
  for (let y = start; y >= start - 4; y--) {
    try {
      const rows = await fetchYear(client, code, y, apiParams);
      if (rows.some(match)) return y;
    } catch (e) {
      if (/ERROR-290|인증키/.test(e.message)) throw e;
    }
  }
  return null;
}

function indValue(ind, row) {
  if (ind.derive) return ind.derive(row);
  for (const f of ind.field) {
    const v = num(row[f]);
    if (Number.isFinite(v)) return v;
  }
  return NaN;
}

/** 지표의 연도별 전국 값: Map(자치단체키 → {name, row, value}) */
async function indicatorMap(client, ind, year) {
  const rows = await fetchYear(client, ind.code, year);
  const m = new Map();
  for (const r of rows) {
    const k = entKey(r);
    const v = indValue(ind, r);
    if (!m.has(k)) m.set(k, { key: k, name: shortName(r), row: r, value: ind.sum ? 0 : v });
    if (ind.sum && Number.isFinite(v)) m.get(k).value += v;
  }
  return m;
}

function groupStats(entries, ind) {
  const vals = entries.map((e) => e.value).filter(Number.isFinite);
  if (!vals.length) return { avg: NaN, median: NaN, n: 0, sorted: [] };
  const s = [...vals].sort((a, b) => a - b);
  const median = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
  const sorted = entries.filter((e) => Number.isFinite(e.value)).sort((a, b) => (ind.better === "low" ? a.value - b.value : b.value - a.value));
  return { avg: vals.reduce((a, b) => a + b, 0) / vals.length, median, n: vals.length, sorted };
}

/** 지역의 비교 그룹: 광역 본청이면 17개 시도, 시군이면 같은 시도 시군 */
function peerScope(region) {
  return region.local ? resolveScope(`${region.wa || "경남"} 시군`) : resolveScope("시도");
}

function findEntity(map, region) {
  for (const e of map.values()) if (region.match(e.row)) return e;
  return null;
}

// ---------------------------------------------------------------- 1. 재정 프로필
const PROFILE_SET = ["재정자립도", "재정자주도", "채무비율", "통합재정수지비율", "부채비율", "잉여금비율", "출자출연금비율", "정책사업비중"];

async function profileCore(client, { region = "경남", year } = {}) {
  const reg = resolveRegion(region);
  const scope = peerScope(reg);
  const rows = [], flags = [], codes = [];
  for (const key of PROFILE_SET) {
    const ind = { key, ...INDICATORS[key] };
    codes.push(ind.code);
    try {
      const y = year || (await latestYear(client, ind.code, reg.apiParams, reg.match));
      if (!y) { rows.push([ind.label, "-", "-", "-", "-", "자료 없음"]); continue; }
      const map = await indicatorMap(client, ind, y);
      const me = findEntity(map, reg);
      const peers = [...map.values()].filter((e) => scope.match(e.row));
      const st = groupStats(peers, ind);
      const rank = me ? st.sorted.findIndex((e) => e.key === me.key) + 1 : 0;
      const v = me?.value;
      const gap = Number.isFinite(v) ? v - st.avg : NaN;
      let judge = "";
      if (ind.better && Number.isFinite(gap) && st.n > 2) {
        const worse = ind.better === "high" ? gap < 0 : gap > 0;
        judge = worse ? "▼ 평균보다 불리" : "▲ 평균보다 양호";
        if (worse && rank > st.n * 0.66) flags.push(`${ind.label} ${showVal(v, ind.unit)} — ${scope.label} ${st.n}곳 중 ${rank}위(평균 ${showVal(st.avg, ind.unit)})`);
      }
      rows.push([ind.label, `${y}`, showVal(v, ind.unit), showVal(st.avg, ind.unit), rank ? `${rank}/${st.n}` : "-", judge]);
    } catch (e) {
      rows.push([ind.label, "-", "-", "-", "-", `조회 실패: ${e.message.slice(0, 60)}`]);
    }
  }
  const md = `### 핵심 재정지표 — ${reg.label} (비교군: ${scope.label})\n\n` + table(["지표", "연도", "값", "비교군 평균", "순위", "판단"], rows) +
    "\n\n- 순위는 '양호한 쪽'이 1위입니다(자립도·자주도·통합재정수지는 높을수록, 채무·부채·잉여금·출자출연 비율은 낮을수록).";
  return { md, flags, codes, label: reg.label, scopeLabel: scope.label };
}

export async function fiscalProfile(client, args) {
  const r = await profileCore(client, args);
  const head = `## ${r.label} 재정 프로필\n\n**점검 포인트**\n${r.flags.length ? r.flags.map((f) => `- ${f}`).join("\n") : "- 비교군 하위 1/3에 드는 지표는 없습니다."}\n\n`;
  return head + r.md + src(r.codes);
}

// ---------------------------------------------------------------- 2. 시계열
export async function indicatorTrend(client, { region = "경남", indicators = ["재정자립도", "재정자주도", "채무비율", "통합재정수지비율"], from_year, to_year, with_peer_avg = true }) {
  const reg = resolveRegion(region);
  const scope = peerScope(reg);
  const to = to_year || currentYear();
  const from = from_year || to - 4;
  const out = [`## ${reg.label} 재정지표 시계열 (${from}~${to})`];
  const codes = [];
  for (const name of indicators) {
    const ind = resolveIndicator(name);
    if (!ind) { out.push(`\n- '${name}'은(는) 알 수 없는 지표입니다. 쓸 수 있는 지표: ${Object.keys(INDICATORS).join(", ")}`); continue; }
    codes.push(ind.code);
    const rows = [];
    let prev = NaN, first = NaN, last = NaN;
    for (let y = from; y <= to; y++) {
      let map;
      try { map = await indicatorMap(client, ind, y); } catch (e) { rows.push([y, "-", "-", "-", "-", e.message.slice(0, 40)]); continue; }
      if (!map.size) continue;
      const me = findEntity(map, reg);
      const st = groupStats([...map.values()].filter((e) => scope.match(e.row)), ind);
      const v = me?.value ?? NaN;
      const rank = me ? st.sorted.findIndex((e) => e.key === me.key) + 1 : 0;
      rows.push([y, showVal(v, ind.unit), signed(v - prev, ind.unit), with_peer_avg ? showVal(st.avg, ind.unit) : "", rank ? `${rank}/${st.n}` : "-"]);
      if (Number.isFinite(v)) { if (!Number.isFinite(first)) first = v; last = v; }
      prev = v;
    }
    const change = Number.isFinite(first) && Number.isFinite(last) ? `기간 중 ${signed(last - first, ind.unit)}` : "";
    out.push(`\n### ${ind.label} ${change ? `(${change})` : ""}\n\n` + table(["연도", "값", "전년 대비", `${scope.label} 평균`, "순위"], rows.map((r) => r.slice(0, 5))));
  }
  if (codes.some((c) => INDICATORS.채무잔액.code === c || c === "AUYPL")) out.push(`\n- ${UNIT_NOTE}`);
  return out.join("\n") + src(codes);
}

// ---------------------------------------------------------------- 3. 지역 비교
export async function compareRegions(client, { indicator = "재정자립도", year, scope = "시도", highlight = "경남", limit = 40 }) {
  const ind = resolveIndicator(indicator);
  if (!ind) return `알 수 없는 지표입니다. 쓸 수 있는 지표: ${Object.keys(INDICATORS).join(", ")}`;
  const sc = resolveScope(scope);
  const y = year || (await latestYear(client, ind.code, sc.apiParams, sc.match));
  if (!y) return `${ind.label} 자료를 최근 5년에서 찾지 못했습니다.`;
  const map = await indicatorMap(client, ind, y);
  const peers = [...map.values()].filter((e) => sc.match(e.row));
  const st = groupStats(peers, ind);
  const hl = highlight ? resolveRegion(highlight) : null;
  const rows = st.sorted.slice(0, limit).map((e, i) => {
    const mark = hl && hl.match(e.row) ? " ◀" : "";
    return [i + 1, e.name + mark, showVal(e.value, ind.unit), signed(e.value - st.avg, ind.unit)];
  });
  const me = hl ? st.sorted.find((e) => hl.match(e.row)) : null;
  const meRank = me ? st.sorted.indexOf(me) + 1 : 0;
  const lead = me
    ? `- **${me.name}: ${showVal(me.value, ind.unit)}, ${st.n}곳 중 ${meRank}위** (평균 ${showVal(st.avg, ind.unit)}, 중앙값 ${showVal(st.median, ind.unit)}, 평균과 차이 ${signed(me.value - st.avg, ind.unit)})`
    : `- 평균 ${showVal(st.avg, ind.unit)}, 중앙값 ${showVal(st.median, ind.unit)} (${st.n}곳)`;
  const best = st.sorted[0], worst = st.sorted[st.sorted.length - 1];
  return `## ${ind.label} 비교 — ${sc.label}, ${y}년\n\n${lead}\n- 가장 양호: ${best?.name} ${showVal(best?.value, ind.unit)} / 가장 불리: ${worst?.name} ${showVal(worst?.value, ind.unit)}\n\n` +
    table(["순위", "자치단체", "값", "평균 대비"], rows) + (ind.unit !== "%" ? `\n\n- ${UNIT_NOTE}` : "") + src([ind.code]);
}

// ---------------------------------------------------------------- 4. 세출예산(분야별·재원별)
export async function expenditureBudget(client, { region = "경남", year }) {
  const reg = resolveRegion(region);
  const y = year || (await latestYear(client, "BEDDH", reg.apiParams, reg.match));
  if (!y) return `${reg.label}의 분야별 세출예산(BEDDH)을 최근 5년에서 찾지 못했습니다.`;
  const cur = (await fetchYear(client, "BEDDH", y, reg.apiParams)).filter(reg.match);
  const prev = (await fetchYear(client, "BEDDH", y - 1, reg.apiParams).catch(() => [])).filter(reg.match);
  const byFld = (rows) => { const m = new Map(); for (const r of rows) { const k = r.fld_nm || r.fld_cd; m.set(k, (m.get(k) || 0) + (num(r.bfae_totl_amt) || 0)); } return m; };
  const c = byFld(cur), p = byFld(prev);
  const total = [...c.values()].reduce((a, b) => a + b, 0);
  const ptotal = [...p.values()].reduce((a, b) => a + b, 0);
  const rows = [...c.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => {
    const pv = p.get(k);
    return [k, fmt(v), pct(rate(v, total)), fmt(pv), signed(v - pv), pct(rate(v - pv, pv))];
  });
  rows.push(["**합계**", fmt(total), "100%", fmt(ptotal), signed(total - ptotal), pct(rate(total - ptotal, ptotal))]);
  const movers = [...c.entries()].filter(([k]) => p.has(k)).map(([k, v]) => [k, rate(v - p.get(k), p.get(k))]).filter(([, r]) => Number.isFinite(r)).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 3);

  // 재원별
  let fundMd = "", fundLead = "";
  try {
    const g = (await fetchYear(client, "GJSCS", y, reg.apiParams)).filter(reg.match);
    if (g.length) {
      const sum = (f) => g.reduce((a, r) => a + (num(r[f]) || 0), 0);
      const parts = [
        ["국비(국고보조금+지특+기금보조)", sum("gsa_amt") + sum("zon_dvlp_spc_acnt_sbat_amt") + sum("fnd_sbat_amt")],
        ["특별교부세·소방안전교부세·특별교부금", sum("spc_grsb_txam_amt") + sum("ftg_safe_grsb_txam_amt") + sum("spc_grsb_amt")],
        ["지방소멸대응기금", sum("lcl_dspr_cntrm_fnd_amt")],
        ["시도비", sum("capep")],
        ["시군구비", sum("sggep")],
        ["지방채", sum("lgfd_amt")],
        ["민자", sum("pvcp_amt")],
        ["기타", sum("etc_amt")],
      ];
      const gt = parts.reduce((a, [, v]) => a + v, 0);
      fundMd = `\n\n### 재원별 구성 (${y}년)\n\n` + table(["재원", "금액", "비중"], parts.filter(([, v]) => v).map(([k, v]) => [k, fmt(v), pct(rate(v, gt))]));
      const own = reg.local ? sum("sggep") : sum("capep");
      fundLead = `- 국비 의존: 국비 계 ${pct(rate(parts[0][1], gt))}, 자체 부담(${reg.local ? "시군구비" : "시도비"}) ${pct(rate(own, gt))} — 국비 사업의 지방비 매칭 부담 점검 대상`;
      // 분야별 국비 비중 상위
      const fld = new Map();
      for (const r of g) { const k = r.fld_nm || "-"; const o = fld.get(k) || { nat: 0, all: 0 }; const nat = (num(r.gsa_amt) || 0) + (num(r.zon_dvlp_spc_acnt_sbat_amt) || 0) + (num(r.fnd_sbat_amt) || 0); o.nat += nat; o.all += ["gsa_amt", "zon_dvlp_spc_acnt_sbat_amt", "fnd_sbat_amt", "spc_grsb_txam_amt", "ftg_safe_grsb_txam_amt", "capep", "spc_grsb_amt", "sggep", "lgfd_amt", "pvcp_amt", "etc_amt", "lcl_dspr_cntrm_fnd_amt"].reduce((a, f) => a + (num(r[f]) || 0), 0); fld.set(k, o); }
      const top = [...fld.entries()].filter(([, o]) => o.all).sort((a, b) => b[1].nat / b[1].all - a[1].nat / a[1].all).slice(0, 5);
      fundMd += `\n\n국비 비중이 높은 분야: ${top.map(([k, o]) => `${k} ${pct(rate(o.nat, o.all))}`).join(", ")}`;
    }
  } catch { /* 재원별 자료 없음 */ }

  return `## ${reg.label} ${y}년 세출예산 분석\n\n**핵심**\n- 세출예산 총계 ${fmt(total)} (전년 대비 ${signed(total - ptotal)}, ${pct(rate(total - ptotal, ptotal))})\n` +
    (movers.length ? `- 증감 폭 큰 분야: ${movers.map(([k, r]) => `${k} ${r > 0 ? "+" : ""}${r.toFixed(1)}%`).join(", ")}\n` : "") + (fundLead ? fundLead + "\n" : "") +
    `\n### 분야별 세출예산\n\n` + table(["분야", `${y}년`, "비중", `${y - 1}년`, "증감", "증감률"], rows) + fundMd + `\n\n- ${UNIT_NOTE}` + src(["BEDDH", "GJSCS"]);
}

// ---------------------------------------------------------------- 5. 세입 구조
export async function revenueStructure(client, { region = "경남", year }) {
  const reg = resolveRegion(region);
  const out = [];
  const codes = ["ARBGT", "FIACRV", "JFIED", "EJAEE"];
  const yb = year || (await latestYear(client, "ARBGT", reg.apiParams, reg.match));
  if (yb) {
    const r = (await fetchYear(client, "ARBGT", yb, reg.apiParams)).find(reg.match);
    if (r) {
      const t = num(r.pfa_amt1);
      out.push(`### 회계별 세입예산 (${yb}년)\n\n` + table(["회계", "금액", "비중"], [["세입 총계", fmt(t), "100%"], ...["pfa_amt2", "pfa_amt3", "pfa_amt4", "pfa_amt5"].map((f) => [fieldLabel("ARBGT", f), fmt(num(r[f])), pct(rate(num(r[f]), t))])]));
    }
  }
  const ys = await latestYear(client, "FIACRV", reg.apiParams, reg.match, year || currentYear());
  if (ys) {
    const rows = (await fetchYear(client, "FIACRV", ys, reg.apiParams)).filter(reg.match);
    const lv = Math.min(...rows.map((r) => num(r.lvl_no)).filter(Number.isFinite));
    const top = rows.filter((r) => !Number.isFinite(lv) || num(r.lvl_no) === lv);
    const t = top.reduce((a, r) => a + (num(r.tott_sum_amt) || 0), 0);
    out.push(`### 재원별 세입결산 (${ys}년, 총계 기준)\n\n` + table(["재원(세목)", "총계", "비중", "일반회계"], top.sort((a, b) => num(b.tott_sum_amt) - num(a.tott_sum_amt)).map((r) => [r.armk_nm, fmt(num(r.tott_sum_amt)), pct(rate(num(r.tott_sum_amt), t)), fmt(num(r.gen_acnt_tott_amt))])));
  }
  const ind = [];
  for (const key of ["재정자립도", "재정자주도"]) {
    const I = INDICATORS[key];
    const y = year || (await latestYear(client, I.code, reg.apiParams, reg.match));
    if (!y) continue;
    const r = (await fetchYear(client, I.code, y, reg.apiParams)).find(reg.match);
    if (r) ind.push(`- ${I.label} ${y}년: ${pct(indValue({ ...I }, r), 2)}${num(r.rate1) && num(r.rate2) ? ` (개편전 ${pct(num(r.rate1), 2)})` : ""}`);
  }
  return `## ${reg.label} 세입 구조\n\n**핵심**\n${ind.join("\n") || "- 재정자립도·자주도 자료 없음"}\n- 지방세·세외수입(자체재원) 대비 교부세·보조금(이전재원) 비중으로 재정 의존도를 판단합니다.\n\n${out.join("\n\n") || "_(세입 자료 없음)_"}\n\n- ${UNIT_NOTE}` + src(codes);
}

// ---------------------------------------------------------------- 6~7. 세부사업 집행(QWGJK)
const FIELD_CANDIDATES = {
  name: ["dbiz_nm", "detl_biz_nm", "dtl_biz_nm", "dtl_bsns_nm", "sbiz_nm", "biz_nm", "bsns_nm"],
  policy: ["pbiz_nm", "pol_biz_nm", "plcy_biz_nm", "unit_biz_nm", "ubiz_nm"],
  dept: ["dept_nm", "rspns_dept_nm", "org_nm", "bdg_org_nm", "instt_nm", "exe_dept_nm"],
  field: ["fld_nm"],
  sector: ["sect_nm"],
  budget: ["bdg_cash_amt", "bdg_crnt_amt", "cpl_amt"],
  spend: ["ep_amt", "epd_amt", "expd_amt", "exe_amt", "exc_amt", "excut_amt", "ex_amt", "pay_amt", "spnd_amt", "dsbr_amt", "ane_amt"],
  date: ["exe_ymd", "excut_ymd", "bas_ymd", "base_ymd", "std_ymd", "crtr_ymd", "ymd", "base_dt"],
};

export function resolveFields(rows, overrides = {}) {
  const keys = rows.length ? Object.keys(rows[0]) : [];
  const pick = (cands, test) => cands.find((c) => keys.includes(c)) || (test ? keys.find(test) : undefined);
  const f = {
    name: overrides.name_field || pick(FIELD_CANDIDATES.name, (k) => /(dbiz|dtl|detl|sbiz|biz|bsns).*nm$/.test(k) && !/pbiz|pol|unit/.test(k)),
    policy: pick(FIELD_CANDIDATES.policy),
    dept: overrides.dept_field || pick(FIELD_CANDIDATES.dept, (k) => /(dept|org).*nm$/.test(k)),
    field: pick(FIELD_CANDIDATES.field),
    sector: pick(FIELD_CANDIDATES.sector),
    budget: overrides.budget_field || pick(FIELD_CANDIDATES.budget),
    spend: overrides.spend_field || pick(FIELD_CANDIDATES.spend, (k) => /(ep|exp|exe|exc|pay|spnd|dsbr)[a-z_]*amt/.test(k) && !/bdg|cpl/.test(k)),
    date: pick(FIELD_CANDIDATES.date, (k) => /ymd$|_dt$/.test(k) && k !== "rgstr_dt"),
  };
  f.missing = ["name", "budget", "spend"].filter((k) => !f[k]);
  f.keys = keys;
  return f;
}

async function executionRows(client, reg, year) {
  const params = { ...reg.apiParams, laf_hg_nm: reg.local ? reg.label : `${reg.wa}본청` };
  let rows = (await fetchYear(client, "QWGJK", year, params, { maxRows: 80000 })).filter(reg.match);
  if (!rows.length) rows = (await fetchYear(client, "QWGJK", year, reg.apiParams, { maxRows: 120000 })).filter(reg.match);
  return rows;
}

function aggregateProjects(rows, F) {
  // 일별 누적 스냅숏이면 가장 최근 기준일만 쓴다
  let asOf = "";
  if (F.date) {
    asOf = rows.reduce((m, r) => (String(r[F.date] || "") > m ? String(r[F.date]) : m), "");
    rows = rows.filter((r) => String(r[F.date] || "") === asOf);
  }
  const m = new Map();
  for (const r of rows) {
    const k = [r[F.dept] || "", r[F.policy] || "", r[F.name] || ""].join("|");
    const o = m.get(k) || { name: r[F.name], dept: r[F.dept], policy: r[F.policy], field: r[F.field], sector: r[F.sector], budget: 0, spend: 0 };
    o.budget += num(r[F.budget]) || 0;
    o.spend += num(r[F.spend]) || 0;
    m.set(k, o);
  }
  const list = [...m.values()].map((o) => ({ ...o, rate: rate(o.spend, o.budget), unspent: o.budget - o.spend }));
  return { list, asOf };
}

const won = (n) => (Number.isFinite(n) ? fmt(n / 1e6) : "-"); // 원 → 백만원

function fieldHelp(F) {
  return `세부사업별 세출현황(QWGJK)에서 필요한 칸을 찾지 못했습니다(${F.missing.join(", ")}). 응답 칸: ${F.keys.join(", ")}\n→ inspect_dataset(code="QWGJK")로 칸 뜻을 확인한 뒤 name_field·budget_field·spend_field를 지정해 다시 호출하세요.`;
}

export async function executionStatus(client, { region = "경남", year, threshold = 50, min_budget_million = 100, keyword, group_by = "분야", limit = 30, ...ov }) {
  const reg = resolveRegion(region);
  const y = year || currentYear();
  const raw = await executionRows(client, reg, y);
  if (!raw.length) return `${reg.label} ${y}년 세부사업별 세출현황(QWGJK)이 없습니다. 연도·지역을 확인하세요.`;
  const F = resolveFields(raw, ov);
  if (F.missing.length) return fieldHelp(F);
  let { list, asOf } = aggregateProjects(raw, F);
  if (keyword) list = list.filter((p) => [p.name, p.policy, p.dept, p.field].some((x) => String(x || "").includes(keyword)));
  const tb = list.reduce((a, p) => a + p.budget, 0), ts = list.reduce((a, p) => a + p.spend, 0);
  const minB = min_budget_million * 1e6;
  const low = list.filter((p) => p.budget >= minB && p.rate < threshold).sort((a, b) => b.unspent - a.unspent);
  const zero = list.filter((p) => p.budget >= minB && p.spend === 0);

  // 그룹별
  const gk = group_by === "부서" ? "dept" : group_by === "부문" ? "sector" : "field";
  const g = new Map();
  for (const p of list) { const k = p[gk] || "-"; const o = g.get(k) || { b: 0, s: 0, n: 0 }; o.b += p.budget; o.s += p.spend; o.n++; g.set(k, o); }
  const grows = [...g.entries()].sort((a, b) => b[1].b - a[1].b).map(([k, o]) => [k, o.n, won(o.b), won(o.s), pct(rate(o.s, o.b)), won(o.b - o.s)]);

  const asOfTxt = asOf ? `기준일 ${asOf}` : `${y}년`;
  const month = asOf ? Number(String(asOf).replace(/-/g, "").slice(4, 6)) : null;
  const expected = month ? `- 참고: ${month}월 기준 경과율은 약 ${Math.round((month / 12) * 100)}%입니다. 집행률이 이보다 크게 낮은 사업은 연말 불용·이월 가능성이 큽니다.\n` : "";
  return `## ${reg.label} 세부사업 집행 현황 (${asOfTxt}${keyword ? `, '${keyword}'` : ""})\n\n**핵심**\n- 세부사업 ${fmt(list.length)}개, 예산현액 ${won(tb)}백만원, 지출 ${won(ts)}백만원, **집행률 ${pct(rate(ts, tb))}**\n- 집행률 ${threshold}% 미만 사업(예산 ${fmt(min_budget_million)}백만원 이상): **${low.length}개**, 미집행 잔액 ${won(low.reduce((a, p) => a + p.unspent, 0))}백만원\n- 지출 0원 사업: ${zero.length}개\n${expected}` +
    `\n### ${group_by}별 집행률\n\n` + table([group_by, "사업 수", "예산현액(백만원)", "지출(백만원)", "집행률", "잔액(백만원)"], grows.slice(0, 25)) +
    `\n\n### 집행률 저조 사업 (잔액 큰 순, 상위 ${Math.min(limit, low.length)}개)\n\n` +
    table(["세부사업", "부서", "분야", "예산현액(백만원)", "지출(백만원)", "집행률", "잔액(백만원)"], low.slice(0, limit).map((p) => [p.name, p.dept || "-", p.field || "-", won(p.budget), won(p.spend), pct(p.rate), won(p.unspent)])) +
    `\n\n- 예산현액은 최종예산에 전년도 이월액 등을 더한 금액입니다. 원 단위 원자료를 백만원으로 환산했습니다.\n- 사용한 칸: 사업명 ${F.name}, 예산 ${F.budget}, 지출 ${F.spend}${F.date ? `, 기준일 ${F.date}` : ""}` + src(["QWGJK"]);
}

export async function repeatedUnderspend(client, { region = "경남", years, threshold = 70, min_years = 2, min_budget_million = 100, include_current = false, limit = 40, ...ov }) {
  const reg = resolveRegion(region);
  const cy = currentYear();
  const ys = (years && years.length ? years : [cy - 3, cy - 2, cy - 1]).concat(include_current ? [cy] : []).sort();
  const minB = min_budget_million * 1e6;
  const hist = new Map(); // 사업키 → {name, dept, per: {y: {budget, spend, rate}}}
  const yearTot = [];
  let F;
  for (const y of ys) {
    const raw = await executionRows(client, reg, y).catch(() => []);
    if (!raw.length) { yearTot.push([y, "-", "-", "-", "자료 없음"]); continue; }
    F = resolveFields(raw, ov);
    if (F.missing.length) return fieldHelp(F);
    const { list } = aggregateProjects(raw, F);
    const tb = list.reduce((a, p) => a + p.budget, 0), ts = list.reduce((a, p) => a + p.spend, 0);
    yearTot.push([y, fmt(list.length), won(tb), pct(rate(ts, tb)), won(tb - ts)]);
    for (const p of list) {
      const k = clean(p.name) + "|" + clean(p.dept);
      const o = hist.get(k) || { name: p.name, dept: p.dept, field: p.field, per: {} };
      o.per[y] = p;
      hist.set(k, o);
    }
  }
  const flagged = [];
  for (const o of hist.values()) {
    const bad = ys.filter((y) => o.per[y] && o.per[y].budget >= minB && o.per[y].rate < threshold);
    if (bad.length >= min_years) {
      const unspent = bad.reduce((a, y) => a + o.per[y].unspent, 0);
      flagged.push({ ...o, bad, unspent });
    }
  }
  flagged.sort((a, b) => b.bad.length - a.bad.length || b.unspent - a.unspent);
  const rows = flagged.slice(0, limit).map((o) => [o.name, o.dept || "-", ...ys.map((y) => (o.per[y] ? `${pct(o.per[y].rate, 0)} (${won(o.per[y].budget)})` : "-")), `${o.bad.length}회`, won(o.unspent)]);
  return `## ${reg.label} 반복 집행부진 사업 (${ys[0]}~${ys[ys.length - 1]})\n\n**핵심**\n- 집행률 ${threshold}% 미만(예산 ${fmt(min_budget_million)}백만원 이상)이 ${min_years}개 연도 이상 반복된 사업: **${flagged.length}개**, 해당 연도 미집행 합계 ${won(flagged.reduce((a, o) => a + o.unspent, 0))}백만원\n- 반복 부진은 과다편성·사업계획 부실 신호입니다. 차기 예산 심사에서 감액 또는 조건부 승인(집행계획 제출) 검토 대상입니다.\n- 지난 연도 값은 연말(12/31) 기준이며, 미집행 잔액은 불용액과 다음 연도 이월액을 합친 금액입니다.\n\n### 연도별 전체 집행률\n\n` +
    table(["연도", "세부사업 수", "예산현액(백만원)", "집행률", "미집행(백만원)"], yearTot) +
    `\n\n### 반복 부진 사업 (부진 횟수·잔액 순)\n\n` + table(["세부사업", "부서", ...ys.map((y) => `${y} 집행률(예산)`), "부진", "미집행 합계(백만원)"], rows) +
    `\n\n- 사업명과 부서가 같으면 같은 사업으로 묶었습니다. 사업명이 바뀐 사업은 따로 잡힙니다. 금액은 백만원.` + src(["QWGJK"]);
}

// ---------------------------------------------------------------- 8. 결산
export async function settlementSummary(client, { region = "경남", from_year, to_year }) {
  const reg = resolveRegion(region);
  const scope = peerScope(reg);
  const last = to_year || (await latestYear(client, "AUYPL", reg.apiParams, reg.match)) || currentYear() - 1;
  const first = from_year || last - 4;
  const ind = { key: "잉여금비율", ...INDICATORS.잉여금비율 };
  const rows = [];
  const flags = [];
  for (let y = first; y <= last; y++) {
    const map = await indicatorMap(client, ind, y).catch(() => new Map());
    const me = findEntity(map, reg);
    if (!me) { rows.push([y, "-", "-", "-", "-", "-"]); continue; }
    const st = groupStats([...map.values()].filter((e) => scope.match(e.row)), ind);
    rows.push([y, fmt(num(me.row.stl_amt1)), fmt(num(me.row.stl_amt2)), fmt(num(me.row.stl_amt3)), pct(me.value, 2), pct(st.avg, 2)]);
    if (me.value > st.avg && y === last) flags.push(`${y}년 결산상잉여금 비율 ${pct(me.value, 2)}로 ${scope.label} 평균(${pct(st.avg, 2)})보다 높음 — 세입 과소추계 또는 세출 과다편성(불용) 점검`);
  }
  // 분야별 예산 대비 결산
  let gap = "";
  try {
    const bud = (await fetchYear(client, "BEDDH", last, reg.apiParams)).filter(reg.match);
    const stl = (await fetchYear(client, "GGNSE", last, reg.apiParams)).filter(reg.match);
    if (bud.length && stl.length) {
      const b = new Map(), s = new Map();
      for (const r of bud) b.set(r.fld_nm, (b.get(r.fld_nm) || 0) + (num(r.bfae_totl_amt) || 0));
      for (const r of stl) s.set(r.fld_nm, (s.get(r.fld_nm) || 0) + ["pol_bizct", "fin_acv_amt", "padm_oper_exps"].reduce((a, f) => a + (num(r[f]) || 0), 0));
      const tb = [...b.values()].reduce((a, v) => a + v, 0), ts = [...s.values()].reduce((a, v) => a + v, 0);
      const overall = ts / tb;
      if (overall > 0.4 && overall < 1.6) {
        const gr = [...b.entries()].map(([k, v]) => [k, fmt(v), fmt(s.get(k)), pct(rate(s.get(k), v))]).sort((x, y) => parseFloat(x[3]) - parseFloat(y[3]));
        gap = `\n\n### 분야별 예산 대비 결산 (${last}년)\n\n` + table(["분야", "세출예산(BEDDH)", "세출결산(GGNSE)", "결산/예산"], gr) + "\n\n- 결산/예산 비율이 낮은 분야일수록 불용·이월이 많았다는 뜻입니다. 두 자료의 기준(당초·최종예산)이 다를 수 있어 방향성 판단용입니다.";
      } else gap = `\n\n- 분야별 예산(BEDDH)과 결산(GGNSE)의 금액 단위가 달라 보여(비율 ${overall.toFixed(2)}) 비교를 생략했습니다.`;
    }
  } catch { /* 생략 */ }
  return `## ${reg.label} 결산 요약 (${first}~${last})\n\n**점검 포인트**\n${flags.map((f) => `- ${f}`).join("\n") || "- 결산상잉여금 비율이 비교군 평균 이하입니다."}\n\n### 세입·세출 결산과 결산상잉여금\n\n` +
    table(["연도", "세입결산", "세출결산", "결산상잉여금", "잉여금 비율", `${scope.label} 평균`], rows) +
    "\n\n- 결산상잉여금에는 다음 연도 이월액과 보조금 반환금이 들어 있습니다. 순세계잉여금은 이를 뺀 금액이므로 결산서로 확인하세요." + gap + `\n\n- ${UNIT_NOTE}` + src(["AUYPL", "BEDDH", "GGNSE"]);
}

// ---------------------------------------------------------------- 9. 채무·부채
export async function debtReport(client, { region = "경남", from_year, to_year }) {
  const reg = resolveRegion(region);
  const scope = peerScope(reg);
  const last = to_year || (await latestYear(client, "HEDFC", reg.apiParams, reg.match)) || currentYear();
  const first = from_year || last - 4;
  const ind = { key: "채무비율", ...INDICATORS.채무비율 };
  const rows = [];
  let firstV = NaN, lastV = NaN, lastAmt = NaN, firstAmt = NaN;
  for (let y = first; y <= last; y++) {
    const map = await indicatorMap(client, ind, y).catch(() => new Map());
    const me = findEntity(map, reg);
    if (!me) continue;
    const st = groupStats([...map.values()].filter((e) => scope.match(e.row)), ind);
    const amt = num(me.row.pfa_amt1);
    rows.push([y, fmt(amt), fmt(num(me.row.pfa_amt2)), pct(me.value, 2), pct(st.avg, 2), `${st.sorted.findIndex((e) => e.key === me.key) + 1}/${st.n}`]);
    if (!Number.isFinite(firstV)) { firstV = me.value; firstAmt = amt; }
    lastV = me.value; lastAmt = amt;
  }
  const extra = [];
  const one = async (code, title, fmtRow) => {
    try {
      const y = await latestYear(client, code, reg.apiParams, reg.match, last);
      if (!y) return;
      const rs = (await fetchYear(client, code, y, reg.apiParams)).filter(reg.match);
      if (rs.length) extra.push(`### ${title} (${y}년)\n\n${fmtRow(rs)}`);
    } catch { /* 생략 */ }
  };
  await one("ACCAM", "회계별 지방채 잔액", (rs) => table(["회계", "잔액"], ["lgfd_ramt_amt1", "lgfd_ramt_amt2", "lgfd_ramt_amt3", "lgfd_ramt_amt4"].map((f) => [fieldLabel("ACCAM", f), fmt(rs.reduce((a, r) => a + (num(r[f]) || 0), 0))])));
  await one("ACCBI", "자산 대비 부채", (rs) => table(["부채", "자산", "부채비율"], rs.map((r) => [fmt(num(r.lat_amt)), fmt(num(r.ast_amt)), pct(num(r.laf_lat_rt), 2)])));
  await one("KAABBD", "통합부채(자치단체·공사공단·출자출연기관)", (rs) => table(["구분", "금액"], ["smy_cntt_amt", "smy_cntt_amt2", "smy_cntt_amt3", "smy_cntt_amt4", "smy_cntt_amt5"].map((f) => [fieldLabel("KAABBD", f), fmt(num(rs[0][f]))])));
  await one("JEDHI", "지방공기업 부채", (rs) => table(["부채", "자산", "부채비율"], rs.map((r) => [fmt(num(r.pfa_amt1)), fmt(num(r.pfa_amt2)), pct(num(r.rate), 2)])));
  await one("FBHFE", "민자사업(BTL·BTO) 재정부담", (rs) => table(["재정부담 계", "BTL 임대료·운영비", "BTO 재정지원금"], rs.map((r) => [fmt(num(r.tot_pfa_amt)), fmt(num(r.pfa_amt1)), fmt(num(r.pfa_amt2))])));
  const trend = Number.isFinite(firstV) ? `- 예산 대비 채무비율 ${pct(firstV, 2)} → ${pct(lastV, 2)} (${signed(lastV - firstV, "%")}), 채무잔액 ${fmt(firstAmt)} → ${fmt(lastAmt)} (${pct(rate(lastAmt - firstAmt, firstAmt))})` : "- 채무비율 자료 없음";
  return `## ${reg.label} 채무·부채 보고 (${first}~${last})\n\n**핵심**\n${trend}\n- 채무비율 25% 이상은 행정안전부 재정위기 '주의' 기준입니다. 민자사업 재정부담·공기업 부채 등 숨은 부채도 함께 봅니다.\n\n### 예산 대비 채무비율 추이 (비교군: ${scope.label})\n\n` +
    table(["연도", "채무잔액", "최종예산", "채무비율", "비교군 평균", "순위(낮을수록 1위)"], rows) + "\n\n" + extra.join("\n\n") + `\n\n- ${UNIT_NOTE}` + src(["HEDFC", "ACCAM", "ACCBI", "KAABBD", "JEDHI", "FBHFE"]);
}

// ---------------------------------------------------------------- 10. 기금
export async function fundReport(client, { region = "경남", year, from_year, low_use_rate = 10 }) {
  const reg = resolveRegion(region);
  const y = year || (await latestYear(client, "DJAIH", reg.apiParams, reg.match));
  if (!y) return `${reg.label} 기금 자료(DJAIH)를 최근 5년에서 찾지 못했습니다.`;
  const rows = (await fetchYear(client, "DJAIH", y, reg.apiParams)).filter(reg.match);
  const skip = new Set([...Object.keys(COMMON_FIELDS), ...Object.keys(DATASETS.DJAIH.fields)]);
  const nameF = rows.length ? Object.keys(rows[0]).find((k) => !skip.has(k) && /nm$/.test(k)) : null;
  const funds = rows.map((r) => {
    const prev = num(r.pfa_amt1), raise = num(r.pfa_amt3), use = num(r.pfa_amt4), now = num(r.pfa_amt5);
    return { name: nameF ? r[nameF] : "(기금 합계)", prev, raise, use, now, useRate: rate(use, (prev || 0) + (raise || 0)) };
  });
  const sum = (k) => funds.reduce((a, f) => a + (Number.isFinite(f[k]) ? f[k] : 0), 0);
  const low = funds.filter((f) => f.now > 0 && f.useRate < low_use_rate);
  const trendRows = [];
  for (let yy = from_year || y - 4; yy <= y; yy++) {
    const rs = (await fetchYear(client, "DJAIH", yy, reg.apiParams).catch(() => [])).filter(reg.match);
    if (!rs.length) continue;
    const s = (f) => rs.reduce((a, r) => a + (num(r[f]) || 0), 0);
    trendRows.push([yy, fmt(s("pfa_amt3")), fmt(s("pfa_amt4")), fmt(s("pfa_amt5")), pct(rate(s("pfa_amt4"), s("pfa_amt1") + s("pfa_amt3")))]);
  }
  return `## ${reg.label} 기금 운용 점검 (${y}년)\n\n**핵심**\n- 기금 ${funds.length}개, 연말 현재액 합계 ${fmt(sum("now"))} (전년말 ${fmt(sum("prev"))}, ${signed(sum("now") - sum("prev"))})\n- 조성 ${fmt(sum("raise"))}, 사용 ${fmt(sum("use"))} → 가용재원 대비 사용률 ${pct(rate(sum("use"), sum("prev") + sum("raise")))}\n- 사용률 ${low_use_rate}% 미만 기금: **${low.length}개** — 목적사업 없이 쌓아두는 기금은 통폐합·일반회계 전입 검토 대상\n\n` +
    (nameF ? `### 기금별 현황\n\n` + table(["기금", "전년말 현재액", "조성", "사용", "연말 현재액", "사용률"], funds.sort((a, b) => b.now - a.now).map((f) => [f.name + (f.useRate < low_use_rate && f.now > 0 ? " ⚠" : ""), fmt(f.prev), fmt(f.raise), fmt(f.use), fmt(f.now), pct(f.useRate)])) + "\n\n" : "") +
    `### 연도별 추이\n\n` + table(["연도", "조성", "사용", "연말 현재액", "사용률"], trendRows) + `\n\n- 사용률 = 사용액 ÷ (전년말 현재액 + 조성액).\n- ${UNIT_NOTE}` + src(["DJAIH"]);
}

// ---------------------------------------------------------------- 11. 종합 재정감시 보고서
export async function budgetWatchReport(client, { region = "경남", year, include_execution = true, execution_threshold = 50 }) {
  const reg = resolveRegion(region);
  const parts = [], flags = [];
  const safe = async (title, fn) => { try { return await fn(); } catch (e) { return `### ${title}\n\n_조회 실패: ${e.message}_`; } };
  const prof = await profileCore(client, { region, year }).catch((e) => ({ md: `_재정지표 조회 실패: ${e.message}_`, flags: [] }));
  flags.push(...prof.flags);
  parts.push(prof.md);
  const strip = (md) => md.replace(/\n\n---\n> 출처[\s\S]*$/, "").replace(/^## /m, "### ");
  const pullFlags = (md) => { const m = md.match(/\*\*(핵심|점검 포인트)\*\*\n([\s\S]*?)\n\n/); if (m) flags.push(...m[2].split("\n").map((l) => l.replace(/^- /, "")).filter((l) => /높음|미만|⚠|저조|\(\+/.test(l)).slice(0, 2)); return md; };
  parts.push(strip(pullFlags(await safe("결산", () => settlementSummary(client, { region })))));
  parts.push(strip(pullFlags(await safe("채무", () => debtReport(client, { region })))));
  parts.push(strip(pullFlags(await safe("기금", () => fundReport(client, { region })))));
  if (include_execution) parts.push(strip(pullFlags(await safe("집행", () => executionStatus(client, { region, threshold: execution_threshold, limit: 15 })))));
  return `# ${reg.label} 재정감시 종합 보고 (${todayKST()})\n\n## 결론: 주요 점검 포인트\n${flags.length ? flags.map((f, i) => `${i + 1}. ${f}`).join("\n") : "- 비교군 대비 두드러진 위험 신호는 없습니다. 개별 사업 단위 점검을 권합니다."}\n\n## 대안 검토 방향\n- 반복 불용·집행부진 사업: 차기 예산 감액 또는 조건부 승인(분기별 집행계획 제출)\n- 잉여금 과다: 세입 추계 정확도 제고, 추경 편성 시 우선 반영 요구\n- 기금 쌓아두기: 기금 존치 평가 결과 확인, 통폐합 또는 일반회계 전입 조례 개정 검토\n- 채무·숨은 부채: 중기지방재정계획상 상환계획과 정합성 질의\n\n` +
    parts.join("\n\n") + src(["JFIED", "EJAEE", "HEDFC", "HFJGE", "ACCBI", "AUYPL", "DJAIH", "QWGJK"]);
}

// ---------------------------------------------------------------- 12~15. 자료 탐색·점검
export function listDatasets(_client, { category } = {}) {
  const groups = {};
  for (const [code, d] of Object.entries(DATASETS)) {
    if (category && !d.cat.includes(category)) continue;
    (groups[d.cat] ||= []).push(`- **${code}** ${d.name}${Object.keys(d.fields).length ? ` — 칸: ${Object.entries(d.fields).slice(0, 6).map(([k, v]) => `${k}(${v})`).join(", ")}` : ""}${d.note ? ` · ${d.note}` : ""}`);
  }
  const ind = Object.entries(INDICATORS).map(([k, v]) => `${k}(${v.code})`).join(", ");
  return `## 지방재정365 자료코드 목록\n\n${Object.entries(groups).map(([c, l]) => `### ${c}\n${l.join("\n")}`).join("\n\n")}\n\n### 비교·시계열에 쓸 수 있는 지표 이름\n${ind}\n\n- 공통 칸: fyr(회계연도), wa_laf_hg_nm(시도명), laf_cd(자치단체코드), laf_hg_nm(자치단체명). 지방재정365에는 이 밖에도 100여 개 자료가 있으며, 코드를 알면 query_dataset으로 바로 부를 수 있습니다.`;
}

export async function inspectDataset(client, { code, year, region = "경남" }) {
  const reg = region ? resolveRegion(region) : null;
  const y = year || currentYear();
  let res = await client.call(code, { fyr: y, ...(reg?.apiParams || {}) }, { pSize: 20 });
  let usedY = y;
  if (!res.rows.length) { res = await client.call(code, { fyr: y - 1, ...(reg?.apiParams || {}) }, { pSize: 20 }); usedY = y - 1; }
  if (!res.rows.length) return `${code}: ${y - 1}~${y}년 자료가 없습니다. 연도(year)를 바꿔 보세요.`;
  const keys = Object.keys(res.rows[0]);
  const sample = res.rows.slice(0, 5);
  return `## ${code} ${DATASETS[code]?.name || ""} 구조 (${usedY}년, 전체 ${fmt(res.total)}건)\n\n### 칸 목록\n` + table(["칸 이름", "뜻(알려진 경우)", "예시 값"], keys.map((k) => [k, fieldLabel(code, k), String(sample[0][k] ?? "").slice(0, 40)])) +
    `\n\n### 예시 ${sample.length}행\n\n` + table(keys.slice(0, 10), sample.map((r) => keys.slice(0, 10).map((k) => String(r[k] ?? "").slice(0, 30))));
}

export async function queryDataset(client, { code, year, region, scope, params = {}, keyword, fields, sort_by, desc = true, limit = 50 }) {
  const y = year || currentYear();
  const reg = region ? resolveRegion(region) : null;
  const sc = !reg && scope ? resolveScope(scope) : null;
  const apiParams = { ...(reg?.apiParams || sc?.apiParams || {}), ...params };
  const { total, rows, truncated } = await client.callAll(code, { fyr: y, ...apiParams }, { maxRows: 20000 });
  let list = rows;
  if (reg) list = list.filter(reg.match);
  if (sc) list = list.filter(sc.match);
  if (keyword) list = list.filter((r) => Object.values(r).some((v) => String(v ?? "").includes(keyword)));
  if (sort_by) list = [...list].sort((a, b) => (desc ? 1 : -1) * ((num(b[sort_by]) || 0) - (num(a[sort_by]) || 0)));
  if (!list.length) return `${code} ${y}년: 조건에 맞는 자료가 없습니다(받은 행 ${fmt(rows.length)}건).`;
  const keys = fields?.length ? fields : Object.keys(list[0]).filter((k) => !["wa_laf_cd", "rgstr_dt", "rgstr_usr_id"].includes(k)).slice(0, 10);
  return `## ${code} ${DATASETS[code]?.name || ""} — ${y}년 ${reg?.label || sc?.label || "전체"}\n\n- 받은 행 ${fmt(rows.length)}건(서버 전체 ${fmt(total)}건${truncated ? ", 일부만 받음" : ""}), 조건 일치 ${fmt(list.length)}건, ${Math.min(limit, list.length)}건 표시\n\n` +
    table(keys.map((k) => (fieldLabel(code, k) !== k ? `${fieldLabel(code, k)}(${k})` : k)), list.slice(0, limit).map((r) => keys.map((k) => { const n = num(r[k]); return Number.isFinite(n) && /amt|rate|rt|num|tott|total|capep|sggep/.test(k) ? fmt(n, /rate|rt/.test(k) ? 2 : 0) : r[k]; }))) + src([code]);
}

const CHECK_CODES = ["JFIED", "EJAEE", "HEDFC", "HFJGE", "ACCBI", "AUYPL", "BEDDH", "GJSCS", "ARBGT", "FIACRV", "GGNSE", "DJAIH", "CEIGF", "HFBFE", "QWGJK"];

export async function checkConnection(client, { region = "경남", codes } = {}) {
  const reg = resolveRegion(region);
  const list = codes?.length ? codes : CHECK_CODES;
  const rows = [];
  const cy = currentYear();
  for (const code of list) {
    let line = null;
    for (const y of [cy, cy - 1, cy - 2]) {
      try {
        const res = await client.call(code, { fyr: y, ...reg.apiParams }, { pSize: code === "QWGJK" ? 5 : 300 });
        if (!res.rows.length) continue;
        const mine = res.rows.filter(reg.match).length;
        const known = Object.keys(DATASETS[code]?.fields || {});
        const keys = Object.keys(res.rows[0]);
        const miss = known.filter((k) => !keys.includes(k));
        line = [code, DATASETS[code]?.name || "", "✅ 정상", y, fmt(res.total), mine ? `${mine}행` : "이 페이지엔 없음", miss.length ? `없는 칸: ${miss.join(",")} / 실제 칸: ${keys.join(",")}` : code === "QWGJK" ? `칸: ${keys.join(",")}` : "칸 일치"];
        break;
      } catch (e) {
        line = [code, DATASETS[code]?.name || "", `❌ ${e.message.slice(0, 80)}`, y, "-", "-", ""];
        if (/ERROR-290|인증키/.test(e.message)) break;
      }
    }
    rows.push(line || [code, DATASETS[code]?.name || "", "자료 없음(최근 3년)", "-", "-", "-", ""]);
  }
  const ok = rows.filter((r) => String(r[2]).startsWith("✅")).length;
  return `## 지방재정365 연결 점검 (${reg.label} 기준)\n\n- ${list.length}개 자료 중 **${ok}개 정상**\n- 결과 표를 그대로 복사해 정책지원관 프로젝트 스레드에 붙여 주시면, 칸 이름이 다른 자료를 바로 고쳐 드립니다.\n\n` +
    table(["코드", "자료", "상태", "연도", "전체 건수", `${reg.label} 행`, "칸 점검"], rows);
}
