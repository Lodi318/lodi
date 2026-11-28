#!/usr/bin/env node
// 언론보도 브리핑 MCP 서버(네이버·구글 뉴스 기본, 빅카인즈 선택) (경상남도의회 정책지원관 보고용)
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { NewsClient } from "./api.js";
import * as T from "./tools.js";

const env = (k) => {
  const v = (process.env[k] || "").trim();
  return v.startsWith("${") ? "" : v; // 설치 화면에서 비워 둔 선택 항목
};
const client = new NewsClient({
  bigkindsKey: env("BIGKINDS_API_KEY"),
  bigkindsBase: env("BIGKINDS_BASE_URL"),
  naverId: env("NAVER_CLIENT_ID"),
  naverSecret: env("NAVER_CLIENT_SECRET"),
  disableGoogle: env("DISABLE_GOOGLE_NEWS") === "true",
});

const VERSION = "1.2.0";
const server = new McpServer({ name: "bigkinds-press", version: VERSION });

const date = z.string().regex(/^\d{4}-?\d{2}-?\d{2}$/).optional().describe("YYYY-MM-DD");
const providers = z.array(z.string()).default([]).describe("언론사 이름 또는 묶음. 묶음: 경남지역지, 부울경, 중앙지, 경제지, 방송, 전국. 예: ['경남지역지'], ['경남신문','KBS']");
const source = z.enum(["auto", "bigkinds", "naver", "google"]).default("auto").describe("뉴스 출처. auto는 설정된 것 중 빅카인즈(유료, 선택) > 네이버 > 구글 뉴스 순");
const days = (d, max = 90) => z.number().int().min(1).max(max).default(d).describe(`기간(일). 기본 ${d}`);

function register(name, title, description, shape, fn) {
  server.registerTool(
    name,
    { title, description, inputSchema: shape, annotations: { readOnlyHint: true, openWorldHint: true } },
    async (args) => {
      try {
        return { content: [{ type: "text", text: await fn(client, args) }] };
      } catch (e) {
        return { isError: true, content: [{ type: "text", text: `오류: ${e.message}` }] };
      }
    }
  );
}

register(
  "gyeongnam_press_briefing",
  "경남 언론보도 일일·주간 브리핑",
  "경상남도의회·경상남도(도정) 관련 보도와 분야별(지방재정·경제산업·복지·교육·환경·교통·안전·농해양수산·문화관광·인구청년 등) 경남 보도를 모아, 핵심 요약·주요 기사·쟁점 신호(논란·비판·반발)·매체 구성을 담은 개조식 브리핑을 만든다. '오늘 경남 언론 동향', '이번 주 도의회 관련 보도 정리' 같은 요청에 먼저 사용.",
  {
    period_type: z.enum(["daily", "weekly"]).default("daily").describe("daily=하루(기본 오늘), weekly=7일"),
    days: z.number().int().min(1).max(31).optional().describe("기간(일)을 직접 지정할 때"),
    end_date: date,
    sectors: z.array(z.string()).optional().describe("포함할 분야만 고를 때. 예: ['지방재정','복지보건']. 비우면 전 분야"),
    extra_keywords: z.array(z.string()).default([]).describe("따로 챙길 키워드. 예: ['행정사무감사','가덕도신공항']"),
    providers,
    per_section: z.number().int().min(2).max(20).default(6),
    source,
  },
  T.gyeongnamBriefing
);

register(
  "sector_press_briefing",
  "분야별 언론보도 브리핑",
  "분야(지방자치, 지방재정, 경제산업, 주력산업, 복지보건, 교육, 환경에너지, 건설교통, 안전소방, 농해양수산, 문화관광체육, 인구청년) 또는 직접 준 키워드로 경남(또는 전국) 보도를 모아 세부 키워드별 기사 수, 함께 나온 말, 쟁점 신호, 주요 기사를 정리한다.",
  {
    sector: z.string().optional().describe("분야 이름. 예: 복지, 지방재정, 교통"),
    keywords: z.array(z.string()).default([]).describe("분야 키워드에 더하거나 대신 쓸 키워드"),
    region: z.string().default("경남").describe("지역 한정어. '전국'이면 지역 제한 없음. 예: 경남, 창원, 전국"),
    days: days(7),
    end_date: date,
    from: date,
    to: date,
    providers,
    limit: z.number().int().min(5).max(100).default(20),
    source,
  },
  T.sectorBriefing
);

register(
  "coverage_monitor",
  "보도 모니터링(직전 기간 대비)",
  "여러 대상(기관·사업·정책·현안명)의 이번 기간 보도량과 직전 같은 길이 기간 대비 증감, 지역언론 비중, 쟁점 신호 기사를 한 표로 보여준다. 도정·도의회 관련 현안 감시, 행정사무감사 이슈 추적에 사용.",
  {
    keywords: z.array(z.string()).min(1).describe("모니터링 대상. 예: ['경남도의회','행정사무감사','경남 출자출연기관']"),
    days: days(7),
    end_date: date,
    from: date,
    to: date,
    compare: z.boolean().default(true),
    providers,
    limit: z.number().int().min(1).max(50).default(10).describe("대상별로 보여줄 기사 수"),
    source,
  },
  T.coverageMonitor
);

