// 모의 응답으로 모든 도구를 실행해 본다: node test/mock.test.js
import { LofinClient, parseLofin } from "../src/api.js";
import * as T from "../src/tools.js";
import { SIDO, GYEONGNAM, resolveRegion, resolveScope } from "../src/regions.js";

const ents = [];
SIDO.forEach(([s], i) => ents.push({ wa_laf_hg_nm: s, laf_cd: String(1100000 + i * 100000), laf_hg_nm: `${s}본청` }));
GYEONGNAM.forEach((g, i) => ents.push({ wa_laf_hg_nm: "경남", laf_cd: String(4812000 + i * 1000), laf_hg_nm: `경남${g}` }));
["수원시", "고성군"].forEach((g, i) => ents.push({ wa_laf_hg_nm: i ? "강원" : "경기", laf_cd: "41" + i, laf_hg_nm: (i ? "강원" : "경기") + g }));
const rnd = (seed) => { let x = Math.sin(seed) * 10000; return x - Math.floor(x); };
const FLD = ["일반공공행정", "사회복지", "교육", "문화및관광", "환경", "농림해양수산", "국토및지역개발"];

function rowsFor(code, q) {
  const y = +q.get("fyr");
  if (y > 2026 || y < 2019) return [];
  const out = [];
  ents.forEach((e, i) => {
    const s = i * 7 + y, base = { fyr: String(y), ...e };
    switch (code) {
      case "JFIED": case "DCFCE": case "FNCST": out.push({ ...base, pfa_amt1: 1000 + i, pfa_amt2: 5000, rate1: (20 + rnd(s) * 40).toFixed(2), pfa_amt3: 900, rate2: (15 + rnd(s + 1) * 40 - (y - 2019) * 0.5).toFixed(2) }); break;
      case "EJAEE": case "FDOST": out.push({ ...base, pfa_amt1: 1, pfa_amt2: 2, pfa_amt3: 3, rate1: "50", pfa_amt4: 1, rate2: (40 + rnd(s) * 30).toFixed(2) }); break;
      case "HEDFC": out.push({ ...base, pfa_amt1: String(Math.round(100000 + rnd(s) * 900000)), pfa_amt2: "9000000", rate: (3 + rnd(s + 2) * 15 + (y - 2019)).toFixed(2) }); break;
      case "HFJGE": out.push({ ...base, pfa_amt1: 1, pfa_amt2: 1, pfa_amt3: 1, pfa_amt4: 1, rate: (-5 + rnd(s) * 8).toFixed(2) }); break;
      case "ACCBI": out.push({ ...base, lat_amt: 100, ast_amt: 5000, laf_lat_rt: (rnd(s) * 5).toFixed(2) }); break;
      case "AUYPL": out.push({ ...base, stl_amt1: 10000000, stl_amt2: 8800000, stl_amt3: Math.round(800000 + rnd(s) * 1200000) }); break;
      case "HFBFE": out.push({ ...base, pfa_amt1: 1, pfa_amt2: 2, pfa_amt3: 100, rate: (rnd(s) * 3).toFixed(2) }); break;
      case "CEIGF": out.push({ ...base, bdg_tott_amt: 1, rate: (70 + rnd(s) * 20).toFixed(2) }); break;
      case "BEDDH": FLD.forEach((f, k) => out.push({ ...base, fld_cd: String(k), fld_nm: f, bfae_totl_amt: String(Math.round((1 + k) * 100000 * (1 + (y - 2019) * 0.04 + rnd(s + k) * 0.1))), bfae_prsm_amt: "1" })); break;
      case "GGNSE": FLD.forEach((f, k) => out.push({ ...base, fld_nm: f, pol_bizct: Math.round((1 + k) * 80000), fin_acv_amt: 1000, padm_oper_exps: 5000 })); break;
      case "GJSCS": FLD.forEach((f, k) => out.push({ ...base, fld_nm: f, gsa_amt: 30000 * (k + 1), zon_dvlp_spc_acnt_sbat_amt: 2000, fnd_sbat_amt: 1000, spc_grsb_txam_amt: 0, ftg_safe_grsb_txam_amt: 0, capep: 50000, spc_grsb_amt: 0, sggep: 20000, lgfd_amt: 3000, pvcp_amt: 0, etc_amt: 1000, lcl_dspr_cntrm_fnd_amt: 500 })); break;
      case "ARBGT": out.push({ ...base, pfa_amt1: 10000, pfa_amt2: 7000, pfa_amt3: 1000, pfa_amt4: 1500, pfa_amt5: 500 }); break;
      case "FIACRV": ["지방세수입", "세외수입", "지방교부세", "보조금", "지방채"].forEach((n, k) => out.push({ ...base, armk_cd: String(k), armk_nm: n, lvl_no: "1", tott_sum_amt: (5 - k) * 1000, gen_acnt_tott_amt: (5 - k) * 800 })); out.push({ ...base, armk_nm: "취득세", lvl_no: "2", tott_sum_amt: 300 }); break;
      case "DJAIH": ["재난관리기금", "통합재정안정화기금", "농어촌진흥기금"].forEach((n, k) => out.push({ ...base, fnd_nm: n, pfa_amt1: 10000, pfa_amt2: 500, pfa_amt3: 2000, pfa_amt4: k === 1 ? 0 : 1500, pfa_amt5: 10500 })); break;
      case "ACCAM": out.push({ ...base, lgfd_ramt_amt1: 500, lgfd_ramt_amt2: 100, lgfd_ramt_amt3: 50, lgfd_ramt_amt4: 0 }); break;
      case "QWGJK":
        if (e.wa_laf_hg_nm !== "경남" || i % 3) break;
        for (let k = 0; k < 60; k++) {
          const b = Math.round(50e6 + rnd(k) * 5e9);
          const r = (k % 7 === 0 ? 0.2 : 0.4 + rnd(k + y) * 0.6) * (y === 2026 ? 0.8 : 1);
          out.push({ ...base, exe_ymd: y === 2026 ? "20261127" : `${y}1231`, fld_nm: FLD[k % 7], sect_nm: "부문" + (k % 3), dept_nm: "부서" + (k % 5), pbiz_nm: "정책" + (k % 4), dbiz_nm: "세부사업" + k, bdg_cash_amt: String(b), cpl_amt: String(b), ep_amt: String(Math.round(b * r)) });
        }
        break;
    }
  });
  return out;
}

