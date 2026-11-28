// 언론보도 수집 핵심 모듈: 네이버 뉴스 검색 API(NAVER API HUB)·구글 뉴스 RSS(기본, 무료) + 빅카인즈 Open API(선택, 유료)
// fetch만 사용한다. 모든 검색 결과는 공통 기사 형식(Article)으로 바꿔 돌려준다.
//
// Article = { id, title, summary, content, provider, published_at(YYYY-MM-DD), datetime, url,
//             category[], byline, source: "bigkinds"|"naver"|"google" }

export const BIGKINDS_DEFAULT_BASE = "https://tools.kinds.or.kr";
export const BIGKINDS_LEGACY_BASE = "http://tools.kinds.or.kr:8888";

// 빅카인즈 Open API 엔드포인트(공개 매뉴얼·활용 코드로 확인한 경로)
export const EP = {
  NEWS: "/search/news",            // 뉴스 검색·뉴스 조회(news_ids)
  ISSUE: "/issue_ranking",         // 오늘의 이슈(이슈 랭킹)
  WORD_CLOUD: "/word_cloud",       // 연관어 분석
  TIME_LINE: "/time_line",         // 키워드 트렌드
  QUERY_RANK: "/query_rank",       // 인기 검색어
  QUOTATION: "/search/quotation",  // 뉴스 인용문 검색
  TODAY_KEYWORD: "/today_category_keyword", // 오늘의 키워드
  FEATURE: "/feature",             // 특성 추출
  KEYWORD: "/keyword",             // 키워드 추출
};

export const NAVER_HUB = "https://naverapihub.apigw.ntruss.com/search/v1/news";
export const NAVER_LEGACY = "https://openapi.naver.com/v1/search/news.json";

export const NEWS_FIELDS = [
  "byline", "category", "category_incident", "provider_news_id", "provider_link_page",
  "hilight", "images", "subject_info",
];

const UA = "Mozilla/5.0 (compatible; press-briefing-mcp/1.0)";

export class NewsClient {
  constructor({
    bigkindsKey = "", bigkindsBase = "", naverId = "", naverSecret = "",
    fetchImpl = globalThis.fetch, timeoutMs = 20000, disableGoogle = false,
  } = {}) {
    this.bigkindsKey = (bigkindsKey || "").trim();
    this.bigkindsBase = (bigkindsBase || BIGKINDS_DEFAULT_BASE).trim().replace(/\/+$/, "");
    this.naverId = (naverId || "").trim();
    this.naverSecret = (naverSecret || "").trim();
    this.fetch = fetchImpl;
    this.timeoutMs = timeoutMs;
    this.disableGoogle = disableGoogle;
    this.cache = new Map();
    this.cacheTtlMs = 10 * 60 * 1000;
  }

  get hasBigkinds() { return !!this.bigkindsKey; }
  get hasNaver() { return !!(this.naverId && this.naverSecret); }
  get hasGoogle() { return !this.disableGoogle; }

  /** 사용할 검색 출처. auto면 빅카인즈 > 네이버 > 구글 순. */
  pickSource(source = "auto") {
    if (source === "bigkinds") {
      if (!this.hasBigkinds) throw new Error("빅카인즈 API 키(유료)가 설정되어 있지 않습니다. source를 auto로 두면 네이버·구글 뉴스로 검색합니다.");
      return "bigkinds";
    }
    if (source === "naver") {
      if (!this.hasNaver) throw new Error("네이버 검색 API Client ID/Secret이 설정되어 있지 않습니다. 확장 프로그램 설정에서 넣거나 source를 auto로 두세요(구글 뉴스 사용).");
      return "naver";
    }
    if (source === "google") return "google";
    if (this.hasBigkinds) return "bigkinds";
    if (this.hasNaver) return "naver";
    if (this.hasGoogle) return "google";
    throw new Error("사용 가능한 뉴스 출처가 없습니다. 네이버 검색 API 키를 설정하세요.");
  }

  sourceLabel(src) {
    return { bigkinds: "빅카인즈(한국언론진흥재단)", naver: "네이버 뉴스 검색 API(API HUB)", google: "구글 뉴스 RSS" }[src] || src;
  }