register(
  "search_news",
  "뉴스 검색",
  "키워드·기간·언론사로 뉴스를 검색한다(분류·기자 필터는 빅카인즈 전용). 질의 문법(AND, OR, NOT은 '-', 구문은 큰따옴표) 사용 가능. 예: '경남 AND (돌봄 OR 늘봄)'.",
  {
    keyword: z.string().describe("검색어"),
    days: days(7, 3650),
    end_date: date,
    from: date,
    to: date,
    providers,
    categories: z.array(z.string()).default([]).describe("빅카인즈 통합분류. 예: ['정치'], ['사회>지역'], ['지역>경남']"),
    byline: z.string().optional().describe("기자 이름(빅카인즈)"),
    sort: z.enum(["date", "accuracy"]).default("date"),
    limit: z.number().int().min(1).max(100).default(30),
    offset: z.number().int().min(0).default(0).describe("빅카인즈 결과 시작 위치(다음 쪽 보기)"),
    source,
  },
  T.searchNews
);

register(
  "get_news_detail",
  "기사 상세(빅카인즈)",
  "뉴스 검색 결과의 빅카인즈 기사 ID로 본문(제공 범위 내)·기자·분류·원문 링크를 가져온다. 유료 빅카인즈 키가 있을 때만 동작.",
  {
    news_ids: z.array(z.string()).min(1).max(20),
    max_chars: z.number().int().min(200).max(20000).default(3000),
  },
  T.newsDetail
);

register(
  "issue_ranking",
  "오늘의 이슈 랭킹",
  "그날 보도의 주요 이슈 후보를 순위로 보여준다. 기본(네이버·구글 뉴스)은 수집 기사 제목 빈출어로 집계하고, 유료 빅카인즈 키가 있으면 빅카인즈 군집 분석 이슈 랭킹(이슈명·핵심어·관련 기사 수·대표 기사)을 쓴다. 언론사 묶음(예: 경남지역지)으로 좁힐 수 있다.",
  {
    date: date,
    providers,
    top: z.number().int().min(1).max(30).default(10),
    with_articles: z.number().int().min(0).max(5).default(3).describe("이슈마다 붙일 대표 기사 수"),
    source,
  },
  T.issueRanking
);

register(
  "keyword_trend",
  "키워드 보도량 추이",
  "키워드(최대 6개)의 기간별 보도 건수를 일·월·연 단위로 비교한다. 예: 지방소멸 vs 생활인구 1년 월별 추이.",
  {
    keywords: z.array(z.string()).min(1).max(6),
    days: days(30, 3650),
    end_date: date,
    from: date,
    to: date,
    interval: z.enum(["day", "month", "year"]).default("day"),
    providers,
    categories: z.array(z.string()).default([]),
    source,
  },
  T.keywordTrend
);

register(
  "related_words",
  "연관어 분석",
  "키워드와 함께 보도되는 연관어를 가중치 순으로 보여준다(빅카인즈 TOPIC RANK). 기본(네이버·구글)은 수집 기사 제목·요약의 동시출현 빈도로 계산하고, 빅카인즈 키가 있으면 TOPIC RANK 가중치를 쓴다.",
  {
    keyword: z.string(),
    days: days(30, 3650),
    end_date: date,
    from: date,
    to: date,
    providers,
    categories: z.array(z.string()).default([]),
    top: z.number().int().min(5).max(100).default(30),
    source,
  },
  T.relatedWords
);

register(
  "search_quotations",
  "인용문(발언) 검색",
  "뉴스에 인용된 발언을 키워드·발언자로 찾는다. 예: '지방재정' 관련 행안부 장관·도지사 발언. 유료 빅카인즈 키가 있을 때만 동작.",
  {
    keyword: z.string().optional(),
    speaker: z.string().optional().describe("발언자 이름·직함 일부"),
    days: days(30, 3650),
    end_date: date,
    from: date,
    to: date,
    providers,
    limit: z.number().int().min(1).max(100).default(20),
  },
  T.searchQuotations
);

register(
  "popular_queries",
  "빅카인즈 인기 검색어",
  "기간 내 빅카인즈 이용자들이 많이 검색한 검색어 순위. 유료 빅카인즈 키가 있을 때만 동작.",
  { days: days(7, 90), end_date: date, from: date, to: date, top: z.number().int().min(1).max(100).default(20) },
  T.popularQueries
);

register(
  "today_keywords",
  "빅카인즈 오늘의 키워드",
  "빅카인즈 첫 화면의 분야별 오늘의 키워드. 유료 빅카인즈 키가 있을 때만 동작.",
  {},
  T.todayKeywords
);

register(
  "source_status",
  "출처 설정 상태·사용 안내",
  "빅카인즈·네이버·구글 뉴스 중 어떤 출처가 설정되어 있는지, 언론사 묶음과 분야 목록을 보여준다. 결과가 이상하거나 처음 쓸 때 확인용.",
  {},
  T.sourceStatus
);

register(
  "raw_bigkinds",
  "빅카인즈 원시 호출(고급)",
  "빅카인즈 Open API 엔드포인트를 argument를 그대로 넣어 호출한다. 예: endpoint '/keyword'(키워드 추출, argument {title, sub_title, content}), '/feature'(특성 추출). 다른 도구로 안 되는 경우에만 사용.",
  {
    endpoint: z.string().describe("예: /search/news, /issue_ranking, /word_cloud, /time_line, /keyword, /feature"),
    argument: z.record(z.string(), z.any()).default({}),
  },
  T.rawQuery
);

await server.connect(new StdioServerTransport());
console.error(`bigkinds-press MCP ${VERSION} 실행 중 (빅카인즈 ${client.hasBigkinds ? "키 있음" : "키 없음"}, 네이버 ${client.hasNaver ? "키 있음" : "키 없음"})`);
