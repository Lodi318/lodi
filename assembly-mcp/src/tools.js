// 보고용 도구 로직. 모든 함수는 마크다운 문자열을 돌려준다.
import { SVC, CURRENT_AGE, todayKST, addDays, normDate, inRange, monthsBetween } from "./api.js";
import { resolveCommittee, LOCAL_KEYWORDS, committeeGuide } from "./committees.js";

const v = (x) => (x === null || x === undefined || String(x).trim() === "" ? "-" : String(x).trim());
const cut = (s, n) => (s && s.length > n ? s.slice(0, n) + "…" : s || "");

function sampleNotice(client) {
  return client.sampleMode
    ? "\n\n> ⚠️ 인증키 없이 실행 중입니다. 열린국회정보는 인증키가 없으면 **최대 5건 샘플**만 돌려주므로 집계가 불완전합니다. 설정에서 API 키를 입력하세요."
    : "";
}

async function liveCommitteeNames(client) {
  try {
    const { rows } = await client.callAll(SVC.COMMITTEES, {}, { maxRows: 500 });
    return [...new Set(rows.map((r) => r.COMMITTEE_NAME).filter(Boolean))];
  } catch {
    return [];
  }
}

export async function resolveCmt(client, input) {
  if (!input) return null;
  return resolveCommittee(input, await liveCommitteeNames(client));
}

function billLine(b, opts = {}) {
  const name = b.BILL_NAME || b.BILL_NM;
  const proposer = b.PROPOSER || b.PPSR_NM || b.PPSR;
  const parts = [
    `**${v(name)}**`,
    `의안번호 ${v(b.BILL_NO)}`,
    `제안 ${v(proposer)}`,
    `제안일 ${v(normDate(b.PROPOSE_DT || b.PPSL_DT))}`,
  ];
  if (opts.committee !== false) parts.push(`소관위 ${v(b.CURR_COMMITTEE || b.COMMITTEE || b.COMMITTEE_NM || b.JRCMIT_NM)}`);
  const status = b.PROC_RESULT_CD || b.PROC_RESULT || b.CMT_PROC_RESULT_CD || b.PASS_GUBUN;
  if (status) parts.push(`상태 ${v(status)}`);
  if (opts.extra) parts.push(opts.extra);
  const link = b.LINK_URL || b.DETAIL_LINK;
  return `- ${parts.join(" · ")}${link ? ` · [상세](${link})` : ""}`;
}

function localHits(text, keywords = LOCAL_KEYWORDS) {
  if (!text) return [];
  return keywords.filter((k) => text.includes(k));
}

// ---------------------------------------------------------------- 의안 검색
export async function searchBills(client, { keyword, committee, proposer, status = "전체", age = CURRENT_AGE, from, to, limit = 30 }) {
  const cmt = await resolveCmt(client, committee);
  const params = { AGE: age, BILL_NAME: keyword, CURR_COMMITTEE: cmt, PROPOSER: proposer };
  const needScan = status !== "전체" || from || to;
  const { total, rows } = needScan
    ? await client.callAll(SVC.BILLS, params, { maxRows: 5000 })
    : await client.call(SVC.BILLS, params, { pSize: Math.min(limit, 100) });
  let list = rows;
  if (status === "계류") list = list.filter((r) => r.PASS_GUBUN === "계류의안");
  if (status === "처리") list = list.filter((r) => r.PASS_GUBUN !== "계류의안");
  if (from || to) list = list.filter((r) => inRange(r.PROPOSE_DT, from || "0000-00-00", to || "9999-12-31"));
  const shown = list.slice(0, limit);
  const cond = [keyword && `의안명 '${keyword}'`, cmt && `소관위 ${cmt}`, proposer && `제안자 ${proposer}`, status !== "전체" && status, (from || to) && `제안일 ${from || ""}~${to || ""}`]
    .filter(Boolean).join(", ");
  return [
    `## 의안 검색 결과 (제${age}대${cond ? ", " + cond : ""})`,
    `- 조건 일치 ${needScan ? list.length : total}건 중 ${shown.length}건 표시 (최신 의안번호 순)`,
    "",
    ...shown.map((b) => billLine(b)),
  ].join("\n") + sampleNotice(client);
}