  async request(url, init = {}) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), this.timeoutMs);
    try {
      const res = await this.fetch(url, { ...init, signal: ctrl.signal });
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status} ${text.slice(0, 200)}`);
      return text;
    } catch (e) {
      if (e.name === "AbortError") throw new Error(`응답 시간 초과(${Math.round(this.timeoutMs / 1000)}초): ${url.split("?")[0]}`);
      throw e;
    } finally {
      clearTimeout(t);
    }
  }

  cached(key, fn) {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < this.cacheTtlMs) return hit.value;
    const p = fn().then((v) => v, (e) => { this.cache.delete(key); throw e; });
    this.cache.set(key, { at: Date.now(), value: p });
    return p;
  }

  // ------------------------------------------------------------ 빅카인즈
  /** 빅카인즈 호출. return_object를 돌려준다. */
  async bigkinds(endpoint, argument = {}) {
    if (!this.hasBigkinds) throw new Error("이 기능은 유료 빅카인즈 API 키가 있어야 합니다. 키 없이 쓰려면 search_news·keyword_trend·related_words·issue_ranking처럼 네이버·구글 뉴스로 동작하는 도구를 쓰세요.");
    const body = JSON.stringify({ access_key: this.bigkindsKey, argument });
    return this.cached("bk:" + endpoint + body, async () => {
      const bases = [this.bigkindsBase];
      if (this.bigkindsBase === BIGKINDS_DEFAULT_BASE) bases.push(BIGKINDS_LEGACY_BASE);
      let lastErr;
      for (const base of bases) {
        try {
          const text = await this.request(base + endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json", "User-Agent": UA },
            body,
          });
          let json;
          try { json = JSON.parse(text); } catch { throw new Error(`빅카인즈 응답을 해석하지 못했습니다: ${text.slice(0, 200)}`); }
          if (json.result !== 0 && json.result !== "0") {
            const why = json.reason || json.message || json.return_object?.message || JSON.stringify(json).slice(0, 200);
            const err = new Error(`빅카인즈 오류(result=${json.result}): ${why}`);
            err.fatal = true;
            throw err;
          }
          return json.return_object || {};
        } catch (e) {
          lastErr = e;
          if (e.fatal) throw e;
        }
      }
      throw lastErr;
    });
  }

  static bigkindsArticle(d) {
    const date = normDate(d.published_at || d.dateline || "");
    const cats = Array.isArray(d.category) ? d.category : d.category ? [d.category] : [];
    return {
      id: d.news_id || "",
      title: clean(d.title || ""),
      summary: clean(d.hilight || "").slice(0, 300),
      content: clean(d.content || ""),
      provider: d.provider || "",
      published_at: date,
      datetime: d.published_at || "",
      url: d.provider_link_page || "",
      category: cats,
      byline: (d.byline || "").replace(/\|/g, " ").trim(),
      source: "bigkinds",
    };
  }

  async bigkindsSearch({ query, from, to, providers = [], categories = [], sort = "date", limit = 50, offset = 0, byline }) {
    const argument = {
      query: query || "",
      published_at: { from, until: to },
      provider: providers,
      category: categories,
      category_incident: [],
      byline: byline || "",
      provider_subject: [],
      subject_info: [],
      subject_info1: [], subject_info2: [], subject_info3: [], subject_info4: [],
      sort: sort === "accuracy" ? { _score: "desc" } : { date: "desc" },
      hilight: 200,
      return_from: offset,
      return_size: limit,
      fields: NEWS_FIELDS,
    };
    const ro = await this.bigkinds(EP.NEWS, argument);
    const docs = ro.documents || [];
    return { total: Number(ro.total_hits) || docs.length, articles: docs.map(NewsClient.bigkindsArticle), exactTotal: true };
  }

  // ------------------------------------------------------------ 네이버
  /**
   * 네이버 뉴스 검색. 2026-07-31부터 신규 키는 NAVER API HUB(네이버 클라우드)에서만 발급된다.
   * HUB 주소를 먼저 쓰고, 인증 실패(401/403)면 옛 Developers 주소(2027-06-30까지 유지)로 다시 시도한다.
   */
  async naverPage(query, start, display = 100, sort = "date") {
    const qs = new URLSearchParams({ query, display: String(display), start: String(start), sort });
    return this.cached("nv:" + qs, async () => {
      const tries = [
        { url: `${NAVER_HUB}?${qs}&format=json`, headers: { "X-NCP-APIGW-API-KEY-ID": this.naverId, "X-NCP-APIGW-API-KEY": this.naverSecret } },
        { url: `${NAVER_LEGACY}?${qs}`, headers: { "X-Naver-Client-Id": this.naverId, "X-Naver-Client-Secret": this.naverSecret } },
      ];
      let firstErr;
      for (const t of tries) {
        try {
          const text = await this.request(t.url, { headers: { ...t.headers, "User-Agent": UA } });
          const json = JSON.parse(text);
          if (json.errorCode) throw new Error(`네이버 검색 오류 ${json.errorCode}: ${json.errorMessage || ""}`);
          if (json.error) throw new Error(`네이버 API HUB 오류 ${json.error.errorCode || ""}: ${json.error.message || ""}`);
          return json;
        } catch (e) {
          firstErr = firstErr || e;
          if (!/HTTP 40[13]/.test(e.message)) throw e;
        }
      }
      throw new Error(`네이버 인증 실패: ${firstErr.message.slice(0, 160)} — 네이버 클라우드 NAVER API HUB에서 발급한 Client ID/Secret인지, 앱에 '검색' API를 넣었는지 확인하세요.`);
    });
  }

  static naverArticle(it) {
    const d = it.pubDate ? new Date(it.pubDate) : null;
    const url = it.originallink || it.link || "";
    return {
      id: url,
      title: clean(it.title || ""),
      summary: clean(it.description || ""),
      content: "",
      provider: providerFromUrl(url),
      published_at: d && !isNaN(d) ? kstDate(d) : "",
      datetime: it.pubDate || "",
      url,
      naver_url: it.link && it.link.includes("naver.com") ? it.link : "",
      category: [],
      byline: "",
      source: "naver",
    };
  }

  /** 네이버는 기간 필터가 없어 최신순으로 받아 기간 밖이 나오면 멈춘다(최대 1,000건). */
  async naverSearch({ query, from, to, limit = 50, sort = "date" }) {
    const out = [];
    let total = 0;
    let reachedEnd = false;
    for (let start = 1; start <= 1000; start += 100) {
      const json = await this.naverPage(query, start, 100, sort === "accuracy" ? "sim" : "date");
      total = Number(json.total) || 0;
      const items = (json.items || []).map(NewsClient.naverArticle);
      if (!items.length) { reachedEnd = true; break; }
      for (const a of items) {
        if (sort !== "accuracy" && a.published_at && from && a.published_at < from) { reachedEnd = true; break; }
        if (inRange(a.published_at, from, to)) out.push(a);
      }
      if (reachedEnd || out.length >= limit || start + 100 > total) break;
    }
    return { total: out.length, articles: out.slice(0, limit), exactTotal: reachedEnd, apiTotal: total };
  }

  // ------------------------------------------------------------ 구글 뉴스 RSS
  async googleSearch({ query, from, to, limit = 50 }) {
    let q = query || "";
    if (from) q += ` after:${addDays(from, -1)}`;
    if (to) q += ` before:${addDays(to, 1)}`;
    const u = new URL("https://news.google.com/rss/search");
    u.searchParams.set("q", q.trim());
    u.searchParams.set("hl", "ko");
    u.searchParams.set("gl", "KR");
    u.searchParams.set("ceid", "KR:ko");
    const xml = await this.cached("gg:" + u, () => this.request(u.toString(), { headers: { "User-Agent": UA } }));
    const items = parseRss(xml).map((it) => {
      const d = it.pubDate ? new Date(it.pubDate) : null;
      let title = it.title;
      let provider = it.source || "";
      if (provider && title.endsWith(" - " + provider)) title = title.slice(0, -(" - " + provider).length);
      return {
        id: it.link, title: clean(title), summary: "", content: "", provider,
        published_at: d && !isNaN(d) ? kstDate(d) : "", datetime: it.pubDate || "",
        url: it.link, category: [], byline: "", source: "google",
      };
    }).filter((a) => inRange(a.published_at, from, to));
    items.sort((a, b) => (b.datetime && a.datetime ? new Date(b.datetime) - new Date(a.datetime) : 0));
    return { total: items.length, articles: items.slice(0, limit), exactTotal: items.length < 100 };
  }

  // ------------------------------------------------------------ 통합 검색
  /**
   * 출처를 골라 검색. providers/categories 필터는 빅카인즈에서는 API로, 그 밖에는 결과를 걸러서 적용.
   * 반환: { source, total, articles, exactTotal, note }
   */
  async search({ query, from, to, providers = [], categories = [], limit = 50, sort = "date", source = "auto", offset = 0, byline }) {
    const src = this.pickSource(source);
    let r;
    if (src === "bigkinds") {
      r = await this.bigkindsSearch({ query, from, to, providers, categories, sort, limit, offset, byline });
    } else {
      const fetchN = providers.length ? Math.max(limit * 4, 200) : limit;
      const plainQ = toPlainQuery(query);
      r = src === "naver"
        ? await this.naverSearch({ query: plainQ, from, to, limit: fetchN, sort })
        : await this.googleSearch({ query: googleQuery(query), from, to, limit: fetchN });
      if (providers.length) {
        r.articles = r.articles.filter((a) => providers.some((p) => samePress(a.provider, p)));
        r.total = r.articles.length;
        r.exactTotal = false;
      }
      r.articles = r.articles.slice(0, limit);
    }
    return { source: src, ...r };
  }
}

// ---------------------------------------------------------------- 질의어 변환
// 빅카인즈 질의 문법: 공백·AND, OR(|), NOT(-), "구문". 대안 출처용으로 바꾼다.
export function toPlainQuery(q = "") {
  return String(q).replace(/\s+AND\s+/gi, " ").replace(/\s+OR\s+/gi, " | ").trim();
}
export function googleQuery(q = "") {
  return String(q).replace(/\s+AND\s+/gi, " ").replace(/\s*\|\s*/g, " OR ").trim();
}
/** 여러 키워드를 OR로 묶는다. 빅카인즈는 'A OR B'를 지원한다. */
export function orQuery(words) {
  const ws = words.filter(Boolean).map((w) => (/\s/.test(w) ? `"${w}"` : w));
  return ws.length > 1 ? "(" + ws.join(" OR ") + ")" : ws[0] || "";
}

// ---------------------------------------------------------------- 언론사 판별
const DOMAIN_PRESS = {
  "knnews.co.kr": "경남신문", "idomin.com": "경남도민일보", "gnnews.co.kr": "경남일보",
  "kookje.co.kr": "국제신문", "busan.com": "부산일보", "iusm.co.kr": "울산매일", "ksilbo.co.kr": "경상일보",
  "knn.co.kr": "KNN", "gnmaeil.com": "경남매일", "gnmaeil.kr": "경남매일", "sedaily.com": "서울경제",
  "khan.co.kr": "경향신문", "kmib.co.kr": "국민일보", "donga.com": "동아일보", "munhwa.com": "문화일보",
  "seoul.co.kr": "서울신문", "segye.com": "세계일보", "chosun.com": "조선일보", "joongang.co.kr": "중앙일보",
  "hani.co.kr": "한겨레", "hankookilbo.com": "한국일보", "mk.co.kr": "매일경제", "mt.co.kr": "머니투데이",
  "asiae.co.kr": "아시아경제", "ajunews.com": "아주경제", "fnnews.com": "파이낸셜뉴스", "hankyung.com": "한국경제",
  "heraldcorp.com": "헤럴드경제", "edaily.co.kr": "이데일리", "yna.co.kr": "연합뉴스", "newsis.com": "뉴시스",
  "news1.kr": "뉴스1", "kbs.co.kr": "KBS", "imbc.com": "MBC", "mbc.co.kr": "MBC", "sbs.co.kr": "SBS",
  "ytn.co.kr": "YTN", "jtbc.co.kr": "JTBC", "mbn.co.kr": "MBN", "ichannela.com": "채널A", "tvchosun.com": "TV조선",
  "ohmynews.com": "오마이뉴스", "pressian.com": "프레시안", "nocutnews.co.kr": "노컷뉴스", "etnews.com": "전자신문",
  "dt.co.kr": "디지털타임스", "newspim.com": "뉴스핌", "mnews.co.kr": "MBC경남",
};
export function providerFromUrl(url) {
  try {
    const h = new URL(url).hostname.replace(/^(www|m|news|n)\./, "");
    for (const [d, name] of Object.entries(DOMAIN_PRESS)) if (h === d || h.endsWith("." + d)) return name;
    return h;
  } catch { return ""; }
}
export function samePress(a = "", b = "") {
  const n = (s) => s.replace(/\s|\(.*?\)/g, "").toLowerCase();
  return n(a) === n(b) || (n(a) && n(b) && (n(a).includes(n(b)) || n(b).includes(n(a))));
}

// ---------------------------------------------------------------- 텍스트 유틸
export function clean(s) {
  return decodeHtml(String(s)).replace(/\s+/g, " ").trim();
}
export function decodeHtml(s) {
  return String(s)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&middot;/g, "·")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&amp;/g, "&");
}
export function parseRss(xml) {
  const items = [];
  const re = /<item>([\s\S]*?)<\/item>/g;
  let m;
  const tag = (block, name) => {
    const r = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`));
    return r ? decodeHtml(r[1]).trim() : "";
  };
  while ((m = re.exec(xml))) {
    const b = m[1];
    items.push({ title: tag(b, "title"), link: tag(b, "link"), pubDate: tag(b, "pubDate"), source: tag(b, "source"), description: tag(b, "description") });
  }
  return items;
}

// ---------------------------------------------------------------- 날짜 유틸(한국시간)
export function kstDate(d) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(d);
}
export function todayKST() { return kstDate(new Date()); }
export function addDays(ymd, n) {
  const d = new Date(ymd + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function normDate(s) {
  if (!s) return "";
  const t = String(s).trim().replace(/[.\/]/g, "-");
  if (/^\d{8}/.test(t)) return `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}`;
  return t.slice(0, 10);
}
export function inRange(d, from, to) {
  if (!from && !to) return true;
  d = normDate(d);
  if (!d) return false;
  return (!from || d >= from) && (!to || d <= to);
}
export function daysBetween(from, to) {
  return Math.round((new Date(to + "T00:00:00Z") - new Date(from + "T00:00:00Z")) / 86400000) + 1;
}
