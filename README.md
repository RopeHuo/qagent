# QAgent

**AI QA 工程师。目标：完全取代 QA 工程师。**
Don't review AI code. Make it prove it works.

QAgent 不是测试生成器，也不是 AI code review 工具，而是一个 **Release QA Owner**：给定一个 release candidate，它独立完成风险分析、回归计划、执行、探索、缺陷复现、质量报告和发布建议。

形态：**本地 CLI + TUI**（macOS Apple Silicon）。`qagent` 无参数打开 TUI；`qagent run/report` 走命令行。状态落在 `.qagent/`，交付 `quality-report.md` + 单文件 `quality-report.html` + `quality-report.json`。

> 状态：v0 spike。当前仓库初期保持私有，v0 稳定后会转为公开；当前目标不是做完整产品，而是验证“一个 release 的质量负责人”能否成立。
>
> 对外介绍页：<https://ropehuo.github.io/qagent/>

## 介绍页

`index.html` + `styles.css` 是独立静态页面，由主站聚合成 <https://ropehuo.github.io/qagent/>。

页面使用 **RopeHuo / Strand v1.0** 设计系统（暖纸 + 信号橙 + 绳结线稿）。Tokens vendored from `../brand/tokens.css`，改 token 时同步主站与品牌规范，并更新版本号。页面默认跟随系统主题，也会读取主站的 `ropehuo-theme` localStorage。

## 它不是什么

- 不是又一个 AI code review bot
- 不是只生成 Playwright 用例的工具
- 不是自动合并、自动发布的机器人
- 不是替代 ESLint / tsc / Semgrep / Trivy 的静态检查器

## 它要做什么

1. 读懂本次 release 的变更和需求
2. 从 Quality Graph 中找出受影响的用户旅程和风险区域
3. 制定风险驱动的回归计划
4. 执行 UI / API / 探索式测试
5. 复现、定位、分级缺陷
6. 输出一份能直接开 release meeting 的质量报告
7. 给出 `SHIP / SHIP WITH RISK / BLOCK / NEEDS HUMAN`

**无证据不结论，未验证不等于通过。**

## 安装

```bash
curl -fsSL https://ropehuo.github.io/qagent/install.sh | sh
```

需要 macOS Apple Silicon 和本机 Chrome；**不需要 Node.js**。安装脚本下载自包含二进制，校验 SHA256 后装到 `~/.local/share/qagent`，并链接到 `~/.local/bin/qagent`；可用 `QAGENT_HOME` / `QAGENT_BIN_DIR` 覆盖。

从源码生成安装产物：

```bash
pnpm build:install
```

安装后直接运行：

```bash
qagent          # TUI
qagent run --plan .qagent/plans/demo-plan.json
qagent report --run .qagent/runs/<timestamp>
```

## 文档

- [质量工程蓝图](docs/qa-blueprint.md)
- [v0 岗位定义](docs/v0-job-definition.md)
- [质量报告规范](docs/quality-report-spec.md)
- [1 周 Spike 计划](docs/spike-plan.md)

## 仓库结构

```text
docs/              设计文档
src/               qagent CLI、runner、report、TUI
tests/             报告判定回归测试
scripts/           构建脚本（安装包 / demo 服务）
fixtures/          自包含的测试应用
spike/             spike findings
.qagent/plans/     demo 计划（runs 不提交）
```

## 开发

运行时只需要 Bun（>= 1.3.14）；`pnpm` / Node 22 只用于依赖安装和 `tsc` 类型检查。

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm qagent --help
pnpm tui
```

跑 demo：

```bash
# 终端 1
pnpm demo

# 终端 2
pnpm spike
```

产物：

```text
.qagent/runs/demo/
  plan.json
  results.json
  quality-report.md
  quality-report.html
  quality-report.json
  evidence/
```

当前 spike 结果：6 条测试，3 个种子 bug 全部检出，报告结论 `BLOCK`。`pnpm spike` 会以 1 退出，这是 release gate 的预期信号。详见 [spike findings](spike/spike-findings.md)。

## License

Apache-2.0