// ---------------------------------------------------------------- 의안 상세
export async function billDetail(client, { bill_no, bill_id, include_summary = true }) {
  let row;
  if (bill_no) row = (await client.call(SVC.BILL_DETAIL, { BILL_NO: bill_no }, { pSize: 5 })).rows[0];
  if (!row && bill_id) {
    const r = (await client.call(SVC.BILL_DETAIL, { BILL_ID: bill_id }, { pSize: 5 })).rows[0];
    row = r || (await client.call("BILLINFODETAIL", { BILL_ID: bill_id }, { pSize: 5 })).rows[0];
  }
  if (!row) return `의안을 찾지 못했습니다(의안번호 ${bill_no || "-"}, BILL_ID ${bill_id || "-"}).`;
  const id = row.BILL_ID || bill_id;
  const lines = [
    `## [${v(row.BILL_NO)}] ${v(row.BILL_NM)}`,
    `- 대수·종류: ${v(row.ERACO)} ${v(row.BILL_KND)} / 제안자: ${v(row.PPSR_NM || row.PPSR)} (${v(row.PPSR_KND || row.PPSR_KIND)})`,
    `- 제안일: ${v(row.PPSL_DT)} (제${v(row.PPSL_SESS)}회)`,
    `- 소관위: ${v(row.JRCMIT_NM)} / 회부 ${v(row.JRCMIT_CMMT_DT)} · 상정 ${v(row.JRCMIT_PRSNT_DT)} · 의결 ${v(row.JRCMIT_PROC_DT)} (${v(row.JRCMIT_PROC_RSLT)})`,
    `- 법사위 체계자구: 회부 ${v(row.LAW_CMMT_DT)} · 상정 ${v(row.LAW_PRSNT_DT)} · 의결 ${v(row.LAW_PROC_DT)} (${v(row.LAW_PROC_RSLT)})`,
    `- 본회의: 상정 ${v(row.RGS_PRSNT_DT)} · 의결 ${v(row.RGS_RSLN_DT)} (${v(row.RGS_CONF_RSLT)})`,
    `- 정부이송 ${v(row.GVRN_TRSF_DT)} / 공포 ${v(row.PROM_DT)} ${row.PROM_LAW_NM ? `「${row.PROM_LAW_NM}」 제${v(row.PROM_NO)}호` : ""}`,
    `- 원문: ${row.LINK_URL || "https://likms.assembly.go.kr/bill/billDetail.do?billId=" + id}`,
  ];
  if (include_summary && id) {
    try {
      const s = await client.billSummary(id);
      if (s) {
        lines.push("", "### 제안이유 및 주요내용", s);
        const hits = localHits(s + (row.BILL_NM || ""));
        if (hits.length) lines.push("", `> 지방자치 관련 키워드: ${hits.join(", ")}`);
      }
    } catch (e) {
      lines.push("", `(제안이유를 불러오지 못했습니다: ${e.message})`);
    }
  }
  try {
    const confs = (await client.call(SVC.BILL_CONFS, { BILL_ID: id }, { pSize: 50 })).rows;
    if (confs.length) {
      lines.push("", "### 심사 회의 이력");
      for (const c of confs) lines.push(`- ${normDate(c.CONF_DT)} ${v(c.CONF_KND)} ${v(c.ERACO)} ${v(c.SESS)} ${v(c.DGR)} · [회의록 PDF](${c.DOWN_URL})`);
    }
  } catch { /* 선택 정보 */ }
  return lines.join("\n");
}

