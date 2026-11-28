#!/usr/bin/env node
// 지방재정365 맞춤 MCP 서버 (경상남도의회 정책지원관 재정감시·보고용)
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { LofinClient } from "./api.js";
import * as T from "./tools.js";

const client = new LofinClient({ apiKey: process.env.LOFIN_API_KEY || process.env.LOFIN_KEY || "" });
const server = new McpServer({ name: "lofin365", version: "1.0.0" });

const region = z.string().default("경남").describe("자치단체. 예: 경남(=경남도 본청), 창원, 김해시, 경남 고성군, 부산, 경기 수원시");
const year = z.number().int().min(2008).max(2100).optional().describe("회계연도. 비우면 자료가 있는 최근 연도");
const indicatorNames = "재정자립도, 재정자립도_당초, 재정자립도_결산, 재정자주도, 재정자주도_결산, 채무비율, 채무잔액, 통합재정수지비율, 부채비율, 공기업부채비율, 출자출연금비율, 정책사업비중, 결산상잉여금, 잉여금비율, 기금현재액, 민자재정부담, 예비비비율, 세입규모";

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

register("budget_watch_report", "재정감시 종합 보고서",
  "자치단체의 재정을 납세자 관점에서 한 번에 점검하는 종합 보고서. 결론(주요 점검 포인트)→대안 방향→핵심 재정지표(비교군 순위)→결산상잉여금→채무·부채→기금→세부사업 집행부진 순으로 만든다. '경남 재정 점검해줘', '창원시 재정 보고서' 같은 요청에 먼저 사용.",
  { region, year, include_execution: z.boolean().default(true).describe("세부사업 집행 현황 포함(자료가 많아 느릴 수 있음)"), execution_threshold: z.number().min(1).max(100).default(50) },
  T.budgetWatchReport);

register("fiscal_profile", "재정 프로필(핵심 지표·비교군 순위)",
  "재정자립도·재정자주도·채무비율·통합재정수지비율·부채비율·결산상잉여금 비율·출자출연금 비율·정책사업 비중을 비교군(광역은 17개 시도, 시군은 같은 도 시군) 평균·순위와 함께 보여준다.",
  { region, year }, T.fiscalProfile);

register("indicator_trend", "재정지표 시계열(3~5년)",
  `재정지표를 여러 해에 걸쳐 보여주고 전년 대비 증감, 비교군 평균·순위를 붙인다. 지표: ${indicatorNames}`,
  { region, indicators: z.array(z.string()).default(["재정자립도", "재정자주도", "채무비율", "통합재정수지비율"]), from_year: year, to_year: year, with_peer_avg: z.boolean().default(true) },
  T.indicatorTrend);

register("compare_regions", "타 시도·시군 비교",
  `한 지표로 17개 시도 또는 한 도의 시군을 순위 매겨 비교한다. scope 예: '시도', '경남 시군', '전북 시군', '전국 군', '전국 시'. 지표: ${indicatorNames}`,
  { indicator: z.string().default("재정자립도"), year, scope: z.string().default("시도"), highlight: z.string().default("경남").describe("표에 ◀ 표시할 자치단체"), limit: z.number().int().min(1).max(250).default(40) },
  T.compareRegions);

register("expenditure_budget", "세출예산 분석(분야별·재원별)",
  "분야별 세출예산과 전년 대비 증감, 재원별 구성(국비·시도비·시군구비·지방채 등)과 국비 의존 분야를 보여준다. 국비 매칭 부담 점검에 사용.",
  { region, year }, T.expenditureBudget);

register("revenue_structure", "세입 구조",
  "회계별 세입예산, 재원별(지방세·세외수입·교부세·보조금·지방채 등) 세입결산 구성, 재정자립도·자주도를 보여준다.",
  { region, year }, T.revenueStructure);

const execOv = {
  name_field: z.string().optional().describe("고급: 세부사업명 칸 이름(자동 인식이 안 될 때)"),
  budget_field: z.string().optional().describe("고급: 예산현액 칸 이름"),
  spend_field: z.string().optional().describe("고급: 지출액 칸 이름"),
  dept_field: z.string().optional().describe("고급: 부서명 칸 이름"),
};

