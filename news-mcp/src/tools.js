// 보고용 도구 로직. 모든 함수는 마크다운 문자열을 돌려준다.
import { todayKST, addDays, normDate, daysBetween, kstDate, parseRss } from "./api.js";
import { expandProviders, LOCAL_PRESS, GN, SECTORS, resolveSector, ISSUE_SIGNALS, sectorGuide, pressGuide } from "./presets.js";

const cut = (s, n) => (s && s.length > n ? s.slice(0, n) + "…" : s || "");
const fmt = (n) => Number(n || 0).toLocaleString("ko-KR");

// ---------------------------------------------------------------- 기간
export function period({ from, to, days, end_date } = {}, defDays = 7) {
  const end = normDate(to || end_date) || todayKST();
  const start = normDate(from) || addDays(end, -((days || defDays) - 1));
  if (start > end) throw new Error(`기간이 잘못되었습니다: ${start} ~ ${end}`);
  return { from: start, to: end };
}

// ---------------------------------------------------------------- 공통 출력
function footer(c, src, extra = "") {
  const label = c.sourceLabel(src);
  const warn = src === "google"
    ? `\n> ℹ️ **${label}**로 수집했습니다(한 번에 최대 약 100건). 건수는 수집된 기사 기준이고 지역 언론 일부가 빠질 수 있습니다. 네이버 검색 API 키를 넣으면 더 많이 모읍니다.`
    : `\n> ℹ️ **${label}**로 수집했습니다. 건수는 수집된 기사 기준(질의당 최신 최대 1,000건)입니다.`;
  return `${warn}\n\n> 출처: ${label} · 조회일 ${todayKST()}(KST)${extra ? " · " + extra : ""}`;
}

export function articleLine(a, { showSummary = true } = {}) {
  const head = `- **${a.title || "(제목 없음)"}** — ${a.provider || "언론사 미상"}, ${a.published_at || "날짜 미상"}`;
  const link = a.url ? ` · [원문](${a.url})` : "";
  const sum = showSummary && a.summary ? `\n  - ${cut(a.summary, 160)}` : "";
  return head + link + sum;
}

const normTitle = (t = "") => t.replace(/\[[^\]]*\]|\([^)]*\)|【[^】]*】|<[^>]*>/g, "").replace(/[^가-힣A-Za-z0-9]/g, "").slice(0, 40);

/** 같은 제목(또는 같은 URL) 중복 제거. 대표 기사에 dup(같은 내용 보도한 언론사 수)를 붙인다. */
export function dedupe(articles) {
  const map = new Map();
  for (const a of articles) {
    const k = normTitle(a.title) || a.url || a.id;
    const prev = map.get(k);
    if (!prev) map.set(k, { ...a, dupProviders: new Set([a.provider]) });
    else prev.dupProviders.add(a.provider);
  }
  return [...map.values()].map((a) => ({ ...a, dup: a.dupProviders.size }));
}