// ---------------------------------------------------------------- 위원회별 계류·처리 의안
export async function committeeBills(client, { committee, status = "계류", keyword, limit = 40, age = CURRENT_AGE }) {
  const cmt = await resolveCmt(client, committee);
  if (!cmt) return "위원회를 지정해 주세요.\n" + committeeGuide();
  const { total, rows } = await client.callAll(SVC.BILLS, { AGE: age, CURR_COMMITTEE: cmt, BILL_NAME: keyword }, { maxRows: 8000 });
  const pending = rows.filter((r) => r.PASS_GUBUN === "계류의안");
  const done = rows.filter((r) => r.PASS_GUBUN !== "계류의안");
  const results = {};
  for (const r of done) {
    const k = r.PROC_RESULT_CD || r.CMT_PROC_RESULT_CD || "기타";
    results[k] = (results[k] || 0) + 1;
  }
  const target = status === "처리"
    ? [...done].sort((a, b) => (normDate(b.PROC_DT || b.CMT_PROC_DT) > normDate(a.PROC_DT || a.CMT_PROC_DT) ? 1 : -1))
    : pending;
  const lines = [
    `## ${cmt} ${status} 의안 (제${age}대${keyword ? `, 의안명 '${keyword}'` : ""})`,
    `- 전체 ${total}건 = 계류 ${pending.length}건 + 처리 ${done.length}건`,
    `- 처리 결과 분포: ${Object.entries(results).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(", ") || "-"}`,
    "",
    `### ${status} 의안 ${Math.min(limit, target.length)}건 (${status === "처리" ? "최근 처리순" : "최신 제안순"})`,
    ...target.slice(0, limit).map((b) => billLine(b, {
      committee: false,
      extra: status === "처리" ? `처리일 ${v(normDate(b.PROC_DT || b.CMT_PROC_DT))}` : undefined,
    })),
  ];
  return lines.join("\n") + sampleNotice(client);
}

// ---------------------------------------------------------------- 본회의 처리 법률안(표결)
export async function plenaryResults(client, { from, to, committee, result, limit = 50, age = CURRENT_AGE }) {
  to = to || todayKST();
  from = from || addDays(to, -30);
  const cmt = await resolveCmt(client, committee);
  const { rows } = await client.callAll(SVC.PLENARY_LAW, { AGE: age, COMMITTEE_NM: cmt, PROC_RESULT_CD: result }, { maxRows: 3000 });
  const list = rows
    .filter((r) => inRange(r.RGS_PROC_DT, from, to))
    .sort((a, b) => (normDate(b.RGS_PROC_DT) > normDate(a.RGS_PROC_DT) ? 1 : -1));
  const byResult = {};
  for (const r of list) byResult[r.PROC_RESULT_CD || "-"] = (byResult[r.PROC_RESULT_CD || "-"] || 0) + 1;
  return [
    `## 본회의 처리 법률안 (${from} ~ ${to}${cmt ? ", " + cmt : ""})`,
    `- 총 ${list.length}건: ${Object.entries(byResult).map(([k, n]) => `${k} ${n}`).join(", ") || "없음"}`,
    "",
    ...list.slice(0, limit).map((r) => {
      const vote = r.VOTE_TCNT ? ` · 표결 재석 ${r.VOTE_TCNT} / 찬 ${v(r.YES_TCNT)} / 반 ${v(r.NO_TCNT)} / 기권 ${v(r.BLANK_TCNT)}` : "";
      return `- ${normDate(r.RGS_PROC_DT)} **${v(r.BILL_NM)}** · ${v(r.COMMITTEE_NM)} · ${v(r.PROC_RESULT_CD)}${vote} · [상세](${r.LINK_URL})`;
    }),
  ].join("\n") + sampleNotice(client);
}