let calls = 0;
const fakeFetch = async (url) => {
  calls++;
  const u = new URL(url);
  const code = u.pathname.split("/").pop();
  if (u.searchParams.get("Key") !== "TEST") return { ok: true, text: async () => JSON.stringify({ RESULT: { CODE: "ERROR-290", MESSAGE: "x" } }) };
  let all = rowsFor(code, u.searchParams);
  const wa = u.searchParams.get("wa_laf_hg_nm"); if (wa) all = all.filter((r) => r.wa_laf_hg_nm === wa);
  const ln = u.searchParams.get("laf_hg_nm"); if (ln) all = all.filter((r) => r.laf_hg_nm === ln);
  const pI = +u.searchParams.get("pIndex"), pS = +u.searchParams.get("pSize");
  const rows = all.slice((pI - 1) * pS, pI * pS);
  const body = rows.length ? { [code]: [{ head: [{ list_total_count: all.length }, { RESULT: { CODE: "INFO-000", MESSAGE: "정상" } }] }, { row: rows }] } : { RESULT: { CODE: "INFO-200", MESSAGE: "해당하는 데이터가 없습니다." } };
  return { ok: true, text: async () => JSON.stringify(body) };
};

const assert = (c, m) => { if (!c) { console.error("❌ " + m); process.exitCode = 1; } else console.log("✓ " + m); };
// 해석 단위 테스트
assert(parseLofin("X", JSON.stringify({ RESULT: [{ CODE: "INFO-200" }] })).rows.length === 0, "INFO-200 배열 형식");
assert(parseLofin("X", JSON.stringify({ X: [{ list_total_count: 2, RESULT: { CODE: "INFO-000" }, row: [{ a: 1 }, { a: 2 }] }] })).total === 2, "구형 응답 형식");
try { parseLofin("X", JSON.stringify({ RESULT: { CODE: "ERROR-290" } })); assert(false, "키 오류"); } catch (e) { assert(/인증키/.test(e.message), "ERROR-290 → 인증키 안내"); }
assert(resolveRegion("경상남도").label === "경남본청", "경상남도 → 경남본청");
assert(resolveRegion("창원").label === "경남창원시", "창원 → 경남창원시");
assert(resolveRegion("고성").label === "경남고성군", "고성 → 경남고성군(경남 우선)");
assert(resolveRegion("강원 고성군").label === "강원고성군", "강원 고성군");
assert(resolveScope("경남 시군").label === "경남 시군구", "경남 시군 범위");
assert(resolveRegion("김해시청").label === "경남김해시", "김해시청");

const c = new LofinClient({ apiKey: "TEST", fetchImpl: fakeFetch });
c.fetchDelay = 0;
const show = async (n, p) => { const s = await p; console.log(`\n===== ${n} (${s.length}자)\n` + s.slice(0, 1400)); if (/조회 실패|오류/.test(s)) console.log("⚠ 실패 문구 포함"); };
await show("profile", T.fiscalProfile(c, { region: "경남" }));
await show("profile 시군", T.fiscalProfile(c, { region: "김해" }));
await show("trend", T.indicatorTrend(c, { region: "경남", indicators: ["재정자립도", "채무"], from_year: 2022, to_year: 2026 }));
await show("compare", T.compareRegions(c, { indicator: "재정자립도", scope: "시도" }));
await show("compare 시군", T.compareRegions(c, { indicator: "채무비율", scope: "경남 시군", highlight: "창원" }));
await show("budget", T.expenditureBudget(c, { region: "경남" }));
await show("revenue", T.revenueStructure(c, { region: "경남" }));
await show("exec", T.executionStatus(c, { region: "경남", year: 2026 }));
await show("repeat", T.repeatedUnderspend(c, { region: "경남" }));
await show("settle", T.settlementSummary(c, { region: "경남" }));
await show("debt", T.debtReport(c, { region: "경남" }));
await show("fund", T.fundReport(c, { region: "경남" }));
await show("watch", T.budgetWatchReport(c, { region: "경남" }));
await show("list", Promise.resolve(T.listDatasets(c, {})));
await show("inspect", T.inspectDataset(c, { code: "QWGJK", region: "경남" }));
await show("query", T.queryDataset(c, { code: "HEDFC", scope: "경남 시군", sort_by: "rate", limit: 5 }));
await show("check", T.checkConnection(c, {}));
const bad = new LofinClient({ apiKey: "WRONG", fetchImpl: fakeFetch }); bad.fetchDelay = 0;
await show("bad key", T.checkConnection(bad, { codes: ["JFIED"] }));
console.log("\n총 호출", calls);