function byProvider(articles) {
  const m = new Map();
  for (const a of articles) m.set(a.provider || "미상", (m.get(a.provider || "미상") || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

function byDate(articles) {
  const m = new Map();
  for (const a of articles) if (a.published_at) m.set(a.published_at, (m.get(a.published_at) || 0) + 1);
  return [...m.entries()].sort();
}

function signalsOf(text) {
  return ISSUE_SIGNALS.filter((s) => text.includes(s));
}

// ---------------------------------------------------------------- 간이 키워드 추출(대안 출처용)
const STOP = new Set(["기자", "뉴스", "오늘", "내일", "어제", "올해", "지난", "관련", "위해", "대한", "통해", "이번", "있다", "없다", "한다", "했다", "된다", "위한", "까지", "부터", "에서", "으로", "그리고", "하는", "하고", "있는", "것으로", "따르면", "속보", "단독", "종합", "포토", "사진", "영상", "인터뷰", "칼럼", "사설", "기고", "주요", "추진", "개최", "진행", "확대", "강화", "지원", "발표"]);
const JOSA = /(으로써|으로서|에서는|에게서|이라는|라는|에서|에게|으로|부터|까지|처럼|보다|이나|이며|이고|하고|과의|와의|들의|들이|들은|들을|은|는|이|가|을|를|의|에|와|과|도|만|로|께|서|며|고)$/;

export function termFreq(articles, { exclude = [], top = 20 } = {}) {
  const ex = new Set(exclude.flatMap((e) => e.split(/\s+/)).map((e) => e.replace(/["()]/g, "")));
  const df = new Map();
  for (const a of articles) {
    const words = new Set();
    for (let w of `${a.title} ${a.summary}`.split(/[^가-힣A-Za-z0-9]+/)) {
      if (/^[가-힣]+$/.test(w) && w.length > 2) w = w.replace(JOSA, "");
      if (w.length < 2 || /^\d+$/.test(w) || STOP.has(w) || ex.has(w)) continue;
      words.add(w);
    }
    for (const w of words) df.set(w, (df.get(w) || 0) + 1);
  }
  return [...df.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, top);
}

// ---------------------------------------------------------------- 여러 키워드 검색
/**
 * 키워드별로 나눠 검색한 뒤 합치고 중복을 없앤다.
 * prefix가 있으면 모든 키워드 앞에 붙인다(예: 지역어 "경남").
 */
async function multiSearch(c, terms, { prefix = "", from, to, providers = [], limit = 100, source = "auto", perTerm = 30 } = {}) {
  const src = c.pickSource(source);
  const pre = Array.isArray(prefix) ? prefix[0] : prefix;
  const all = [];
  let failed = 0;
  const queue = [...terms];
  const worker = async () => {
    while (queue.length) {
      const t = queue.shift();
      try {
        const r = await c.search({ query: [pre, t].filter(Boolean).join(" "), from, to, providers, limit: perTerm, source: src });
        all.push(...r.articles.map((a) => ({ ...a, matched: t })));
      } catch { failed++; }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  if (failed === terms.length && terms.length) throw new Error(`${c.sourceLabel(src)} 검색이 모두 실패했습니다. 네트워크 또는 키 설정을 확인하세요.`);
  const arts = dedupe(all).sort((a, b) => (b.published_at || "").localeCompare(a.published_at || ""));
  return { source: src, total: arts.length, articles: arts.slice(0, limit), exactTotal: false, query: terms.map((t) => [pre, t].filter(Boolean).join(" ")).join(" / ") };
}

// ================================================================ 1. 뉴스 검색
export async function searchNews(c, args) {
  const { keyword, providers = [], sort = "date", limit = 30, source = "auto" } = args;
  const { from, to } = period(args, 7);
  const prov = expandProviders(providers);
  const r = await c.search({ query: keyword, from, to, providers: prov, sort, limit, source });
  const arts = dedupe(r.articles);
  const lines = [
    `## 뉴스 검색: ${keyword || "(전체)"}`,
    `- 기간 ${from} ~ ${to}${prov.length ? ` · 언론사 ${prov.join(", ")}` : ""}`,
    `- 수집 ${arts.length}건`,
    "",
  ];
  if (!arts.length) lines.push("검색 결과가 없습니다. 키워드를 줄이거나 기간을 넓혀 보세요.");
  else {
    const dist = byProvider(arts).slice(0, 8).map(([p, n]) => `${p} ${n}`).join(", ");
    lines.push(`**언론사 분포(표시분)**: ${dist}`, "");
    lines.push(...arts.map((a) => articleLine(a)));
  }
  return lines.join("\n") + footer(c, r.source);
}

// ================================================================ 2. 이슈 후보
const SEEDS = ["경남", "국회", "정부", "지자체"];
export async function issueRanking(c, args) {
  const { top = 10, source = "auto" } = args;
  const date = normDate(args.date) || todayKST();
  const providers = expandProviders(args.providers || []);
  const src = c.pickSource(source);
  // 그날 수집 기사 제목의 빈출어를 이슈 후보로 본다.
  let arts = [];
  if (src === "google" && !providers.length) {
    try {
      const xml = await c.request("https://news.google.com/rss?hl=ko&gl=KR&ceid=KR:ko", { headers: { "User-Agent": "Mozilla/5.0" } });
      arts = parseRss(xml).map((it) => ({ title: it.title.replace(/ - [^-]+$/, ""), summary: "", provider: it.source, url: it.link, published_at: it.pubDate ? kstDate(new Date(it.pubDate)) : "" }));
    } catch { /* 아래 검색으로 */ }
  }
  if (!arts.length) {
    const r = await multiSearch(c, SEEDS, { from: date, to: date, providers, limit: 200, source: src, perTerm: 50 });
    arts = r.articles;
  }
  arts = dedupe(arts);
  const terms = termFreq(arts, { exclude: SEEDS, top });
  const lines = [`## 오늘의 이슈 후보 — ${date}${providers.length ? ` · ${providers.join(", ")}` : ""}`, "", "그날 수집한 기사의 **제목 빈출어**로 이슈 후보를 뽑았습니다(간이 집계).", ""];
  terms.forEach(([w, n], i) => {
    const ex = arts.filter((a) => a.title.includes(w)).slice(0, 2);
    lines.push(`${i + 1}. **${w}** (${n}건)`);
    for (const a of ex) lines.push(`   - ${a.title} — ${a.provider || ""}${a.url ? ` [원문](${a.url})` : ""}`);
  });
  return lines.join("\n") + footer(c, src);
}

// ================================================================ 3. 키워드 추이
export async function keywordTrend(c, args) {
  const { keywords = [], interval = "day", providers = [], source = "auto" } = args;
  if (!keywords.length) throw new Error("keywords에 비교할 키워드를 하나 이상 넣으세요.");
  const { from, to } = period(args, 30);
  const prov = expandProviders(providers);
  const src = c.pickSource(source);
  const series = [];
  for (const k of keywords.slice(0, 6)) {
    const r = await c.search({ query: k, from, to, providers: prov, limit: 1000, source: src });
    const arts = dedupe(r.articles);
    series.push({ k, total: arts.length, pts: bucket(byDate(arts), interval) });
  }
  const labels = [...new Set(series.flatMap((s) => s.pts.map(([l]) => l)))].sort();
  const lines = [`## 키워드 보도량 추이 (${from} ~ ${to}, ${{ day: "일별", month: "월별", year: "연별" }[interval] || interval})`, ""];
  lines.push("| 키워드 | 기간 합계 | 일평균 | 최다 시점 |", "|---|---:|---:|---|");
  const nd = daysBetween(from, to);
  for (const s of series) {
    const peak = s.pts.reduce((m, p) => (p[1] > m[1] ? p : m), ["-", 0]);
    lines.push(`| ${s.k} | ${fmt(s.total)} | ${(s.total / nd).toFixed(1)} | ${peak[0]} (${fmt(peak[1])}) |`);
  }
  lines.push("", `| 시점 | ${series.map((s) => s.k).join(" | ")} |`, `|---|${series.map(() => "---:").join("|")}|`);
  for (const l of labels) lines.push(`| ${l} | ${series.map((s) => fmt((s.pts.find((p) => p[0] === l) || [, 0])[1])).join(" | ")} |`);
  lines.push("", "> 네이버는 질의당 최신 1,000건, 구글은 약 100건까지만 주므로 기사가 많은 키워드는 오래된 구간이 실제보다 적게 잡힙니다. 긴 기간은 기간을 나눠 보거나 월별로 보세요.");
  return lines.join("\n") + footer(c, src);
}
function bucket(pairs, interval) {
  if (interval === "day") return pairs;
  const len = interval === "month" ? 7 : 4;
  const m = new Map();
  for (const [d, n] of pairs) m.set(d.slice(0, len), (m.get(d.slice(0, len)) || 0) + n);
  return [...m.entries()].sort();
}

// ================================================================ 4. 연관어
export async function relatedWords(c, args) {
  const { keyword, providers = [], top = 30, source = "auto" } = args;
  if (!keyword) throw new Error("keyword가 필요합니다.");
  const { from, to } = period(args, 30);
  const prov = expandProviders(providers);
  const src = c.pickSource(source);
  const lines = [`## 연관어 분석: ${keyword} (${from} ~ ${to})`, ""];
  const r = await c.search({ query: keyword, from, to, providers: prov, limit: 300, source: src });
  const arts = dedupe(r.articles);
  const terms = termFreq(arts, { exclude: [keyword], top });
  lines.push(`수집 기사 ${arts.length}건의 제목·요약 **동시출현 빈도**로 계산했습니다.`, "", "| 순위 | 연관어 | 출현 기사 수 |", "|---:|---|---:|");
  terms.forEach(([w, n], i) => lines.push(`| ${i + 1} | ${w} | ${n} |`));
  return lines.join("\n") + footer(c, src);
}

// ================================================================ 5. 경남 언론보도 브리핑
export async function gyeongnamBriefing(c, args) {
  const { period_type = "daily", extra_keywords = [], providers = [], per_section = 6, source = "auto", sectors } = args;
  const { from, to } = period(args, period_type === "weekly" ? 7 : 1);
  const prov = expandProviders(providers);
  const src = c.pickSource(source);
  const title = period_type === "weekly" ? "주간" : "일일";

  // ① 도의회 ② 도정 ③ 분야별(경남 AND 분야어) ④ 추가 키워드
  const [council, gov] = await Promise.all([
    multiSearch(c, GN.도의회, { from, to, providers: prov, limit: 150, source: src, perTerm: 40 }),
    multiSearch(c, GN.도정, { from, to, providers: prov, limit: 200, source: src, perTerm: 50 }),
  ]);
  const secNames = (sectors && sectors.length ? sectors.map(resolveSector).filter(Boolean) : Object.keys(SECTORS));
  const secResults = [];
  for (const s of secNames) {
    try {
      const r = await multiSearch(c, SECTORS[s].slice(0, 4), { prefix: "경남", from, to, providers: prov, limit: 60, source: src, perTerm: 15 });
      secResults.push({ s, r });
    } catch (e) { secResults.push({ s, r: null, err: e.message }); }
  }
  let extra = null;
  if (extra_keywords.length) extra = await multiSearch(c, extra_keywords, { from, to, providers: prov, limit: 80, source: src, perTerm: 20 });

  const cArts = dedupe(council.articles).filter((a) => /(경남|경상남도)\s?도의(회|원)/.test(a.title + " " + a.summary));
  const gArts = dedupe(gov.articles);
  const lines = [`# 경남 언론보도 ${title} 브리핑`, `- 기간: ${from === to ? from : `${from} ~ ${to}`}${prov.length ? ` · 언론사: ${prov.join(", ")}` : ""}`, ""];

  // 핵심 요약
  lines.push("## 1. 핵심 요약");
  lines.push(`- 도의회 관련 보도 **${fmt(cArts.length)}건**, 도정 관련 **${fmt(gArts.length)}건**(수집 기준)`);
  const secRank = secResults.filter((x) => x.r).map((x) => [x.s, x.r.total]).sort((a, b) => b[1] - a[1]);
  if (secRank.length) lines.push(`- 분야별 보도량 상위: ${secRank.slice(0, 5).map(([s, n]) => `${s} ${fmt(n)}`).join(" · ")}`);
  const allArts = dedupe([...cArts, ...gArts, ...secResults.flatMap((x) => x.r?.articles || [])]);
  const hot = termFreq(allArts, { exclude: ["경남", "경상남도", "경남도", "도의회", "경남도의회", "경상남도의회"], top: 10 });
  if (hot.length) lines.push(`- 많이 나온 말: ${hot.map(([w, n]) => `${w}(${n})`).join(", ")}`);
  const sig = allArts.filter((a) => signalsOf(a.title).length);
  if (sig.length) lines.push(`- 쟁점 신호(논란·비판·반발 등) 기사 ${sig.length}건 — 아래 4절 참고`);
  const multi = allArts.filter((a) => a.dup >= 3).sort((a, b) => b.dup - a.dup).slice(0, 3);
  if (multi.length) lines.push(`- 여러 언론이 함께 다룬 기사: ${multi.map((a) => `「${cut(a.title, 30)}」(${a.dup}개 사)`).join(", ")}`);
  lines.push("");

  const section = (h, arts) => {
    lines.push(h);
    if (!arts.length) lines.push("- 해당 기간 보도 없음");
    const sorted = [...arts].sort((a, b) => (b.dup || 1) - (a.dup || 1) || (b.published_at || "").localeCompare(a.published_at || ""));
    lines.push(...sorted.slice(0, per_section).map((a) => articleLine(a, { showSummary: src === "naver" }) + (a.dup > 1 ? ` · 동일 보도 ${a.dup}개 사` : "")));
    lines.push("");
  };
  section("## 2. 경상남도의회", cArts);
  section("## 3. 경상남도(도정)", gArts);

  lines.push("## 4. 쟁점 신호 기사");
  if (!sig.length) lines.push("- 없음");
  for (const a of sig.slice(0, per_section)) lines.push(articleLine(a, { showSummary: false }) + ` · 신호어: ${signalsOf(a.title).join(", ")}`);
  lines.push("");

  lines.push("## 5. 분야별 경남 보도");
  for (const { s, r, err } of secResults) {
    if (!r) { lines.push(`### ${s}`, `- 조회 실패: ${err}`, ""); continue; }
    const arts = dedupe(r.articles);
    lines.push(`### ${s} (${fmt(r.total)}건)`);
    if (!arts.length) lines.push("- 보도 없음");
    lines.push(...arts.slice(0, Math.max(2, Math.floor(per_section / 2))).map((a) => articleLine(a, { showSummary: false })));
    lines.push("");
  }
  if (extra) section(`## 6. 추가 키워드: ${extra_keywords.join(", ")}`, dedupe(extra.articles));

  // 지역지 vs 전국지
  const local = allArts.filter((a) => LOCAL_PRESS.has(a.provider)).length;
  lines.push(`## ${extra ? 7 : 6}. 보도 매체 구성`, `- 지역 언론 ${fmt(local)}건 · 그 밖 ${fmt(allArts.length - local)}건(중복 제거 후)`, `- 상위 매체: ${byProvider(allArts).slice(0, 8).map(([p, n]) => `${p} ${n}`).join(", ")}`);
  lines.push("", "> 보고서 작성 시: 핵심 요약 → 도의회 → 도정 → 쟁점 순으로 개조식 정리하고, 사실관계는 원문 링크로 확인하세요.");
  return lines.join("\n") + footer(c, src);
}

// ================================================================ 6. 분야별 언론보도 브리핑
export async function sectorBriefing(c, args) {
  const { sector, keywords = [], region = "경남", providers = [], limit = 20, source = "auto" } = args;
  const { from, to } = period(args, 7);
  const key = sector ? resolveSector(sector) : null;
  const terms = [...new Set([...(key ? SECTORS[key] : []), ...keywords])];
  if (!terms.length) throw new Error(`분야를 찾지 못했습니다. 다음 중에서 고르거나 keywords를 직접 넣으세요.\n${sectorGuide()}`);
  const prov = expandProviders(providers);
  const src = c.pickSource(source);
  const prefix = region && region !== "전국" ? region : "";
  const r = await multiSearch(c, terms.slice(0, 8), { prefix, from, to, providers: prov, limit: Math.max(limit * 3, 60), source: src, perTerm: 20 });
  const arts = dedupe(r.articles);
  const name = key || keywords.join(", ");
  const lines = [`# ${name} 분야 언론보도 (${region || "전국"}, ${from} ~ ${to})`, `- 검색어: ${r.query}`, `- 수집 ${arts.length}건`, ""];
  const kc = terms.map((t) => [t, arts.filter((a) => (a.title + a.summary).includes(t)).length]).filter(([, n]) => n).sort((a, b) => b[1] - a[1]);
  if (kc.length) lines.push(`**세부 키워드별 기사 수(표시분)**: ${kc.map(([t, n]) => `${t} ${n}`).join(", ")}`, "");
  const hot = termFreq(arts, { exclude: [...terms, region || ""], top: 10 });
  if (hot.length) lines.push(`**함께 많이 나온 말**: ${hot.map(([w, n]) => `${w}(${n})`).join(", ")}`, "");
  const sig = arts.filter((a) => signalsOf(a.title).length);
  if (sig.length) {
    lines.push("## 쟁점 신호 기사");
    lines.push(...sig.slice(0, 5).map((a) => articleLine(a, { showSummary: false }) + ` · ${signalsOf(a.title).join(", ")}`), "");
  }
  lines.push("## 주요 기사");
  const sorted = arts.sort((a, b) => (b.dup || 1) - (a.dup || 1) || (b.published_at || "").localeCompare(a.published_at || ""));
  lines.push(...sorted.slice(0, limit).map((a) => articleLine(a) + (a.dup > 1 ? ` · 동일 보도 ${a.dup}개 사` : "")));
  if (!arts.length) lines.push("- 보도 없음");
  return lines.join("\n") + footer(c, src);
}

// ================================================================ 7. 보도 모니터링(전기 대비)
export async function coverageMonitor(c, args) {
  const { keywords = [], providers = [], compare = true, source = "auto", limit = 10 } = args;
  if (!keywords.length) throw new Error("keywords에 모니터링할 대상(예: 경남도의회, 행정사무감사, 특정 사업명)을 넣으세요.");
  const { from, to } = period(args, 7);
  const n = daysBetween(from, to);
  const pFrom = addDays(from, -n), pTo = addDays(from, -1);
  const prov = expandProviders(providers);
  const src = c.pickSource(source);
  const rows = [];
  const details = [];
  for (const k of keywords.slice(0, 10)) {
    const cur = await c.search({ query: k, from, to, providers: prov, limit: 300, source: src });
    const curArts = dedupe(cur.articles);
    const curN = curArts.length;
    let prevN = null;
    if (compare) {
      try {
        const prev = await c.search({ query: k, from: pFrom, to: pTo, providers: prov, limit: 300, source: src });
        prevN = dedupe(prev.articles).length;
      } catch { prevN = null; }
    }
    const local = curArts.filter((a) => LOCAL_PRESS.has(a.provider)).length;
    const sig = curArts.filter((a) => signalsOf(a.title).length);
    rows.push({ k, curN, prevN, local, sig: sig.length, shown: curArts.length });
    details.push({ k, arts: curArts, sig });
  }
  const chg = (a, b) => (b === null ? "-" : b === 0 ? (a ? "신규" : "0") : `${a >= b ? "+" : ""}${Math.round(((a - b) / b) * 100)}%`);
  const lines = [`# 언론보도 모니터링 (${from} ~ ${to}${compare ? `, 비교 ${pFrom} ~ ${pTo}` : ""})`, ""];
  lines.push(`| 대상 | 이번 기간 | ${compare ? "직전 기간 | 증감 | " : ""}지역언론(표시분) | 쟁점 신호 |`, `|---|---:|${compare ? "---:|---:|" : ""}---:|---:|`);
  for (const r of rows) lines.push(`| ${r.k} | ${fmt(r.curN)} | ${compare ? `${r.prevN === null ? "-" : fmt(r.prevN)} | ${chg(r.curN, r.prevN)} | ` : ""}${r.local}/${r.shown} | ${r.sig} |`);
  lines.push("");
  for (const d of details) {
    lines.push(`## ${d.k}`);
    if (d.sig.length) lines.push(`- 쟁점 신호: ${d.sig.slice(0, 3).map((a) => `「${cut(a.title, 40)}」(${a.provider})`).join(", ")}`);
    lines.push(...d.arts.slice(0, limit).map((a) => articleLine(a, { showSummary: false })));
    if (!d.arts.length) lines.push("- 보도 없음");
    lines.push("");
  }
  lines.push("> 네이버·구글은 수집 한도가 있어 직전 기간 건수가 실제보다 적을 수 있습니다. 증감률은 방향 참고용입니다.");
  return lines.join("\n") + footer(c, src);
}

export async function sourceStatus(c) {
  const lines = ["## 언론보도 출처 설정 상태", ""];
  lines.push(`- 네이버 뉴스 검색 API(NAVER API HUB, 권장): ${c.hasNaver ? "설정됨" : "미설정 — 네이버 클라우드 NAVER API HUB에서 앱을 등록하면 받습니다"}`);
  lines.push(`- 구글 뉴스 RSS: ${c.hasGoogle ? "사용(키 불필요)" : "끔"}`);
  lines.push(`- 지금 기본으로 쓰는 출처: **${(() => { try { return c.sourceLabel(c.pickSource("auto")); } catch (e) { return e.message; } })()}**`);
  lines.push("", "### 언론사 묶음(providers에 이름으로 넣을 수 있음)", pressGuide(), "", "### 분야(sector)", sectorGuide());
  return lines.join("\n");
}
