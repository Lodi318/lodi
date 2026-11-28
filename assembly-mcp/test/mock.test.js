import { AssemblyClient, todayKST, addDays } from "../src/api.js";
import * as T from "../src/tools.js";
const today = todayKST();
const d = (n) => addDays(today, -n);
function rowsFor(code, q) {
  const N = 2500;
  switch (code) {
    case "TVBPMBILL11": return Array.from({ length: N }, (_, i) => ({ BILL_ID: "PRC_X" + i, BILL_NO: String(2223353 - i), BILL_NAME: i % 7 === 0 ? "지방재정법 일부개정법률안" : i % 5 === 0 ? "지방자치법 일부개정법률안" : "도로교통법 일부개정법률안", PROPOSER: "홍길동의원 등 10인", PROPOSER_KIND: "의원", PROPOSE_DT: d(Math.floor(i / 30)), CURR_COMMITTEE: q.get("CURR_COMMITTEE") || (i % 3 ? "행정안전위원회" : null), PASS_GUBUN: i % 4 ? "계류의안" : "처리의안", PROC_RESULT_CD: i % 4 ? null : "대안반영폐기", CMT_PROC_RESULT_CD: i % 4 ? null : "대안반영폐기", CMT_PROC_DT: i % 4 ? null : d(i % 10), PROC_DT: i % 8 ? null : d(i % 9), LINK_URL: "https://likms.assembly.go.kr/bill/billDetail.do?billId=PRC_X" + i }));
    case "nwbpacrgavhjryiph": return Array.from({ length: 300 }, (_, i) => ({ BILL_ID: "P" + i, BILL_NM: "지방세법 일부개정법률안(대안)", COMMITTEE_NM: "행정안전위원회", PROC_RESULT_CD: "원안가결", VOTE_TCNT: "250", YES_TCNT: "240", NO_TCNT: "5", BLANK_TCNT: "5", RGS_PROC_DT: d(i % 40), LINK_URL: "x" }));
    case "ncwgseseafwbuheph": case "nzbyfwhwaoanttzje": return Array.from({ length: 40 }, (_, i) => ({ CONFER_NUM: 100 + Math.floor(i / 4), TITLE: "제22대 제439회 제" + i + "차 행정안전위원회", COMM_NAME: "행정안전위원회", CONF_DATE: d(i % 20), SUB_NAME: "안건 " + i, CONF_LINK_URL: "u", PDF_LINK_URL: "p", CONF_ID: "N" + i }));
    case "ALLSCHEDULE": return Array.from({ length: 30 }, (_, i) => ({ SCH_KIND: "위원회", SCH_CN: "제439회 제" + i + "차 전체회의", SCH_DT: addDays(today, i % 20), SCH_TM: "10:00", CMIT_NM: i % 2 ? "행정안전위원회" : "교육위원회" }));
    case "nxrvzonlafugpqjuh": return [{ CMT_DIV_NM: "상임위원회", COMMITTEE_NAME: "행정안전위원회", HG_NM: "김영진", HG_NM_LIST: "이해식", LIMIT_CNT: 22, CURR_CNT: 22, HR_DEPT_CD: "9700480" }, { CMT_DIV_NM: "상임위원회", COMMITTEE_NAME: "기후에너지환경노동위원회" }];
    case "nwvrqwxyaytdsfvhu": return [{ HG_NM: "김선교", POLY_NM: "국민의힘", ORIG_NM: "경기 여주시양평군", CMITS: "행정안전위원회", MEM_TITLE: "약력\r\n줄2" }];
    case "nktulghcadyhmiqxi": return [{ HG_NM: "김기웅", POLY_NM: "국민의힘", ORIG_NM: "대구", JOB_RES_NM: "위원" }];
    case "ALLBILL": return [{ BILL_ID: "PRC_X1", BILL_NO: "2223353", BILL_NM: "지역사랑상품권 이용 활성화에 관한 법률 일부개정법률안", ERACO: "제22대" }];
    case "VCONFBILLCONFLIST": return [{ CONF_DT: "20261127", CONF_KND: "상임위원회 회의록", DOWN_URL: "u" }];
  }
  return [];
}
const fakeFetch = async (url) => {
  const u = new URL(url);
  if (u.host.startsWith("likms")) return { ok: true, text: async () => '<pre id="prntSummary" class="x">제안이유 및 주요내용\n\n  지방자치단체의 재정 부담을 &lt;완화&gt;함.</pre>' };
  const code = u.pathname.split("/").pop();
  const all = rowsFor(code, u.searchParams);
  const pI = +u.searchParams.get("pIndex"), pS = +u.searchParams.get("pSize");
  const rows = all.slice((pI - 1) * pS, pI * pS);
  const body = rows.length ? { [code]: [{ head: [{ list_total_count: all.length }, { RESULT: { CODE: "INFO-000" } }] }, { row: rows }] } : { RESULT: { CODE: "INFO-200", MESSAGE: "없음" } };
  return { ok: true, text: async () => JSON.stringify(body) };
};
const c = new AssemblyClient({ apiKey: "TEST", fetchImpl: fakeFetch });
const show = (n, s) => console.log(`\n===== ${n} (${s.length}자)\n` + s.slice(0, 900));
show("trend", await T.committeeTrend(c, { committee: "행안위", days: 7 }));
show("briefing", await T.assemblyBriefing(c, { days: 7 }));
show("local", await T.localImpactBills(c, { days: 3, max_scan: 20 }));
show("search", await T.searchBills(c, { keyword: "지방", status: "계류", limit: 3 }));
show("detail", await T.billDetail(c, { bill_no: "2223353" }));
show("cbills", await T.committeeBills(c, { committee: "환노위", status: "처리", limit: 3 }));
show("plenary", await T.plenaryResults(c, { limit: 3 }));
show("minutes", await T.searchMinutes(c, { committee: "행정안전위원회", limit: 2 }));
show("sched", await T.schedule(c, { committee: "행안위", limit: 3 }));
show("members", await T.members(c, { name: "김선교" }));
show("cinfo", await T.committeeInfo(c, { committee: "지방자치" }));
show("cinfoAll", await T.committeeInfo(c, {}));
