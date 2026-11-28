// 가짜 응답으로 모든 도구를 돌려 보는 점검 스크립트: node test/mock.test.js
import { NewsClient, todayKST, addDays } from "../src/api.js";
import * as T from "../src/tools.js";

const today = todayKST();
const d = (n) => addDays(today, -n);
const titles = ["경남도의회 행정사무감사 돌입… 출자출연기관 부실 비판", "경남도 내년 예산안 12조 편성", "창원 산업단지 조선 수주 증가", "경남 돌봄 공백 논란", "경남교육청 늘봄학교 확대", "낙동강 녹조 경남 비상"];
const press = ["경남신문", "경남도민일보", "경남일보", "KBS", "한겨레", "조선일보"];

function bkDocs(arg) {
  const n = arg.news_ids ? arg.news_ids.length : Math.min(arg.return_size || 10, 40);
  return Array.from({ length: n }, (_, i) => ({
    news_id: arg.news_ids ? arg.news_ids[i] : `0110${i}.2026${i}`,
    title: titles[i % titles.length], content: "본문 " + "가".repeat(50), hilight: `<b>${arg.query || "경남"}</b> 관련 요약 ${i}`,
    published_at: d(i % 7) + "T09:00:00.000+09:00", provider: press[i % press.length], category: ["사회>지역"],
    byline: "홍길동|기자|", provider_link_page: "https://example.com/" + i,
  }));
}
const fakeFetch = async (url, init = {}) => {
  const u = new URL(url);
  const ok = (body) => ({ ok: true, status: 200, text: async () => (typeof body === "string" ? body : JSON.stringify(body)) });
  if (u.host === "tools.kinds.or.kr") {
    const { access_key, argument: a } = JSON.parse(init.body);
    if (access_key !== "TEST") return ok({ result: 1, reason: "invalid key" });
    switch (u.pathname) {
      case "/search/news": return ok({ result: 0, return_object: { total_hits: 1234, documents: bkDocs(a) } });
      case "/issue_ranking": return ok({ result: 0, return_object: { topics: Array.from({ length: 12 }, (_, i) => ({ topic: "이슈 " + i, topic_rank: 100 - i, topic_keyword: "경남,예산,도의회", news_cluster: ["a" + i, "b" + i, "c" + i, "d" + i] })) } });
      case "/word_cloud": return ok({ result: 0, return_object: { nodes: [{ id: 1, name: a.query, level: 0, weight: 1 }, { id: 2, name: "예산", level: 1, weight: 0.8 }, { id: 3, name: "도의회", level: 1, weight: 0.6 }] } });
      case "/time_line": return ok({ result: 0, return_object: { total_hits: 70, time_line: Array.from({ length: 7 }, (_, i) => ({ label: d(i).replace(/-/g, ""), hits: 10 + i })) } });
      case "/query_rank": return ok({ result: 0, return_object: { queries: [{ date: today, query: "지방소멸", count: 50 }] } });
      case "/search/quotation": return ok({ result: 0, return_object: { total_hits: 2, documents: [{ news_id: "q1", published_at: d(1), provider: "경남신문", source: "도지사", quotation: "재정 건전성을 지키겠다" }, { news_id: "q2", published_at: d(2), provider: "KBS", source: "장관", quotation: "교부세 개편" }] } });
      case "/today_category_keyword": return ok({ result: 0, return_object: { date: today.replace(/-/g, ""), cate_keyword: [{ category_name: "정치", keyword: ["예산", "국회"] }] } });
    }
    return ok({ result: 1, reason: "unknown endpoint" });
  }
  if (u.host === "naverapihub.apigw.ntruss.com" || u.host === "openapi.naver.com") {
    const hdr = init.headers || {};
    if (u.host === "naverapihub.apigw.ntruss.com" && hdr["X-NCP-APIGW-API-KEY-ID"] !== "id") return { ok: false, status: 401, text: async () => JSON.stringify({ error: { errorCode: "200", message: "Authentication Failed" } }) };
    if (u.host === "openapi.naver.com" && hdr["X-Naver-Client-Id"] !== "old") return { ok: false, status: 401, text: async () => "{}" };
    const start = +u.searchParams.get("start");
    const q = u.searchParams.get("query");
    const items = start > 300 ? [] : Array.from({ length: 100 }, (_, i) => {
      const k = start - 1 + i;
      const dt = new Date(Date.now() - k * 3 * 3600 * 1000);
      return { title: `<b>${q}</b> ${titles[k % titles.length]}`, originallink: ["https://www.knnews.co.kr/a", "https://www.idomin.com/b", "https://news.kbs.co.kr/c", "https://www.hani.co.kr/d"][k % 4] + k, link: "https://n.news.naver.com/x" + k, description: "요약 " + q, pubDate: dt.toUTCString() };
    });
    return ok({ total: 300, items });
  }
  if (u.host === "news.google.com") {
    const items = Array.from({ length: 30 }, (_, i) => `<item><title>${titles[i % titles.length]} - ${press[i % press.length]}</title><link>https://news.google.com/rss/articles/${i}</link><pubDate>${new Date(Date.now() - i * 6 * 3600 * 1000).toUTCString()}</pubDate><source url="https://x">${press[i % press.length]}</source></item>`).join("");
    return ok(`<?xml version="1.0"?><rss><channel>${items}</channel></rss>`);
  }
  return { ok: false, status: 404, text: async () => "not found" };
};

