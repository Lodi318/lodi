// 보고용 도구 로직. 모든 함수는 마크다운 문자열을 돌려준다.
import { EP, orQuery, todayKST, addDays, normDate, inRange, daysBetween, kstDate, parseRss } from "./api.js";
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
  const warn = src === "bigkinds" ? "" : src === "google"
    ? `\n> ℹ️ **${label}**로 수집했습니다(한 번에 최대 약 100건). 건수는 수집된 기사 기준이고 지역 언론 일부가 빠질 수 있습니다. 네이버 검색 API 키를 넣으면 더 많이 모읍니다.`
    : `\n> ℹ️ **${label}**로 수집했습니다. 건수는 수집된 기사 기준(질의당 최신 최대 1,000건)입니다.`;
  return `${warn}\n\n> 출처: ${label} · 조회일 ${todayKST()}(KST)${extra ? " · " + extra : ""}`;
}

export function articleLine(a, { showSummary = true } = {}) {
  const head = `- **${a.title || "(제목 없음)"}** — ${a.provider || "언론사 미상"}, ${a.published_at || "날짜 미상"}`;
  const link = a.url ? ` · [원문](${a.url})` : "";
  const id = a.source === "bigkinds" && a.id ? ` · ID ${a.id}` : "";
  const sum = showSummary && a.summary ? `\n  - ${cut(a.summary, 160)}` : "";
  return head + link + id + sum;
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
 * 빅카인즈면 OR 질의 1회, 대안 출처면 키워드별로 나눠 검색 후 합친다.
 * prefix가 있으면 모든 키워드에 AND로 건다(예: 지역어).
 */
async function multiSearch(c, terms, { prefix = "", from, to, providers = [], limit = 100, source = "auto", perTerm = 30 } = {}) {
  const src = c.pickSource(source);
  if (src === "bigkinds") {
    const q = [prefix ? orQuery(Array.isArray(prefix) ? prefix : [prefix]) : "", orQuery(terms)].filter(Boolean).join(" AND ");
    const r = await c.search({ query: q, from, to, providers, limit, source: src });
    return { ...r, query: q };
  }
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
  const { keyword, providers = [], categories = [], sort = "date", limit = 30, source = "auto", byline, offset = 0 } = args;
  const { from, to } = period(args, 7);
  const prov = expandProviders(providers);
  const r = await c.search({ query: keyword, from, to, providers: prov, categories, sort, limit, source, byline, offset });
  const arts = r.source === "bigkinds" ? r.articles : dedupe(r.articles);
  const lines = [
    `## 뉴스 검색: ${keyword || "(전체)"}`,
    `- 기간 ${from} ~ ${to}${prov.length ? ` · 언론사 ${prov.join(", ")}` : ""}${categories.length ? ` · 분류 ${categories.join(", ")}` : ""}`,
    `- ${r.source === "bigkinds" ? `전체 ${fmt(r.total)}건 중 ${arts.length}건 표시` : `수집 ${arts.length}건`}${r.source === "bigkinds" && offset ? ` (${offset + 1}번째부터)` : ""}`,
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

// ================================================================ 2. 기사 상세(빅카인즈)
export async function newsDetail(c, { news_ids = [], max_chars = 3000 }) {
  if (!news_ids.length) throw new Error("news_ids를 하나 이상 넣으세요(뉴스 검색 결과의 ID).");
  const ro = await c.bigkinds(EP.NEWS, { news_ids, fields: ["content", "byline", "category", "category_incident", "provider_link_page", "images"] });
  const docs = ro.documents || [];
  if (!docs.length) return "해당 ID의 기사를 찾지 못했습니다.";
  const out = docs.map((d) => {
    const a = c.constructor.bigkindsArticle(d);
    return [
      `## ${a.title}`,
      `- ${a.provider} · ${a.datetime || a.published_at}${a.byline ? ` · ${a.byline}` : ""}${a.category.length ? ` · 분류 ${a.category.join(", ")}` : ""}`,
      a.url ? `- 원문: ${a.url}` : "",
      "",
      cut(a.content, max_chars) || "(본문 없음)",
      "",
      "> 빅카인즈 제공 본문은 저작권상 일부(요약·앞부분)만 제공될 수 있습니다. 인용 시 원문 링크를 확인하세요.",
    ].filter((x) => x !== "").join("\n");
  });
  return out.join("\n\n---\n\n") + footer(c, "bigkinds");
}

// ================================================================ 3. 이슈 랭킹
export async function issueRanking(c, { date, providers = [], top = 10, with_articles = 3, source = "auto" }) {
  const d = normDate(date) || todayKST();
  const prov = expandProviders(providers);
  const src = c.pickSource(source);
  if (src !== "bigkinds") return issueRankingFallback(c, { date: d, providers: prov, top, src });

  const ro = await c.bigkinds(EP.ISSUE, { date: d, provider: prov });
  const topics = (ro.topics || []).slice(0, top);
  const lines = [`## 오늘의 이슈 랭킹 (${d}${prov.length ? ` · ${prov.join(", ")}` : " · 전체 언론사"})`, ""];
  if (!topics.length) return lines.concat("해당 날짜의 이슈 랭킹이 없습니다.").join("\n") + footer(c, src);
  // 대표 기사 제목을 뉴스 조회로 붙인다
  const ids = topics.flatMap((t) => (t.news_cluster || []).slice(0, with_articles));
  let docs = new Map();
  if (ids.length && with_articles > 0) {
    try {
      const r = await c.bigkinds(EP.NEWS, { news_ids: ids, fields: ["provider_link_page"] });
      docs = new Map((r.documents || []).map((x) => [x.news_id, c.constructor.bigkindsArticle(x)]));
    } catch { /* 제목 없이 진행 */ }
  }
  topics.forEach((t, i) => {
    const kws = String(t.topic_keyword || "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 8);
    lines.push(`### ${i + 1}. ${t.topic} (관련 기사 ${fmt((t.news_cluster || []).length)}건)`);
    if (kws.length) lines.push(`- 핵심어: ${kws.join(", ")}`);
    if (t.topic_content) lines.push(`- 요지: ${cut(clean1(t.topic_content), 200)}`);
    for (const id of (t.news_cluster || []).slice(0, with_articles)) {
      const a = docs.get(id);
      if (a) lines.push(`  - ${a.title} — ${a.provider}${a.url ? ` [원문](${a.url})` : ""}`);
    }
    lines.push("");
  });
  return lines.join("\n") + footer(c, src, "이슈 랭킹은 빅카인즈의 기사 군집 분석 결과");
}
const clean1 = (s) => String(s).replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();

async function issueRankingFallback(c, { date, providers, top, src }) {
  // 대안: 그날 수집 기사 제목의 빈출어를 이슈 후보로 본다.
  let arts = [];
  if (src === "google" && !providers.length) {
    try {
      const xml = await c.request("https://news.google.com/rss?hl=ko&gl=KR&ceid=KR:ko", { headers: { "User-Agent": "Mozilla/5.0" } });
      arts = parseRss(xml).map((it) => ({ title: it.title.replace(/ - [^-]+$/, ""), summary: "", provider: it.source, url: it.link, published_at: it.pubDate ? kstDate(new Date(it.pubDate)) : "" }));
    } catch { /* 아래 검색으로 */ }
  }
  if (!arts.length) {
    const r = await multiSearch(c, ["경남", "국회", "정부", "지자체"], { from: date, to: date, providers, limit: 200, source: src, perTerm: 50 });
    arts = r.articles;
  }
  arts = dedupe(arts);
  const terms = termFreq(arts, { top });
  const lines = [`## 이슈 후보(간이 집계) — ${date}`, "", "그날 수집한 기사의 **제목 빈출어**로 이슈 후보를 뽑았습니다(빅카인즈의 군집 기반 이슈 랭킹과는 다른 간이 방식).", ""];
  terms.forEach(([w, n], i) => {
    const ex = arts.filter((a) => a.title.includes(w)).slice(0, 2);
    lines.push(`${i + 1}. **${w}** (${n}건)`);
    for (const a of ex) lines.push(`   - ${a.title} — ${a.provider || ""}${a.url ? ` [원문](${a.url})` : ""}`);
  });
  return lines.join("\n") + footer(c, src);
}

// ================================================================ 4. 키워드 추이
export async function keywordTrend(c, args) {
  const { keywords = [], interval = "day", providers = [], categories = [], source = "auto" } = args;
  if (!keywords.length) throw new Error("keywords에 비교할 키워드를 하나 이상 넣으세요.");
  const { from, to } = period(args, 30);
  const prov = expandProviders(providers);
  const src = c.pickSource(source);
  const series = [];
  for (const k of keywords.slice(0, 6)) {
    if (src === "bigkinds") {
      const ro = await c.bigkinds(EP.TIME_LINE, {
        query: k, published_at: { from, until: to }, provider: prov, category: categories,
        category_incident: [], byline: "", provider_subject: [], subject_info: [], subject_info1: [], subject_info2: [], subject_info3: [], subject_info4: [],
        interval, normalize: "false",
      });
      const pts = (ro.time_line || []).map((p) => [labelDate(p.label || p.date), Number(p.hits ?? p.count ?? 0)]);
      series.push({ k, total: Number(ro.total_hits) || pts.reduce((s, [, n]) => s + n, 0), pts, exact: true });
    } else {
      const r = await c.search({ query: k, from, to, providers: prov, limit: 1000, source: src });
      const arts = dedupe(r.articles);
      const pts = bucket(byDate(arts), interval);
      series.push({ k, total: arts.length, pts, exact: false });
    }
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
  if (src !== "bigkinds") lines.push("", "> 네이버는 질의당 최신 1,000건, 구글은 약 100건까지만 주므로 기사가 많은 키워드는 오래된 구간이 실제보다 적게 잡힙니다. 긴 기간은 기간을 나눠 보거나 월별로 보세요.");
  return lines.join("\n") + footer(c, src);
}
function labelDate(l) {
  const s = String(l || "");
  if (/^\d{8}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  if (/^\d{6}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}`;
  return s;
}
function bucket(pairs, interval) {
  if (interval === "day") return pairs;
  const len = interval === "month" ? 7 : 4;
  const m = new Map();
  for (const [d, n] of pairs) m.set(d.slice(0, len), (m.get(d.slice(0, len)) || 0) + n);
  return [...m.entries()].sort();
}

// ================================================================ 5. 연관어
export async function relatedWords(c, args) {
  const { keyword, providers = [], categories = [], top = 30, source = "auto" } = args;
  if (!keyword) throw new Error("keyword가 필요합니다.");
  const { from, to } = period(args, 30);
  const prov = expandProviders(providers);
  const src = c.pickSource(source);
  const lines = [`## 연관어 분석: ${keyword} (${from} ~ ${to})`, ""];
  if (src === "bigkinds") {
    const ro = await c.bigkinds(EP.WORD_CLOUD, {
      query: keyword, published_at: { from, until: to }, provider: prov, category: categories,
      category_incident: [], byline: "", provider_subject: [], subject_info: [], subject_info1: [], subject_info2: [], subject_info3: [], subject_info4: [],
    });
    const nodes = (ro.nodes || []).filter((n) => n.name && n.name !== keyword).sort((a, b) => (b.weight || 0) - (a.weight || 0)).slice(0, top);
    if (!nodes.length) return lines.concat("연관어가 없습니다.").join("\n") + footer(c, src);
    lines.push("| 순위 | 연관어 | 가중치 |", "|---:|---|---:|");
    nodes.forEach((n, i) => lines.push(`| ${i + 1} | ${n.name} | ${Number(n.weight || 0).toFixed(2)} |`));
    lines.push("", "> 가중치는 빅카인즈 TOPIC RANK 기반 연관도(상대값)입니다.");
    return lines.join("\n") + footer(c, src);
  }
  const r = await c.search({ query: keyword, from, to, providers: prov, limit: 300, source: src });
  const arts = dedupe(r.articles);
  const terms = termFreq(arts, { exclude: [keyword], top });
  lines.push(`수집 기사 ${arts.length}건의 제목·요약 **동시출현 빈도**로 계산했습니다.`, "", "| 순위 | 연관어 | 출현 기사 수 |", "|---:|---|---:|");
  terms.forEach(([w, n], i) => lines.push(`| ${i + 1} | ${w} | ${n} |`));
  return lines.join("\n") + footer(c, src);
}

// ================================================================ 6. 인용문 검색(빅카인즈)
export async function searchQuotations(c, args) {
  const { keyword, speaker, providers = [], limit = 20 } = args;
  const { from, to } = period(args, 30);
  const prov = expandProviders(providers);
  const ro = await c.bigkinds(EP.QUOTATION, {
    query: keyword || "", published_at: { from, until: to }, provider: prov, category: [], category_incident: [],
    byline: "", provider_subject: [], subject_info: [], subject_info1: [], subject_info2: [], subject_info3: [], subject_info4: [],
    sort: { date: "desc" }, return_from: 0, return_size: speaker ? Math.max(limit * 5, 100) : limit,
  });
  let docs = ro.documents || [];
  if (speaker) docs = docs.filter((d) => String(d.source || "").includes(speaker));
  docs = docs.slice(0, limit);
  const lines = [`## 인용문 검색: ${keyword || ""}${speaker ? ` · 발언자 '${speaker}'` : ""} (${from} ~ ${to})`, `- 전체 ${fmt(ro.total_hits)}건 중 ${docs.length}건`, ""];
  for (const d of docs) lines.push(`- **${d.source || "발언자 미상"}**: “${cut(d.quotation, 200)}” — ${d.provider || ""}, ${normDate(d.published_at)}${d.news_id ? ` · ID ${d.news_id}` : ""}`);
  if (!docs.length) lines.push("인용문이 없습니다.");
  return lines.join("\n") + footer(c, "bigkinds");
}

// ================================================================ 7. 인기 검색어·오늘의 키워드(빅카인즈)
export async function popularQueries(c, args) {
  const { top = 20 } = args;
  const { from, to } = period(args, 7);
  const ro = await c.bigkinds(EP.QUERY_RANK, { from, until: to, offset: top });
  const qs = (ro.queries || []).slice(0, top);
  const lines = [`## 빅카인즈 인기 검색어 (${from} ~ ${to})`, "", "| 순위 | 검색어 | 검색 수 |", "|---:|---|---:|"];
  qs.forEach((q, i) => lines.push(`| ${i + 1} | ${q.query} | ${fmt(q.count)} |`));
  if (!qs.length) lines.push("| - | 결과 없음 | - |");
  return lines.join("\n") + footer(c, "bigkinds");
}

export async function todayKeywords(c) {
  const ro = await c.bigkinds(EP.TODAY_KEYWORD, {});
  const lines = [`## 빅카인즈 오늘의 키워드${ro.date ? ` (${labelDate(ro.date)})` : ""}`, ""];
  const cats = ro.cate_keyword || ro.category_keyword || ro.keywords || ro.cate_ratio || [];
  if (Array.isArray(cats) && cats.length) {
    for (const x of cats) {
      if (typeof x === "string") { lines.push(`- ${x}`); continue; }
      const name = x.category_name || x.category || x.name || x.word || "";
      const kw = x.keyword || x.keywords || x.word_list || x.ratio || x.weight || "";
      lines.push(`- **${name}**: ${Array.isArray(kw) ? kw.map((k) => (typeof k === "string" ? k : k.word || k.keyword || JSON.stringify(k))).join(", ") : kw}`);
    }
  } else lines.push("```json", JSON.stringify(ro, null, 2).slice(0, 3000), "```");
  return lines.join("\n") + footer(c, "bigkinds");
}

// ================================================================ 8. 경남 언론보도 브리핑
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
      const r = await multiSearch(c, SECTORS[s].slice(0, src === "bigkinds" ? 20 : 4), { prefix: src === "bigkinds" ? ["경남", "경상남도"] : "경남", from, to, providers: prov, limit: 60, source: src, perTerm: 15 });
      secResults.push({ s, r });
    } catch (e) { secResults.push({ s, r: null, err: e.message }); }
  }
  let extra = null;
  if (extra_keywords.length) extra = await multiSearch(c, extra_keywords, { from, to, providers: prov, limit: 80, source: src, perTerm: 20 });

  const cArts = dedupe(council.articles).filter((a) => src === "bigkinds" || /(경남|경상남도)\s?도의(회|원)/.test(a.title + " " + a.summary));
  const gArts = dedupe(gov.articles);
  const lines = [`# 경남 언론보도 ${title} 브리핑`, `- 기간: ${from === to ? from : `${from} ~ ${to}`}${prov.length ? ` · 언론사: ${prov.join(", ")}` : ""}`, ""];

  // 핵심 요약
  lines.push("## 1. 핵심 요약");
  lines.push(`- 도의회 관련 보도 **${fmt(src === "bigkinds" ? council.total : cArts.length)}건**, 도정 관련 **${fmt(src === "bigkinds" ? gov.total : gArts.length)}건**${src === "bigkinds" ? "" : "(수집 기준)"}`);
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
    lines.push(...sorted.slice(0, per_section).map((a) => articleLine(a, { showSummary: src === "bigkinds" }) + (a.dup > 1 ? ` · 동일 보도 ${a.dup}개 사` : "")));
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

// ================================================================ 9. 분야별 언론보도 브리핑
export async function sectorBriefing(c, args) {
  const { sector, keywords = [], region = "경남", providers = [], limit = 20, source = "auto" } = args;
  const { from, to } = period(args, 7);
  const key = sector ? resolveSector(sector) : null;
  const terms = [...new Set([...(key ? SECTORS[key] : []), ...keywords])];
  if (!terms.length) throw new Error(`분야를 찾지 못했습니다. 다음 중에서 고르거나 keywords를 직접 넣으세요.\n${sectorGuide()}`);
  const prov = expandProviders(providers);
  const src = c.pickSource(source);
  const prefix = region && region !== "전국" ? (src === "bigkinds" ? (region === "경남" ? ["경남", "경상남도"] : [region]) : region) : "";
  const r = await multiSearch(c, src === "bigkinds" ? terms : terms.slice(0, 8), { prefix, from, to, providers: prov, limit: Math.max(limit * 3, 60), source: src, perTerm: 20 });
  const arts = dedupe(r.articles);
  const name = key || keywords.join(", ");
  const lines = [`# ${name} 분야 언론보도 (${region || "전국"}, ${from} ~ ${to})`, `- 검색어: ${r.query}`, `- ${src === "bigkinds" ? `전체 ${fmt(r.total)}건` : `수집 ${arts.length}건`}`, ""];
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

// ================================================================ 10. 보도 모니터링(전기 대비)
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
    const cur = await c.search({ query: k, from, to, providers: prov, limit: src === "bigkinds" ? 100 : 300, source: src });
    const curArts = cur.source === "bigkinds" ? cur.articles : dedupe(cur.articles);
    const curN = cur.source === "bigkinds" ? cur.total : curArts.length;
    let prevN = null;
    if (compare) {
      try {
        const prev = await c.search({ query: k, from: pFrom, to: pTo, providers: prov, limit: src === "bigkinds" ? 1 : 300, source: src });
        prevN = prev.source === "bigkinds" ? prev.total : dedupe(prev.articles).length;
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
  if (src !== "bigkinds") lines.push("> 네이버·구글은 수집 한도가 있어 직전 기간 건수가 실제보다 적을 수 있습니다. 증감률은 방향 참고용입니다.");
  return lines.join("\n") + footer(c, src);
}

// ================================================================ 11. 원시 호출·상태
export async function rawQuery(c, { endpoint, argument = {} }) {
  const ep = endpoint.startsWith("/") ? endpoint : "/" + endpoint;
  const ro = await c.bigkinds(ep, argument);
  const s = JSON.stringify(ro, null, 2);
  return "```json\n" + (s.length > 12000 ? s.slice(0, 12000) + "\n…(생략)" : s) + "\n```" + footer(c, "bigkinds");
}

export async function sourceStatus(c) {
  const lines = ["## 언론보도 출처 설정 상태", ""];
  lines.push(`- 빅카인즈 API(유료, 선택): ${c.hasBigkinds ? `설정됨 (${c.bigkindsBase})` : "미설정 — 인용문·인기검색어·오늘의 키워드·기사 본문만 못 쓰고 나머지는 정상 동작"}`);
  lines.push(`- 네이버 뉴스 검색 API(무료, 권장): ${c.hasNaver ? "설정됨" : "미설정 — 네이버 클라우드 NAVER API HUB에서 앱을 등록하면 받습니다"}`);
  lines.push(`- 구글 뉴스 RSS: ${c.hasGoogle ? "사용(키 불필요)" : "끔"}`);
  lines.push(`- 지금 기본으로 쓰는 출처: **${(() => { try { return c.sourceLabel(c.pickSource("auto")); } catch (e) { return e.message; } })()}**`);
  lines.push("", "### 언론사 묶음(providers에 이름으로 넣을 수 있음)", pressGuide(), "", "### 분야(sector)", sectorGuide());
  return lines.join("\n");
}
