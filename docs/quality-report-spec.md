# 质量报告规范 v0.1

质量报告是 QAgent 的核心交付物。它不是测试日志，而是能直接驱动 release meeting 的质量结论。

## 1. 必填章节

```text
# Release Quality Report

## Release
版本、commit 范围、环境、时间、耗时、成本

## Scope
改了什么、影响哪些用户旅程

## Risk Map
核心旅程、变更区域、历史缺陷热点、风险评分

## Test Plan
测了什么、为什么测、没测什么

## Execution
每条旅程/用例的结果、证据链接

## Warnings
通过但存在 console error / 未解释日志的用例，必须显式列出，不能静默放过

## Defects
复现步骤、预期/实际、严重级别、证据、疑似区域

## Exploratory Findings
盲探发现的异常、疑问

## Coverage
旅程覆盖率、变更区域覆盖率、API 覆盖率、flaky 率

## Confidence
高/中/低，以及原因

## Recommendation
SHIP / SHIP WITH RISK / BLOCK / NEEDS HUMAN

## Known Gaps
哪些风险没有验证、环境限制、待确认问题

## Evidence Index
trace、截图、日志、HTTP 响应、repro 命令
```

## 2. 缺陷分级

`priority` 决定发布紧急度；`severity` 由失败类型和证据决定，用于复盘。v0.1 的 severity 规则见蓝图 J-4。

| 优先级 | 定义 | 发布影响 |
|---|---|---|
| P0 | 核心旅程中断、数据丢失、支付/安全问题 | 必须 block |
| P1 | 主要功能不可用、无绕过方案 | 默认 block，除非明确接受风险 |
| P2 | 次要功能异常、有绕过方案 | 可 ship with risk |
| P3 | 样式/边缘问题 | 进 backlog |

## 3. 置信度

| 级别 | 条件 |
|---|---|
| 高 | 5/5 核心旅程覆盖、环境稳定、无 flaky、无 open questions |
| 中 | 有 1-2 个非核心缺口，或轻微 flaky，或有待确认问题 |
| 低 | 核心旅程未验证、环境不稳定、需求歧义大、flaky 高 |

低置信度必须输出 `NEEDS HUMAN`，不能给 `SHIP`。

## 4. 结论状态

| 状态 | 含义 |
|---|---|
| `SHIP` | 核心旅程通过，无 P0/P1，置信度高 |
| `SHIP WITH RISK` | 有 P2 或已知缺口，团队明确接受 |
| `BLOCK` | 有 P0/P1，或核心旅程失败 |
| `NEEDS HUMAN` | 置信度低、需求歧义、环境问题，需要人判断 |

## 5. 证据规则

1. 每个 P0/P1 必须有：复现步骤、预期/实际、至少一个证据（trace / 截图 / 日志 / HTTP 响应）。
2. 每个 `pass` 必须关联到具体断言或证据，不能只写“看起来正常”。
3. 每个 `unverified` 必须写清原因：环境、选择器歧义、flaky、预算不足、需求不清。
4. 证据路径必须相对 run 目录，保证报告可迁移。
5. `repro.sh` 必须能一条命令重跑失败场景（或明确写出前置条件）。

## 6. 机器可读格式

```json
{
  "schemaVersion": "0.2",
  "release": {
    "name": "release/1.2.0",
    "baseUrl": "https://staging.example.com",
    "startedAt": "2026-11-16T10:00:00Z",
    "durationMs": 1800000
  },
  "scope": {
    "tests": 1,
    "journeys": ["checkout"]
  },
  "riskMap": [
    {
      "area": "checkout",
      "score": 0.9,
      "reasons": ["changed", "historical defects", "payment critical"]
    }
  ],
  "testPlan": [
    {
      "id": "T-001",
      "type": "ui",
      "priority": "P0",
      "contract": "提交订单后显示成功页",
      "journey": "checkout"
    }
  ],
  "results": [
    {
      "id": "T-001",
      "status": "fail",
      "durationMs": 12000,
      "evidence": ["evidence/T-001/trace.zip", "evidence/T-001/failure.png"]
    }
  ],
  "warnings": [],
  "defects": [
    {
      "id": "BUG-001",
      "severity": "high",
      "priority": "P0",
      "title": "提交订单后停留在结算页",
      "repro": ["打开 /checkout", "点击提交订单"],
      "expected": "显示订单提交成功",
      "actual": "页面无变化，控制台报 500",
      "suspectedArea": "src/api/order.ts",
      "evidence": ["evidence/T-001/trace.zip", "evidence/T-001/console.log"]
    }
  ],
  "coverage": {
    "journeys": 5,
    "journeysTotal": 5,
    "changedAreas": null,
    "apis": 0.75,
    "flakyRate": null
  },
  "confidence": "medium",
  "recommendation": "block",
  "knownGaps": [
    "退款流程未覆盖",
    "移动端仅验证了 390x844"
  ],
  "evidence": ["evidence/index.json"]
}
```

## 7. 报告写作要求

- 先给结论，再给证据。读者不应该翻到最后才知道能不能发。
- 缺陷标题写“用户看到什么”，不要写“某函数返回 null”。
- 每个失败都区分：产品 bug / 测试问题 / 环境问题；flaky 需要多轮运行，v0.1 只标注“未测量”。
- 未覆盖的风险要主动写，不要等别人问。
- 低置信度不是失败，隐瞒低置信度才是。
