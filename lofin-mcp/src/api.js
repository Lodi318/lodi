// 지방재정365(www.lofin365.go.kr) Open API 호출 핵심 모듈
// 호출 형식: GET https://www.lofin365.go.kr/lf/hub/{자료코드}?Key=&Type=json&pIndex=&pSize=(≤1000)&fyr=&wa_laf_hg_nm=...
// 지방재정365 서버는 구형 TLS 암호만 받으므로 Node 기본 fetch 대신 https 모듈에 SECLEVEL=1을 지정한다.
import https from "node:https";

export const BASE_URL = "https://www.lofin365.go.kr/lf/hub/";
export const MAX_PAGE = 1000;

// 지방재정365 결과 코드
export const RESULT_CODES = {
  "INFO-000": "정상",
  "INFO-200": "해당 자료 없음",
  "ERROR-290": "인증키가 유효하지 않습니다. 설정에서 지방재정365 인증키를 확인하세요.",
  "ERROR-300": "필수 값이 빠졌습니다(대개 회계연도 fyr).",
  "ERROR-310": "해당 자료코드(서비스)가 없습니다.",
  "ERROR-336": "한 번에 1,000건을 넘게 요청했습니다.",
};

function httpsGet(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        ciphers: "DEFAULT@SECLEVEL=1",
        minVersion: "TLSv1",
        headers: { "User-Agent": "lofin-mcp/1.0", Accept: "application/json" },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, text: async () => Buffer.concat(chunks).toString("utf8") }));
      }
    );
    req.on("timeout", () => req.destroy(new Error("시간 초과")));
    req.on("error", reject);
  });
}

export class LofinClient {
  constructor({ apiKey = "", fetchImpl, timeoutMs = 30000, retries = 3 } = {}) {
    this.apiKey = (apiKey || "").trim();
    this.fetch = fetchImpl || ((url) => httpsGet(url, timeoutMs));
    this.retries = retries;
    this.cache = new Map();
    this.cacheTtlMs = 30 * 60 * 1000;
  }

  get hasKey() {
    return !!this.apiKey;
  }

  buildUrl(code, params = {}, pIndex = 1, pSize = 100) {
    const u = new URL(BASE_URL + encodeURIComponent(code));
    if (this.apiKey) u.searchParams.set("Key", this.apiKey);
    u.searchParams.set("Type", "json");
    u.searchParams.set("pIndex", String(pIndex));
    u.searchParams.set("pSize", String(Math.min(pSize, MAX_PAGE)));
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined || v === null || v === "") continue;
      u.searchParams.set(k, String(v));
    }
    return u.toString();
  }

  async getText(url) {
    let lastErr;
    for (let i = 0; i < this.retries; i++) {
      try {
        const res = await this.fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.text();
      } catch (e) {
        lastErr = e;
        if (i < this.retries - 1) await new Promise((r) => setTimeout(r, this.fetchDelay ?? 5000 * (i + 1)));
      }
    }
    throw new Error(`지방재정365 연결 실패: ${lastErr?.message || lastErr}`);
  }

  /** 한 페이지 호출. {total, rows} 반환. 자료 없음은 빈 배열. */
  async call(code, params = {}, { pIndex = 1, pSize = 100 } = {}) {
    if (!this.apiKey) throw new Error("지방재정365 인증키가 설정되지 않았습니다. Claude 설정 → 확장 프로그램 → 지방재정365에서 인증키를 입력하세요.");
    const url = this.buildUrl(code, params, pIndex, pSize);
    const hit = this.cache.get(url);
    if (hit && Date.now() - hit.at < this.cacheTtlMs) return hit.value;
    const text = await this.getText(url);
    const value = parseLofin(code, text);
    this.cache.set(url, { at: Date.now(), value });
    return value;
  }

  /** 여러 페이지를 모아 최대 maxRows건까지. */
  async callAll(code, params = {}, { maxRows = 20000 } = {}) {
    const first = await this.call(code, params, { pIndex: 1, pSize: MAX_PAGE });
    const rows = [...first.rows];
    const total = first.total;
    let pIndex = 2;
    while (rows.length < Math.min(total, maxRows)) {
      const page = await this.call(code, params, { pIndex, pSize: MAX_PAGE });
      if (!page.rows.length) break;
      rows.push(...page.rows);
      if (page.rows.length < MAX_PAGE) break;
      pIndex++;
    }
    return { total, rows: dedup(rows).slice(0, maxRows), truncated: total > maxRows };
  }
}

/** 지방재정365 응답(JSON) 해석. 공식 형식과 구형 형식을 모두 받는다. */
export function parseLofin(code, text) {
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    if (/<RESULT>|<CODE>/i.test(text)) {
      const c = (text.match(/<CODE>([^<]+)<\/CODE>/i) || [])[1];
      if (c === "INFO-200") return { total: 0, rows: [] };
      throw new Error(`지방재정365 오류 ${c}: ${RESULT_CODES[c] || ""}`);
    }
    throw new Error(`지방재정365 응답을 해석하지 못했습니다(${code}): ${text.slice(0, 200)}`);
  }
  const checkResult = (r) => {
    if (!r) return null;
    const res = Array.isArray(r) ? r[0] : r;
    const c = res?.CODE;
    if (!c || c === "INFO-000") return null;
    if (c === "INFO-200") return { total: 0, rows: [] };
    throw new Error(`지방재정365 오류 ${c}: ${RESULT_CODES[c] || res.MESSAGE || ""} (자료코드 ${code})`);
  };
  if (json.RESULT) {
    const r = checkResult(json.RESULT);
    if (r) return r;
  }
  const body = json[code] || json[Object.keys(json).find((k) => Array.isArray(json[k]))];
  if (!body) return { total: 0, rows: [] };
  let total = 0, rows = [];
  for (const part of body) {
    if (part.head) {
      for (const h of part.head) {
        if (h.list_total_count !== undefined) total = Number(h.list_total_count) || 0;
        if (h.RESULT) { const r = checkResult(h.RESULT); if (r) return r; }
      }
    }
    if (part.list_total_count !== undefined) total = Number(part.list_total_count) || 0;
    if (part.RESULT) { const r = checkResult(part.RESULT); if (r) return r; }
    if (part.row) rows = rows.concat(part.row);
  }
  return { total: total || rows.length, rows };
}

function dedup(rows) {
  const seen = new Set();
  const out = [];
  for (const r of rows) {
    const k = JSON.stringify(r);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(r);
  }
  return out;
}

// ---------- 숫자·날짜 유틸 ----------
export function num(x) {
  if (x === null || x === undefined || x === "") return NaN;
  const n = Number(String(x).replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : NaN;
}
export function fmt(n, digits = 0) {
  if (!Number.isFinite(n)) return "-";
  return n.toLocaleString("ko-KR", { maximumFractionDigits: digits, minimumFractionDigits: digits });
}
export function pct(n, digits = 1) {
  return Number.isFinite(n) ? `${n.toFixed(digits)}%` : "-";
}
export function todayKST() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
}
export function currentYear() {
  return Number(todayKST().slice(0, 4));
}
