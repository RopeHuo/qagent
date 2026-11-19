# Spike Findings #1

日期：2026-11-16  
范围：demo-app 静态夹具，6 条旅程，3 个种子 bug  
运行命令：`pnpm spike`

## 1. 结果

| 指标 | 结果 |
|---|---|
| 测试数 | 6 |
| 失败数 | 3 |
| 种子 bug 检出 | 3/3（P0 / P1 / P2） |
| 报告结论 | BLOCK |
| 运行耗时 | 约 17 秒 |
| LLM 成本 | $0（当前计划为手写） |
| 证据 | 截图、trace、console、page.txt |

报告：`spike/runs/demo/quality-report.md`

## 2. 已经验证的事

1. **链路能跑通**：plan → 执行 → 证据 → 质量报告。
2. **P0 能阻塞发布**：项目详情路由缺失被识别为 P0，报告直接给 BLOCK。
3. **证据可用**：每个失败都有截图、trace、页面文本和控制台日志。
4. **报告能读**：先结论、再风险图、再执行表、再缺陷，结构成立。
5. **种子 bug 能复现**：报告中的复现步骤可以直接照着走。

## 3. 发现的问题

### 3.1 SPA 路由断言有竞态

第一次运行时，项目详情测试误判为 pass。原因是点击 hash 链接后，`expectText` 在旧 DOM 上先命中了。

修复：点击后先 `expectUrl`，再等待一次渲染，再断言文本。

**结论**：QAgent 不能只做“点击 + 文本断言”，必须理解路由/渲染时序。后续要把 `waitForRoute`、`waitForStableDom` 做成内置动作，而不是让测试作者手写 `wait`。

### 3.2 原始 Playwright 错误不可读

`locator.waitFor: Timeout` 对发布决策没有价值。

修复：采集 `page.txt`，报告里同时给“页面显示什么”和“断言失败在哪”。

**结论**：QA 报告的“实际结果”必须是用户看到的东西，不是框架错误。

### 3.3 Triage 还是启发式

当前所有失败都被标成 `product_bug`，还不能可靠区分：

- 产品 bug
- 测试选择器问题
- 环境/数据问题
- flaky

**结论**：这是 v0 必须补的一层。否则误报会迅速摧毁信任。

### 3.4 计划还是手写的

这次没有验证“从 release scope + Quality Graph 自动生成计划”。当前只验证了执行和报告。

**结论**：下一步优先做计划生成，而不是做 UI。

### 3.5 环境还是手动启动

demo server 需要手动 `pnpm demo`。真实 release 必须有 healthcheck、启动超时、日志采集和清理。

**结论**：环境层是下一步的工程重点，不是测试生成。

## 4. 当前判断

**Go。** 最小闭环成立，值得进入下一阶段。

但下一阶段不是“做完整产品”，而是补三个关键能力：

1. **计划生成**：从 release scope + Quality Graph 生成 5-8 条测试，不再手写 JSON。
2. **Triage**：区分产品 bug / 测试问题 / 环境问题 / flaky，并给出证据。
3. **环境层**：healthcheck、启动/清理、失败日志，保证 `unverified` 不会变成假绿。

## 5. 下一步

- 给 `qagent` 加 `plan` 命令：输入 release scope + graph，输出结构化测试计划。
- 给 runner 加 `waitForRoute` / `waitForStableDom`，替代手写 `wait`。
- 给 report 加 triage 结果和置信度理由。
- 用个人网站跑一遍真实旅程（只读，不改业务代码）。
- 再跑一次 demo-app，对比报告质量。

## 6. 还没验证的事

- LLM 生成计划的稳定性
- 真实应用的登录态、数据准备、API 依赖
- 多视口/多浏览器
- 发布结论的误报率
- 人工介入次数
- 成本（当前为 $0，因为没用 LLM）