// ---------------------------------------------------------------- 회의록
export async function searchMinutes(client, { type = "위원회", committee, from, to, keyword, limit = 30, age = CURRENT_AGE }) {
  to = to || todayKST();
  from = from || addDays(to, -14);
  const cmt = type === "본회의" ? null : await resolveCmt(client, committee);
  const code = type === "본회의" ? SVC.MIN_PLENARY : SVC.MIN_COMMITTEE;
  const all = [];
  for (const ym of monthsBetween(from, to)) {
    const { rows } = await client.callAll(code, { DAE_NUM: age, CONF_DATE: ym, COMM_NAME: cmt, SUB_NAME: keyword }, { maxRows: 5000 });
    all.push(...rows);
  }
  // 회의 단위로 묶기(행 하나 = 안건 하나)
  const meetings = new Map();
  for (const r of all) {
    if (!inRange(r.CONF_DATE, from, to)) continue;
    if (cmt && r.COMM_NAME && !String(r.COMM_NAME).includes(cmt.replace(/위원회$/, ""))) continue;
    const key = r.CONFER_NUM || r.CONF_ID;
    if (!meetings.has(key)) meetings.set(key, { ...r, items: [] });
    if (r.SUB_NAME) meetings.get(key).items.push(String(r.SUB_NAME).trim());
  }
  const list = [...meetings.values()].sort((a, b) => (a.CONF_DATE < b.CONF_DATE ? 1 : -1));
  const lines = [
    `## ${type} 회의록 (${from} ~ ${to}${cmt ? ", " + cmt : ""}${keyword ? `, 안건 '${keyword}'` : ""})`,
    `- 회의 ${list.length}건`,
    "",
  ];
  for (const m of list.slice(0, limit)) {
    lines.push(`### ${v(m.TITLE)}`);
    lines.push(`- [회의록 요약보기](${m.CONF_LINK_URL}) · [PDF](${m.PDF_LINK_URL})${m.VOD_LINK_URL ? ` · [영상](${m.VOD_LINK_URL})` : ""} · CONF_ID ${v(m.CONF_ID)}`);
    const items = [...new Set(m.items)];
    for (const it of items.slice(0, 12)) lines.push(`  - ${cut(it, 140)}`);
    if (items.length > 12) lines.push(`  - …외 안건 ${items.length - 12}건`);
  }
  return lines.join("\n") + sampleNotice(client);
}

// ---------------------------------------------------------------- 일정
export async function schedule(client, { from, to, committee, kind, limit = 80 }) {
  from = from || todayKST();
  to = to || addDays(from, 13);
  const cmt = committee ? await resolveCmt(client, committee) : null;
  const all = [];
  for (const ym of monthsBetween(from, to)) {
    const { rows } = await client.callAll(SVC.SCHEDULE, { SCH_DT: ym, SCH_KIND: kind }, { maxRows: 5000 });
    all.push(...rows);
  }
  let list = all.filter((r) => inRange(r.SCH_DT, from, to));
  if (cmt) list = list.filter((r) => (r.CMIT_NM || "").includes(cmt) || (r.SCH_CN || "").includes(cmt));
  list.sort((a, b) => (a.SCH_DT + (a.SCH_TM || "") > b.SCH_DT + (b.SCH_TM || "") ? 1 : -1));
  const lines = [`## 국회 일정 (${from} ~ ${to}${cmt ? ", " + cmt : ""}${kind ? ", " + kind : ""})`, `- ${list.length}건`, ""];
  let day = "";
  for (const r of list.slice(0, limit)) {
    if (r.SCH_DT !== day) { day = r.SCH_DT; lines.push(`### ${day}`); }
    const where = [r.CMIT_NM, r.EV_PLC].filter(Boolean).join(" · ");
    lines.push(`- ${v(r.SCH_TM)} [${v(r.SCH_KIND)}] ${v(r.SCH_CN)}${where ? ` (${where})` : ""}${r.EV_INST_NM ? ` — 주최: ${r.EV_INST_NM}` : ""}`);
  }
  return lines.join("\n") + sampleNotice(client);
}

