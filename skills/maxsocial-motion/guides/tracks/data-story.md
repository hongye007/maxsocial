# 题材子指南 · 数据、财报与趋势（`broadsheet` / `keynote`）

适用：商业分析、财报解读、性能基准、行业趋势对比。

- **数字只显示可核验终值**：用 `RollingNumber`（`value` 传字符串，如 `"95%"`、`"3.8x"`）或 `SpecFigure`，禁止假滚动跳出中间数字。
- **趋势线条用 `StrokeDraw` / `AnimatedLineChart`**：折线按口播时间逐段展开，关键拐点配 `VectorAccent kind="pulse"` 或 `annotation`。
- **结构对比用 `LayoutMorph` / `ShapeMorph`**：从宏观指标展开到明细维度时用 `LayoutMorph` 保持连续性，避免整屏硬切。
- **数据出处**：底部保留 `SourceLine`，与安全区和字幕保持 ≥ 24px 间距。
