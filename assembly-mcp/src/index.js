#!/usr/bin/env node
// 열린국회정보 맞춤 MCP 서버 (경상남도의회 정책지원관 보고용)
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { AssemblyClient } from "./api.js";
import * as T from "./tools.js";

const client = new AssemblyClient({ apiKey: process.env.ASSEMBLY_API_KEY || process.env.OPEN_ASSEMBLY_KEY || "" });

const server = new McpServer({ name: "open-assembly", version: "1.0.1" });

const date = z.string().regex(/^\d{4}-?\d{2}-?\d{2}$/).optional().describe("YYYY-MM-DD");
const committee = z.string().optional().describe("상임위원회 이름·약칭·분야. 예: 행정안전위원회, 행안위, 지방자치, 복지위, 환경, 교육");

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
  "committee_trend_report",
  "분야(상임위)별 의안 동향 보고",
  "지정한 상임위원회(또는 분야)의 기간 내 신규 접수·위원회 처리·본회의 처리 의안, 계류 현황, 개정안 집중 법률, 지방의회 관점 주목 의안, 회의 개최 내역, 향후 2주 일정을 한 번에 묶은 보고서를 만든다. '이번 주 행안위 동향', '복지 분야 국회 이슈' 같은 요청에 먼저 사용.",
  {
    committee: z.string().describe("상임위원회 이름·약칭·분야. 예: 행안위, 지방자치, 보건복지위원회"),
    days: z.number().int().min(1).max(90).default(7).describe("보고 기간(일). 기본 7"),
    end_date: date,
    include_schedule: z.boolean().default(true),
    include_minutes: z.boolean().default(true),
  },
  T.committeeTrend
);

register(
  "assembly_briefing",
  "국회 전체 의안 동향 브리핑",
  "국회 전체의 기간 내 신규 의안 수(위원회별), 본회의 처리 법률안(표결 포함), 지방자치 관련 신규 의안을 요약한다. 주간·일일 국회 동향 보고에 사용.",
  { days: z.number().int().min(1).max(31).default(7), end_date: date },
  T.assemblyBriefing
);

register(
  "local_impact_bills",
  "지방자치·지방재정 영향 의안 찾기",
  "최근 발의된 의안 중 지방자치단체·지방의회·지방재정(지방세, 교부세, 국고보조 등)·경남에 영향을 주는 의안을 의안명과 '제안이유 및 주요내용'까지 검사해 골라낸다.",
  {
    days: z.number().int().min(1).max(60).default(7),
    end_date: date,
    extra_keywords: z.array(z.string()).default([]).describe("추가 검사 키워드. 예: ['우주항공','방위산업','조선']"),
    deep: z.boolean().default(true).describe("제안이유까지 검사(느림)"),
    max_scan: z.number().int().min(10).max(600).default(150),
  },
  T.localImpactBills
);

register(
  "search_bills",
  "의안 검색",
  "의안명 키워드·소관위원회·제안자·처리상태(전체/계류/처리)·제안일 기간으로 의안을 검색한다.",
  {
    keyword: z.string().optional().describe("의안명에 포함된 말. 예: 지방자치법, 지방재정"),
    committee,
    proposer: z.string().optional().describe("제안 의원 이름"),
    status: z.enum(["전체", "계류", "처리"]).default("전체"),
    from: date,
    to: date,
    limit: z.number().int().min(1).max(200).default(30),
    age: z.string().default("22").describe("국회 대수"),
  },
  T.searchBills
);

register(
  "get_bill_detail",
  "의안 상세(제안이유·심사경과)",
  "의안번호 또는 BILL_ID로 의안의 접수~공포 전 심사 경과, 제안이유 및 주요내용, 심사 회의 이력(회의록 링크)을 가져온다.",
  {
    bill_no: z.string().optional().describe("의안번호(7자리). 예: 2223353"),
    bill_id: z.string().optional().describe("BILL_ID. 예: PRC_..."),
    include_summary: z.boolean().default(true),
  },
  T.billDetail
);

register(
  "committee_bills",
  "위원회별 계류·처리 의안",
  "상임위원회의 계류 의안 또는 처리 의안 목록과 처리결과 분포를 보여준다.",
  {
    committee: z.string().describe("상임위원회 이름·약칭·분야"),
    status: z.enum(["계류", "처리"]).default("계류"),
    keyword: z.string().optional(),
    limit: z.number().int().min(1).max(300).default(40),
  },
  T.committeeBills
);

register(
  "plenary_results",
  "본회의 처리 법률안·표결",
  "기간 내 본회의에서 처리된 법률안과 찬성·반대·기권 표결 수를 보여준다.",
  {
    from: date,
    to: date,
    committee,
    result: z.string().optional().describe("처리결과. 예: 원안가결, 수정가결, 부결, 철회"),
    limit: z.number().int().min(1).max(300).default(50),
  },
  T.plenaryResults
);

register(
  "search_minutes",
  "회의록 검색",
  "본회의 또는 위원회 회의록을 기간·위원회·안건 키워드로 찾고, 회의별 안건 목록과 회의록 요약보기/PDF/영상 링크를 준다.",
  {
    type: z.enum(["본회의", "위원회"]).default("위원회"),
    committee,
    from: date,
    to: date,
    keyword: z.string().optional().describe("안건명 키워드"),
    limit: z.number().int().min(1).max(100).default(30),
  },
  T.searchMinutes
);

register(
  "get_schedule",
  "국회 일정",
  "본회의·위원회·소위원회·국회행사(토론회·공청회)·의장단 일정을 기간·위원회·종류로 조회한다. 기본은 오늘부터 2주.",
  {
    from: date,
    to: date,
    committee,
    kind: z.string().optional().describe("일정 종류. 예: 위원회, 본회의, 국회행사"),
    limit: z.number().int().min(1).max(300).default(80),
  },
  T.schedule
);

register(
  "search_members",
  "국회의원 검색",
  "이름·정당·지역구(예: 경남, 창원)·소속위원회로 국회의원 인적사항과 연락처, 약력을 찾는다.",
  {
    name: z.string().optional(),
    party: z.string().optional(),
    district: z.string().optional().describe("선거구 일부. 예: 경남, 창원, 비례대표"),
    committee,
    limit: z.number().int().min(1).max(300).default(30),
  },
  T.members
);

register(
  "committee_info",
  "위원회 현황·위원 명단",
  "위원회를 지정하면 위원장·간사·정당별 위원 수와 위원 명단을, 지정하지 않으면 전체 위원회 목록과 약칭·분야 안내를 보여준다.",
  { committee },
  T.committeeInfo
);

register(
  "raw_query",
  "열린국회정보 원시 호출(고급)",
  "열린국회정보의 임의 서비스 코드를 직접 호출한다. 다른 도구로 안 되는 자료를 볼 때만 사용. 서비스 코드는 open.assembly.go.kr의 각 API 안내 페이지에 있다.",
  {
    service_code: z.string().describe("예: TVBPMBILL11, ALLSCHEDULE"),
    params: z.record(z.string(), z.string()).default({}),
    page: z.number().int().min(1).default(1),
    size: z.number().int().min(1).max(1000).default(20),
  },
  T.rawQuery
);

await server.connect(new StdioServerTransport());
console.error(`open-assembly MCP 실행 중 (${client.sampleMode ? "샘플 모드: API 키 없음" : "인증키 사용"})`);
