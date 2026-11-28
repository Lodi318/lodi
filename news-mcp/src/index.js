#!/usr/bin/env node
// 언론보도 브리핑 MCP 서버(네이버 뉴스 검색 API + 구글 뉴스 RSS) (경상남도의회 정책지원관 보고용)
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
  naverId: env("NAVER_CLIENT_ID"),
  naverSecret: env("NAVER_CLIENT_SECRET"),
  disableGoogle: env("DISABLE_GOOGLE_NEWS") === "true",
});

const VERSION = "2.0.0";
const server = new McpServer({ name: "news-briefing", version: VERSION });

const date = z.string().regex(/^\d{4}-?\d{2}-?\d{2}$/).optional().describe("YYYY-MM-DD");
const providers = z.array(z.string()).default([]).describe("언론사 이름 또는 묶음. 묶음: 경남지역지, 부울경, 중앙지, 경제지, 방송, 전국. 예: ['경남지역지'], ['경남신문','KBS']");
const source = z.enum(["auto", "naver", "google"]).default("auto").describe("뉴스 출처. auto는 네이버 키가 있으면 네이버, 없으면 구글 뉴스");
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
  "키워드·기간·언론사로 뉴스를 검색한다. 여러 단어는 띄어 쓰고, 구문은 큰따옴표, 제외어는 '-'. 예: '경남 돌봄', '\"행정사무감사\" 경남'.",
  {
    keyword: z.string().describe("검색어"),
    days: days(7, 3650),
    end_date: date,
    from: date,
    to: date,
    providers,
    sort: z.enum(["date", "accuracy"]).default("date"),
    limit: z.number().int().min(1).max(100).default(30),
    source,
  },
  T.searchNews
);

register(
  "issue_ranking",
  "오늘의 이슈 랭킹",
  "그날 수집한 기사 제목에서 많이 나온 말로 주요 이슈 후보를 순위로 보여준다(대표 기사 포함). 언론사 묶음(예: 경남지역지)으로 좁힐 수 있다.",
  {
    date: date,
    providers,
    top: z.number().int().min(1).max(30).default(10),
    source,
  },
  T.issueRanking
);

register(
  "keyword_trend",
  "키워드 보도량 추이",
  "키워드(최대 6개)의 기간별 보도 건수(수집 기사 기준)를 일·월 단위로 비교한다. 예: 지방소멸 vs 생활인구 최근 한 달 일별 추이.",
  {
    keywords: z.array(z.string()).min(1).max(6),
    days: days(30, 3650),
    end_date: date,
    from: date,
    to: date,
    interval: z.enum(["day", "month", "year"]).default("day"),
    providers,
    source,
  },
  T.keywordTrend
);

register(
  "related_words",
  "연관어 분석",
  "키워드 기사 제목·요약에 함께 나온 말을 출현 기사 수 순으로 보여준다.",
  {
    keyword: z.string(),
    days: days(30, 3650),
    end_date: date,
    from: date,
    to: date,
    providers,
    top: z.number().int().min(5).max(100).default(30),
    source,
  },
  T.relatedWords
);

register(
  "source_status",
  "출처 설정 상태·사용 안내",
  "네이버 키가 설정되어 지금 어느 출처(네이버/구글 뉴스)로 검색하는지, 언론사 묶음과 분야 목록을 보여준다. 처음 쓸 때 확인용.",
  {},
  T.sourceStatus
);

await server.connect(new StdioServerTransport());
console.error(`news-briefing MCP ${VERSION} 실행 중 (네이버 ${client.hasNaver ? "키 있음" : "키 없음 → 구글 뉴스"})`);
