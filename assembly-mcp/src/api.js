// 열린국회정보(open.assembly.go.kr) Open API 호출 핵심 모듈
// 브라우저·Node 어디서나 동작하도록 fetch만 사용한다.

export const BASE_URL = "https://open.assembly.go.kr/portal/openapi/";
export const LIKMS_DETAIL = "https://likms.assembly.go.kr/bill/bi/billDetailPage.do?billId=";

// 검증된 서비스 코드(2026-11 실제 호출로 확인)
export const SVC = {
  BILLS: "TVBPMBILL11",            // 의안 통합 목록(계류/처리 구분 PASS_GUBUN 포함)
  MEMBER_BILLS: "nzmimeepazxkubdpn", // 국회의원 발의법률안
  BILL_DETAIL: "ALLBILL",           // 의안 상세(접수~공포 전 과정)
  PROCESSED: "nxjuyqnxadtotdrbw",   // 처리의안
  PLENARY_LAW: "nwbpacrgavhjryiph", // 본회의 처리안건(법률안, 표결수 포함)
  SCHEDULE: "ALLSCHEDULE",          // 국회 일정 통합(본회의·위원회·행사·의장단)
  PLENARY_AGENDA: "nekcaiymatialqlxr", // 본회의 의사일정
  MIN_PLENARY: "nzbyfwhwaoanttzje", // 본회의 회의록
  MIN_COMMITTEE: "ncwgseseafwbuheph", // 위원회 회의록
  CONF_DETAIL: "VCONFDETAIL",       // 회의 상세
  CONF_BILLS: "VCONFBILLLIST",      // 회의별 안건 목록
  BILL_CONFS: "VCONFBILLCONFLIST",  // 의안별 회의 목록
  MEMBERS: "nwvrqwxyaytdsfvhu",     // 국회의원 인적사항
  CMT_MEMBERS: "nktulghcadyhmiqxi", // 위원회 위원 명단
  COMMITTEES: "nxrvzonlafugpqjuh",  // 위원회 현황
};

export const CURRENT_AGE = "22";

export class AssemblyClient {
  constructor({ apiKey = "", fetchImpl = globalThis.fetch, timeoutMs = 20000 } = {}) {
    this.apiKey = (apiKey || "").trim();
    this.fetch = fetchImpl;
    this.timeoutMs = timeoutMs;
    this.cache = new Map();
    this.cacheTtlMs = 10 * 60 * 1000;
  }

  get sampleMode() {
    return !this.apiKey;
  }

  get maxPageSize() {
    // 인증키가 없으면 샘플(최대 5건)만 돌려준다.
    return this.sampleMode ? 5 : 1000;
  }

  buildUrl(code, params = {}, pIndex = 1, pSize = 100) {
    const u = new URL(BASE_URL + code);
    if (this.apiKey) u.searchParams.set("KEY", this.apiKey);
    u.searchParams.set("Type", "json");
    u.searchParams.set("pIndex", String(pIndex));
    u.searchParams.set("pSize", String(pSize));
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined || v === null || v === "") continue;
      u.searchParams.set(k, String(v));
    }
    return u.toString();
  }

  async getText(url) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), this.timeoutMs);
    try {
      const res = await this.fetch(url, { signal: ctrl.signal, headers: { "User-Agent": "assembly-mcp/1.0" } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } finally {
      clearTimeout(t);
    }
  }

  /** 한 페이지 호출. {total, rows} 반환. 데이터 없음은 빈 배열. */
  async call(code, params = {}, { pIndex = 1, pSize = 100 } = {}) {
    pSize = Math.min(pSize, this.maxPageSize);
    const url = this.buildUrl(code, params, pIndex, pSize);
    const hit = this.cache.get(url);
    if (hit && Date.now() - hit.at < this.cacheTtlMs) return hit.value;

    let json;
    const text = await this.getText(url);
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(`열린국회정보 응답을 해석하지 못했습니다(${code}): ${text.slice(0, 200)}`);
    }
    let value;
    if (json.RESULT) {
      const { CODE, MESSAGE } = json.RESULT;
      if (CODE === "INFO-200") value = { total: 0, rows: [] };
      else throw new Error(`열린국회정보 오류 ${CODE}: ${MESSAGE} (서비스 ${code})`);
    } else {
      const body = json[code];
      if (!body) throw new Error(`예상치 못한 응답 형식(${code})`);
      const head = body[0].head;
      const result = head[1]?.RESULT;
      if (result && result.CODE !== "INFO-000") {
        if (result.CODE === "INFO-200") value = { total: 0, rows: [] };
        else throw new Error(`열린국회정보 오류 ${result.CODE}: ${result.MESSAGE}`);
      } else {
        value = { total: Number(head[0].list_total_count) || 0, rows: body[1]?.row || [] };
      }
    }
    this.cache.set(url, { at: Date.now(), value });
    return value;
  }

  /** 여러 페이지를 모아 최대 maxRows건까지. stopWhen(row)가 true면 그 페이지에서 중단. */
  async callAll(code, params = {}, { maxRows = 3000, stopWhen } = {}) {
    const pSize = this.maxPageSize;
    const first = await this.call(code, params, { pIndex: 1, pSize });
    let rows = [...first.rows];
    const total = first.total;
    if (stopWhen && first.rows.some(stopWhen)) return { total, rows, truncated: false };
    let pIndex = 2;
    while (rows.length < Math.min(total, maxRows) && !this.sampleMode) {
      const page = await this.call(code, params, { pIndex, pSize });
      if (!page.rows.length) break;
      rows.push(...page.rows);
      if (stopWhen && page.rows.some(stopWhen)) break;
      pIndex++;
    }
    const truncated = rows.length < total && !stopWhen;
    return { total, rows: rows.slice(0, maxRows), truncated };
  }

  /** 의안 상세 페이지에서 '제안이유 및 주요내용'을 가져온다. */
  async billSummary(billId) {
    const key = "summary:" + billId;
    const hit = this.cache.get(key);
    if (hit) return hit.value;
    const html = await this.getText(LIKMS_DETAIL + encodeURIComponent(billId));
    const m = html.match(/<pre[^>]*id="prntSummary"[^>]*>([\s\S]*?)<\/pre>/i)
      || html.match(/<div[^>]*id="summaryContentDiv"[^>]*>([\s\S]*?)<\/div>/i);
    const value = m ? decodeHtml(m[1]).replace(/^\s*제안이유\s*및\s*주요내용\s*/, "").trim() : "";
    this.cache.set(key, { at: Date.now(), value });
    return value;
  }
}

export function decodeHtml(s) {
  return s
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&middot;/g, "·")
    .replace(/&amp;/g, "&")
    .replace(/\r/g, "");
}

// ---------- 날짜 유틸(한국시간) ----------
export function todayKST() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
}
export function addDays(ymd, n) {
  const d = new Date(ymd + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function normDate(s) {
  if (!s) return "";
  const t = String(s).trim().replace(/[.\/]/g, "-");
  if (/^\d{8}$/.test(t)) return `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}`;
  return t.slice(0, 10);
}
export function inRange(d, from, to) {
  d = normDate(d);
  return !!d && d >= from && d <= to;
}
export function monthsBetween(from, to) {
  const out = [];
  let y = +from.slice(0, 4), m = +from.slice(5, 7);
  const ey = +to.slice(0, 4), em = +to.slice(5, 7);
  while (y < ey || (y === ey && m <= em)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m++;
    if (m > 12) { m = 1; y++; }
  }
  return out;
}