// ---------------------------------------------------------------- 의원
export async function members(client, { name, party, district, committee, limit = 30 }) {
  const cmt = committee ? await resolveCmt(client, committee) : null;
  const { rows } = await client.callAll(SVC.MEMBERS, { HG_NM: name, POLY_NM: party, ORIG_NM: district }, { maxRows: 400 });
  let list = rows;
  if (cmt) list = list.filter((r) => (r.CMITS || r.CMIT_NM || "").includes(cmt));
  const lines = [`## 국회의원 검색 (${[name, party, district, cmt].filter(Boolean).join(", ") || "전체"})`, `- ${list.length}명`, ""];
  for (const r of list.slice(0, limit)) {
    lines.push(`- **${r.HG_NM}**(${v(r.POLY_NM)}, ${v(r.ORIG_NM)}, ${v(r.REELE_GBN_NM)}) · 위원회: ${v(r.CMITS || r.CMIT_NM)} · ${v(r.JOB_RES_NM)} · ☎ ${v(r.TEL_NO)} · ${v(r.ASSEM_ADDR)} · 의원코드 ${v(r.MONA_CD)}`);
    if (list.length <= 3 && r.MEM_TITLE) lines.push("  - 약력: " + cut(String(r.MEM_TITLE).replace(/\r?\n/g, " / "), 600));
  }
  return lines.join("\n") + sampleNotice(client);
}

export async function committeeInfo(client, { committee }) {
  if (!committee) {
    const { rows } = await client.callAll(SVC.COMMITTEES, {}, { maxRows: 500 });
    const standing = rows.filter((r) => /상임|특별/.test(r.CMT_DIV_NM || ""));
    return [
      "## 위원회 현황",
      ...standing.map((r) => `- [${v(r.CMT_DIV_NM)}] **${r.COMMITTEE_NAME}** · 위원장 ${v(r.HG_NM)} · 간사 ${v(r.HG_NM_LIST)} · 정원 ${v(r.LIMIT_CNT)} / 현원 ${v(r.CURR_CNT)} · 코드 ${v(r.HR_DEPT_CD)}`),
      "",
      "### 약칭·분야 안내",
      committeeGuide(),
    ].join("\n") + sampleNotice(client);
  }
  const cmt = await resolveCmt(client, committee);
  const info = (await client.call(SVC.COMMITTEES, { COMMITTEE_NAME: cmt }, { pSize: 5 })).rows[0];
  const { rows } = await client.callAll(SVC.CMT_MEMBERS, { DEPT_NM: cmt }, { maxRows: 200 });
  const byParty = {};
  for (const r of rows) byParty[r.POLY_NM] = (byParty[r.POLY_NM] || 0) + 1;
  return [
    `## ${cmt}`,
    info ? `- 위원장 ${v(info.HG_NM)} · 간사 ${v(info.HG_NM_LIST)} · 정원 ${v(info.LIMIT_CNT)} / 현원 ${v(info.CURR_CNT)}` : "",
    `- 정당별: ${Object.entries(byParty).map(([k, n]) => `${k} ${n}`).join(", ")}`,
    "",
    ...rows.map((r) => `- ${r.HG_NM}(${v(r.POLY_NM)}, ${v(r.ORIG_NM)}) ${v(r.JOB_RES_NM)} · ☎ ${v(r.ASSEM_TEL)}`),
  ].join("\n") + sampleNotice(client);
}

