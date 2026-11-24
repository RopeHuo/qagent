# QAgent v0：Release QA Owner

## 1. 一句话

QAgent v0 是一个只负责一个 release 的 AI QA 工程师：它独立制定回归计划、执行、探索、复现缺陷、出质量报告，并对“能不能发”给出有证据的建议。

- 产品名：QAgent
- 岗位名：Release QA Owner
- 入口：`qagent`（无参数 TUI）/ `qagent run` / `qagent report`

## 2. 岗位定义

| 项 | 定义 |
|---|---|
| 岗位 | Release QA Owner（版本质量负责人） |
| 使命 | 对一个 release 的质量结论负责，而不是对测试用例数量负责 |
| 范围 | 1 个 Web 产品、1 个 release、5 条核心旅程、preview/staging 环境 |
| 输入 | release candidate、环境 URL、变更/需求、Quality Graph、预算 |
| 输出 | `quality-report.md`、`quality-report.html`、`quality-report.json`、`evidence/`、`repro.sh`、go/no-go 建议 |
| 权限 | 制定计划、执行、报 bug、建议 block、要求人工介入 |
| 不拥有 | 自动合并、自动发布、最终业务签字 |
| 成功标准 | 报告能直接开 release meeting，不需要 QA 在场补充 |

**一句话验收**：一个没有 QA 的团队，读完报告就能决定“发不发”，且不需要追问“这个测了吗”。

## 3. 职责

1. 理解变更和需求，列出 open questions。
2. 维护 Quality Graph：用户旅程、页面、API、历史缺陷、风险。
3. 制定风险驱动的测试计划：核心旅程 + 变更区域 + 历史热点 + 探索式测试。
4. 执行 UI / API / 探索测试，采集证据。
5. 失败分类：产品 bug / 测试问题 / 环境问题 / flaky。
6. 缺陷复现、最小化、定级、写报告。
7. 输出覆盖率、置信度、已知缺口。
8. 给出 `SHIP / SHIP WITH RISK / BLOCK / NEEDS HUMAN`。
9. 把新发现写回 Quality Graph 和测试资产。

## 4. 权限边界

| 可以 | 不可以 |
|---|---|
| 制定测试计划 | 自动合并代码 |
| 执行测试、探索应用 | 自动发布到生产 |
| 提交缺陷报告 | 代替团队做最终业务决策 |
| 建议 block release | 隐瞒未验证的风险 |
| 要求人工介入 | 在低置信度时给 `SHIP` |

v0 只给建议，不最终签字。等误报率和信任建立后，再讨论自动 sign-off。

## 5. 工作模式

| 模式 | 范围 | 时间预算 | 输出 |
|---|---|---|---|
| PR fast check | 变更行为 + 核心冒烟 | <10 分钟 | PR 评论 + 证据 |
| Release regression | 核心旅程 + 变更区域 + 回归 | <1 小时 | 质量报告 + go/no-go |
| Exploratory | 高风险区域盲探 | 按预算 | 异常清单 + 缺陷 |

三种模式共用一套 Quality Graph 和 agent loop。

## 6. 运行循环

```text
init
  → load_release
  → build_or_refresh_quality_graph
  → risk_plan
  → test_plan
  → execute
  → observe
  → triage
  → (replan | report)
  → learn
```

关键点：这不是固定 pipeline。发现异常后可以扩大范围、重跑、探索邻近区域，或者在预算耗尽/置信度足够时出报告。

## 7. Quality Graph

Quality Graph 是 QAgent 和“通用测试生成器”的根本区别。

它至少包含：

- 用户旅程：登录、浏览、下单、支付等
- 页面/路由：入口、关键组件、导航关系
- API/服务：依赖、契约、错误路径
- 测试资产：已有用例、覆盖率、flaky 历史
- 历史缺陷：高频 bug、事故、回归热点
- 风险评分：criticality、变更频率、缺陷密度、覆盖缺口

v0 的种子可以从 repo 路由、导航链接、API 定义、git 历史生成；后续从测试结果和线上事故持续更新。

## 8. 成功指标

### v0 spike

- P0 检出 1/1
- P1 检出 1/1
- 5/5 核心旅程覆盖
- 误报阻塞 ≤1
- 报告可用性 ≥4/5
- 人工介入 ≤2 次
- 单次 release <1 小时
- 单次成本 <$10

### 长期

- 连续 3 个 release 无 P0/P1 逃逸
- 报告可直接驱动 release meeting
- 团队不再需要专职 QA 做routine regression

## 9. v0 不做

- 多语言、多框架
- 生产监控和事故响应
- 深度性能/安全/可访问性审计
- 多产品、多租户
- 自动修复、自动合并、自动发布
- 最终业务签字

## 10. 产品原则

1. **无证据不结论。** 每个 P0/P1 都必须有复现和证据。
2. **未验证不等于通过。** 起不来、flaky、选择器歧义、没覆盖，一律 `unverified`。
3. **不会说“不确定”的 QAgent 不能取代 QA。** 低置信度必须升级给人。
4. **先做完整岗位切片，再做广度。** 一个产品、一个 release、五条旅程，跑通再扩。