const show = (n, s) => console.log(`\n===== ${n} (${s.length}자)\n` + s.slice(0, 700));
let fails = 0;
async function run(name, fn) {
  try { const s = await fn(); if (!s || s.length < 30) throw new Error("빈 결과"); show(name, s); }
  catch (e) { fails++; console.log(`\n!!!!! ${name} 실패: ${e.stack}`); }
}

const bk = new NewsClient({ bigkindsKey: "TEST", fetchImpl: fakeFetch });
const nv = new NewsClient({ naverId: "id", naverSecret: "sec", fetchImpl: fakeFetch });
const gg = new NewsClient({ fetchImpl: fakeFetch });
const nvOld = new NewsClient({ naverId: "old", naverSecret: "sec", fetchImpl: fakeFetch });
const nvBad = new NewsClient({ naverId: "bad", naverSecret: "sec", fetchImpl: fakeFetch });

for (const [label, c] of [["빅카인즈", bk], ["네이버", nv], ["구글", gg]]) {
  await run(`${label}/briefing`, () => T.gyeongnamBriefing(c, { period_type: "weekly", extra_keywords: ["행정사무감사"] }));
  await run(`${label}/sector`, () => T.sectorBriefing(c, { sector: "복지", days: 7 }));
  await run(`${label}/monitor`, () => T.coverageMonitor(c, { keywords: ["경남도의회", "가덕도신공항"], days: 7 }));
  await run(`${label}/search`, () => T.searchNews(c, { keyword: "경남 AND (돌봄 OR 늘봄)", days: 7, providers: ["경남지역지"] }));
  await run(`${label}/issue`, () => T.issueRanking(c, {}));
  await run(`${label}/trend`, () => T.keywordTrend(c, { keywords: ["지방소멸", "생활인구"], days: 7 }));
  await run(`${label}/related`, () => T.relatedWords(c, { keyword: "지방재정", days: 7 }));
}
await run("빅카인즈/detail", () => T.newsDetail(bk, { news_ids: ["x1"] }));
await run("빅카인즈/quote", () => T.searchQuotations(bk, { keyword: "재정", speaker: "도지사" }));
await run("빅카인즈/popular", () => T.popularQueries(bk, {}));
await run("빅카인즈/today", () => T.todayKeywords(bk));
await run("빅카인즈/raw", () => T.rawQuery(bk, { endpoint: "word_cloud", argument: { query: "경남" } }));
await run("네이버 옛 키 대체", () => T.searchNews(nvOld, { keyword: "경남", days: 3 }));
try { await T.searchNews(nvBad, { keyword: "x" }); fails++; console.log("!!!!! 잘못된 네이버 키가 성공함"); } catch (e) { console.log("네이버 잘못된 키 안내 OK:", e.message); }
await run("상태/구글", () => T.sourceStatus(gg));
// 키 없이 빅카인즈 전용 기능 → 안내 오류여야 함
try { await T.searchQuotations(gg, { keyword: "x" }); fails++; console.log("!!!!! 키 없는데 인용문이 성공함"); } catch (e) { console.log("\n키 없음 안내 OK:", e.message); }
// 잘못된 키 → 오류 메시지
try { await T.searchNews(new NewsClient({ bigkindsKey: "BAD", fetchImpl: fakeFetch }), { keyword: "x" }); fails++; } catch (e) { console.log("잘못된 키 안내 OK:", e.message); }
console.log(`\n실패 ${fails}건`);
process.exit(fails ? 1 : 0);