// ---------------------------------------------------------------- 분야(상임위)별 동향 보고
export async function committeeTrend(client, { committee, days = 7, end_date, include_schedule = true, include_minutes = true, age = CURRENT_AGE }) {
  const cmt = await resolveCmt(client, committee);
  if (!cmt) return "분야 또는 위원회를 지정해 주세요.\n" + committeeGuide();
  const to = normDate(end_date) || todayKST();
  const from = addDays(to, -(days - 1));

  const { rows } = await client.callAll(SVC.BILLS, { AGE: age, CURR_COMMITTEE: cmt }, { maxRows: 8000 });
  const pending = rows.filter((r) => r.PASS_GUBUN === "계류의안");
  const newBills = rows.filter((r) => inRange(r.PROPOSE_DT, from, to));
  const isWithdrawn = (r) => /철회/.test(r.PROC_RESULT_CD || r.CMT_PROC_RESULT_CD || "");
  const withdrawn = rows.filter((r) => isWithdrawn(r) && (inRange(r.CMT_PROC_DT, from, to) || inRange(r.PROC_DT, from, to)));
  const cmtDone = rows.filter((r) => !isWithdrawn(r) && inRange(r.CMT_PROC_DT, from, to));
  const plenDone = rows.filter((r) => !isWithdrawn(r) && inRange(r.PROC_DT, from, to));
  const localNew = newBills.filter((b) => localHits(b.BILL_NAME).length);

  // 동일 법률 개정안 쏠림(이슈 신호)
  const lawCount = {};
  for (const b of newBills) {
    const law = String(b.BILL_NAME || "").replace(/\s*(일부|전부)개정법률안.*$|\s*법률안.*$|\(.*\)$/g, "").trim();
    if (law) lawCount[law] = (lawCount[law] || 0) + 1;
  }
  const hotLaws = Object.entries(lawCount).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 8);

  const L = [];
  L.push(`# ${cmt} 의안 동향 보고 (${from} ~ ${to})`);
  L.push("");
  L.push("## 1. 핵심 요약");
  L.push(`- 신규 접수(위원회 회부 기준) ${newBills.length}건, 위원회 처리 ${cmtDone.length}건, 본회의 처리 ${plenDone.length}건, 철회 ${withdrawn.length}건`);
  L.push(`- 현재 계류 ${pending.length}건 (제${age}대 누적 ${rows.length}건 중)`);
  if (hotLaws.length) L.push(`- 개정안 집중 법률: ${hotLaws.map(([k, n]) => `「${k}」 ${n}건`).join(", ")}`);
  if (localNew.length) L.push(`- 지방자치·지방재정 관련 신규 의안 ${localNew.length}건 (아래 4번 참조)`);
  L.push("");

  L.push(`## 2. 신규 접수 의안 (${newBills.length}건)`);
  if (!newBills.length) L.push("- 없음 (제안 직후 아직 소관위에 회부되지 않은 의안은 집계되지 않음)");
  for (const b of newBills.slice(0, 40)) L.push(billLine(b, { committee: false }));
  if (newBills.length > 40) L.push(`- …외 ${newBills.length - 40}건`);
  L.push("");

  L.push(`## 3. 처리 의안`);
  L.push(`### 위원회 의결 (${cmtDone.length}건)`);
  for (const b of cmtDone.slice(0, 40)) L.push(billLine(b, { committee: false, extra: `위원회 ${v(b.CMT_PROC_RESULT_CD)} ${normDate(b.CMT_PROC_DT)}` }));
  if (!cmtDone.length) L.push("- 없음");
  L.push(`### 본회의 의결 (${plenDone.length}건)`);
  for (const b of plenDone.slice(0, 40)) L.push(billLine(b, { committee: false, extra: `본회의 ${normDate(b.PROC_DT)}` }));
  if (!plenDone.length) L.push("- 없음");
  if (withdrawn.length) {
    L.push(`### 철회 (${withdrawn.length}건)`);
    for (const b of withdrawn.slice(0, 20)) L.push(billLine(b, { committee: false, extra: `철회 ${normDate(b.PROC_DT || b.CMT_PROC_DT)}` }));
  }
  L.push("");

  L.push(`## 4. 지방의회 관점 주목 의안`);
  const watch = [...new Map([...localNew.filter((b) => !isWithdrawn(b)), ...cmtDone.filter((b) => localHits(b.BILL_NAME).length), ...plenDone.filter((b) => localHits(b.BILL_NAME).length)].map((b) => [b.BILL_ID, b])).values()];
  if (!watch.length) L.push("- 의안명 기준 해당 없음 (제안이유까지 보려면 local_impact_bills 도구 사용)");
  for (const b of watch.slice(0, 20)) L.push(billLine(b, { committee: false, extra: `키워드 ${localHits(b.BILL_NAME).join("·")}` }));
  L.push("");

  if (include_minutes) {
    try {
      const m = await searchMinutes(client, { type: "위원회", committee: cmt, from, to, limit: 15 });
      L.push("## 5. 기간 중 회의 " + m.replace(/^## [^\n]*\n/, ""));
    } catch (e) { L.push(`## 5. 회의록 조회 실패: ${e.message}`); }
    L.push("");
  }
  if (include_schedule) {
    try {
      const s = await schedule(client, { from: todayKST(), to: addDays(todayKST(), 13), committee: cmt });
      L.push("## 6. 향후 2주 일정 " + s.replace(/^## [^\n]*\n/, ""));
    } catch (e) { L.push(`## 6. 일정 조회 실패: ${e.message}`); }
  }
  L.push("");
  L.push(`> 출처: 국회 열린국회정보(open.assembly.go.kr) Open API, 조회일 ${todayKST()}`);
  return L.join("\n").replace(/\n> ⚠️[^\n]*\n?/g, "\n") + sampleNotice(client);
}

// ---------------------------------------------------------------- 국회 전체 브리핑
export async function assemblyBriefing(client, { days = 7, end_date, age = CURRENT_AGE }) {
  const to = normDate(end_date) || todayKST();
  const from = addDays(to, -(days - 1));
  // 최신 의안부터 제안일이 기간 시작 이전이 될 때까지 수집
  const { rows } = await client.callAll(SVC.BILLS, { AGE: age }, { maxRows: 6000, stopWhen: (r) => normDate(r.PROPOSE_DT) < from });
  const newBills = rows.filter((r) => inRange(r.PROPOSE_DT, from, to));
  const byCmt = {};
  for (const b of newBills) byCmt[b.CURR_COMMITTEE || "소관위 미회부"] = (byCmt[b.CURR_COMMITTEE || "소관위 미회부"] || 0) + 1;
  const byKind = {};
  for (const b of newBills) byKind[b.PROPOSER_KIND || "-"] = (byKind[b.PROPOSER_KIND || "-"] || 0) + 1;
  const localNew = newBills.filter((b) => localHits(b.BILL_NAME).length);

  const plen = await client.callAll(SVC.PLENARY_LAW, { AGE: age }, { maxRows: 2000 });
  const passed = plen.rows.filter((r) => inRange(r.RGS_PROC_DT, from, to));
  const passCmt = {};
  for (const r of passed) passCmt[r.COMMITTEE_NM || "-"] = (passCmt[r.COMMITTEE_NM || "-"] || 0) + 1;

  const L = [];
  L.push(`# 국회 의안 동향 브리핑 (${from} ~ ${to})`);
  L.push("");
  L.push("## 1. 핵심 수치");
  L.push(`- 신규 발의·제출 ${newBills.length}건 (${Object.entries(byKind).map(([k, n]) => `${k} ${n}`).join(", ")})`);
  L.push(`- 본회의 처리 법률안 ${passed.length}건`);
  L.push(`- 지방자치·지방재정 관련 신규 의안(의안명 기준) ${localNew.length}건`);
  L.push("");
  L.push("## 2. 위원회별 신규 의안");
  for (const [k, n] of Object.entries(byCmt).sort((a, b) => b[1] - a[1])) L.push(`- ${k}: ${n}건`);
  L.push("");
  L.push("## 3. 본회의 처리 법률안(위원회별)");
  if (!passed.length) L.push("- 없음");
  for (const [k, n] of Object.entries(passCmt).sort((a, b) => b[1] - a[1])) L.push(`- ${k}: ${n}건`);
  for (const r of passed.slice(0, 30)) L.push(`  - ${normDate(r.RGS_PROC_DT)} ${r.BILL_NM} (${v(r.PROC_RESULT_CD)}${r.YES_TCNT ? `, 찬${r.YES_TCNT}/반${v(r.NO_TCNT)}/기${v(r.BLANK_TCNT)}` : ""})`);
  if (passed.length > 30) L.push(`  - …외 ${passed.length - 30}건`);
  L.push("");
  L.push("## 4. 지방의회 관점 주목 신규 의안");
  if (!localNew.length) L.push("- 없음");
  for (const b of localNew.slice(0, 30)) L.push(billLine(b, { extra: `키워드 ${localHits(b.BILL_NAME).join("·")}` }));
  L.push("");
  L.push(`> 출처: 국회 열린국회정보 Open API, 조회일 ${todayKST()}`);
  return L.join("\n") + sampleNotice(client);
}

// ---------------------------------------------------------------- 지방자치 영향 의안(제안이유까지 검사)
export async function localImpactBills(client, { days = 7, end_date, extra_keywords = [], deep = true, max_scan = 150, age = CURRENT_AGE }) {
  const to = normDate(end_date) || todayKST();
  const from = addDays(to, -(days - 1));
  const keywords = [...new Set([...LOCAL_KEYWORDS, ...extra_keywords])];
  const { rows } = await client.callAll(SVC.BILLS, { AGE: age }, { maxRows: 6000, stopWhen: (r) => normDate(r.PROPOSE_DT) < from });
  const recent = rows.filter((r) => inRange(r.PROPOSE_DT, from, to));
  const found = [];
  const toScan = [];
  for (const b of recent) {
    const hits = localHits(b.BILL_NAME, keywords);
    if (hits.length) found.push({ b, hits, where: "의안명" });
    else toScan.push(b);
  }
  let scanned = 0;
  if (deep) {
    const queue = toScan.slice(0, max_scan);
    const worker = async () => {
      while (queue.length) {
        const b = queue.shift();
        try {
          const s = await client.billSummary(b.BILL_ID);
          scanned++;
          const hits = localHits(s, keywords.filter((k) => k !== "지방"));
          if (hits.length) found.push({ b, hits, where: "제안이유", summary: s });
        } catch { /* 건너뜀 */ }
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
  }
  found.sort((a, b) => b.hits.length - a.hits.length || (a.b.BILL_NO < b.b.BILL_NO ? 1 : -1));
  const L = [
    `# 지방자치·지방재정 영향 의안 (${from} ~ ${to})`,
    `- 기간 내 신규 의안 ${recent.length}건 중 ${found.length}건 해당 (의안명 검사 ${recent.length}건${deep ? `, 제안이유 검사 ${scanned}건` : ""})`,
    `- 검사 키워드: ${keywords.join(", ")}`,
    "",
  ];
  for (const f of found.slice(0, 60)) {
    L.push(billLine(f.b, { extra: `[${f.where}] ${f.hits.join("·")}` }));
    if (f.summary) {
      const idx = Math.max(0, f.summary.indexOf(f.hits[0]) - 60);
      L.push(`  - …${cut(f.summary.slice(idx).replace(/\s+/g, " "), 220)}`);
    }
  }
  if (deep && toScan.length > max_scan) L.push(`\n> 제안이유 검사는 최근 ${max_scan}건까지만 했습니다. 더 보려면 max_scan을 늘리세요.`);
  return L.join("\n") + sampleNotice(client);
}

// ---------------------------------------------------------------- 원시 호출(확장용)
export async function rawQuery(client, { service_code, params = {}, page = 1, size = 20 }) {
  const { total, rows } = await client.call(service_code, params, { pIndex: page, pSize: size });
  return `서비스 ${service_code} · 전체 ${total}건 · ${page}페이지 ${rows.length}건\n\n` + "```json\n" + JSON.stringify(rows, null, 1).slice(0, 60000) + "\n```" + sampleNotice(client);
}
