// 가짜 응답으로 모든 도구를 돌려 보는 점검 스크립트: node test/mock.test.js
import { NewsClient } from "../src/api.js";
import * as T from "../src/tools.js";

const titles = ["경남도의회 행정사무감사 돌입… 출자출연기관 부실 비판", "경남도 내년 예산안 12조 편성", "창원 산업단지 조선 수주 증가", "경남 돌봄 공백 논란", "경남교육청 늘봄학교 확대", "낙동강 녹조 경남 비상"];
const press = ["경남신문", "경남도민일보", "경남일보", "KBS", "한겨레", "조선일보"];

const fakeFetch = async (url, init = {}) => {
  const u = new URL(url);
  const ok = (body) => ({ ok: true, status: 200, text: async () => (typeof body === "string" ? body : JSON.stringify(body)) });
  const deny = (body) => ({ ok: false, status: 401, text: async () => JSON.stringify(body) });
  if (u.host === "naverapihub.apigw.ntruss.com" || u.host === "openapi.naver.com") {
    const hdr = init.headers || {};
    if (u.host === "naverapihub.apigw.ntruss.com" && hdr["X-NCP-APIGW-API-KEY-ID"] !== "id") return deny({ error: { errorCode: "200", message: "Authentication Failed" } });
    if (u.host === "openapi.naver.com" && hdr["X-Naver-Client-Id"] !== "old") return deny({});
    const start = +u.searchParams.get("start");
    const q = u.searchParams.get("query");
    const items = start > 300 ? [] : Array.from({ length: 100 }, (_, i) => {
      const k = start - 1 + i;
      const dt = new Date(Date.now() - k * 3 * 3600 * 1000);
      return { title: `<b>${q}</b> ${titles[k % titles.length]}`, originallink: ["https://www.knnews.co.kr/a", "https://www.idomin.com/b", "https://news.kbs.co.kr/c", "https://www.hani.co.kr/d"][k % 4] + k, link: "https://n.news.naver.com/x" + k, description: "요약 " + q, pubDate: dt.toUTCString() };
    });
    return ok({ lastBuildDate: new Date().toUTCString(), total: 300, start, display: 100, items });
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

const nv = new NewsClient({ naverId: "id", naverSecret: "sec", fetchImpl: fakeFetch });
const gg = new NewsClient({ fetchImpl: fakeFetch });
const nvOld = new NewsClient({ naverId: "old", naverSecret: "sec", fetchImpl: fakeFetch });
const nvBad = new NewsClient({ naverId: "bad", naverSecret: "sec", fetchImpl: fakeFetch });

for (const [label, c] of [["네이버", nv], ["구글", gg]]) {
  await run(`${label}/briefing`, () => T.gyeongnamBriefing(c, { period_type: "weekly", extra_keywords: ["행정사무감사"] }));
  await run(`${label}/sector`, () => T.sectorBriefing(c, { sector: "복지", days: 7 }));
  await run(`${label}/monitor`, () => T.coverageMonitor(c, { keywords: ["경남도의회", "가덕도신공항"], days: 7 }));
  await run(`${label}/search`, () => T.searchNews(c, { keyword: "경남 돌봄", days: 7, providers: ["경남지역지"] }));
  await run(`${label}/issue`, () => T.issueRanking(c, {}));
  await run(`${label}/trend`, () => T.keywordTrend(c, { keywords: ["지방소멸", "생활인구"], days: 7 }));
  await run(`${label}/related`, () => T.relatedWords(c, { keyword: "지방재정", days: 7 }));
}
await run("네이버 옛 키 대체", () => T.searchNews(nvOld, { keyword: "경남", days: 3 }));
try { await T.searchNews(nvBad, { keyword: "x" }); fails++; console.log("!!!!! 잘못된 네이버 키가 성공함"); } catch (e) { console.log("\n네이버 잘못된 키 안내 OK:", e.message); }
await run("상태/네이버", () => T.sourceStatus(nv));
await run("상태/구글", () => T.sourceStatus(gg));
console.log(`\n실패 ${fails}건`);
process.exit(fails ? 1 : 0);