register("execution_status", "세부사업 집행 현황·집행률 저조 사업",
  "세부사업별 세출현황(매일 갱신)으로 전체 집행률, 분야·부서별 집행률, 집행률이 기준 미만인 사업과 지출 0원 사업을 잔액 큰 순으로 찾는다. 행정사무감사·추경 심사 자료에 사용.",
  { region, year, threshold: z.number().min(1).max(100).default(50).describe("저조 기준 집행률(%)"), min_budget_million: z.number().min(0).default(100).describe("이 금액(백만원) 이상 사업만"), keyword: z.string().optional().describe("사업명·부서·분야 키워드"), group_by: z.enum(["분야", "부문", "부서"]).default("분야"), limit: z.number().int().min(1).max(200).default(30), ...execOv },
  T.executionStatus);

register("repeated_underspend", "반복 불용·집행부진 사업 추적",
  "지난 3~5년 연말 기준 세부사업 집행률을 이어 보고, 집행률이 기준 미만인 해가 여러 번인 사업(반복 불용·과다편성 의심)을 찾는다. 예산·결산 심사의 감액·조건부 승인 근거로 사용.",
  { region, years: z.array(z.number().int()).optional().describe("비우면 최근 3개 완료 연도"), threshold: z.number().min(1).max(100).default(70), min_years: z.number().int().min(1).max(10).default(2), min_budget_million: z.number().min(0).default(100), include_current: z.boolean().default(false), limit: z.number().int().min(1).max(200).default(40), ...execOv },
  T.repeatedUnderspend);

register("settlement_summary", "결산 요약(잉여금·예산 대비 결산)",
  "연도별 세입·세출 결산과 결산상잉여금, 잉여금 비율을 비교군 평균과 함께 보고, 분야별 예산 대비 결산 비율로 불용이 많은 분야를 찾는다.",
  { region, from_year: year, to_year: year }, T.settlementSummary);

register("debt_report", "채무·부채 보고",
  "예산 대비 채무비율 추이(비교군 순위), 회계별 지방채 잔액, 자산 대비 부채, 통합부채, 지방공기업 부채, 민자사업(BTL·BTO) 재정부담을 보여준다.",
  { region, from_year: year, to_year: year }, T.debtReport);

register("fund_report", "기금 운용 점검",
  "기금별 전년말 현재액·조성·사용·연말 현재액과 사용률을 보고, 사용률이 낮아 쌓아두기가 의심되는 기금을 표시한다.",
  { region, year, from_year: year, low_use_rate: z.number().min(0).max(100).default(10) }, T.fundReport);

register("list_datasets", "지방재정365 자료코드 목록",
  "이 도구가 아는 지방재정365 자료코드와 칸 뜻, 비교에 쓰는 지표 이름을 보여준다.",
  { category: z.string().optional().describe("세출예산, 세출집행, 세입, 재정지표, 결산, 채무, 기금, 공시, 기타") }, T.listDatasets);

register("inspect_dataset", "자료 구조 살펴보기",
  "자료코드의 칸 이름·뜻·예시 값을 보여준다. 새 자료를 쓰거나 칸 이름을 확인할 때 사용.",
  { code: z.string(), year, region: z.string().default("경남") }, T.inspectDataset);

register("query_dataset", "지방재정365 자료 직접 조회(고급)",
  "임의의 자료코드를 연도·지역·키워드로 조회해 표로 보여준다. 다른 도구로 안 되는 자료를 볼 때 사용. 예산서·결산서·재정공시 링크는 BUDLK·SETLK·FINLK.",
  { code: z.string(), year, region: z.string().optional(), scope: z.string().optional().describe("'시도', '경남 시군' 등"), params: z.record(z.string(), z.string()).default({}), keyword: z.string().optional(), fields: z.array(z.string()).optional(), sort_by: z.string().optional(), desc: z.boolean().default(true), limit: z.number().int().min(1).max(500).default(50) },
  T.queryDataset);

register("check_connection", "연결·자료 점검",
  "인증키가 맞는지, 주요 자료코드가 응답하는지, 칸 이름이 예상과 같은지 한 번에 점검한다. 설치 직후 한 번 실행.",
  { region: z.string().default("경남"), codes: z.array(z.string()).optional() }, T.checkConnection);

await server.connect(new StdioServerTransport());
console.error(`lofin365 MCP 실행 중 (${client.hasKey ? "인증키 사용" : "인증키 없음"})`);
