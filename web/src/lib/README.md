<div align="center">

# 🧩 Frontend Logic & Helpers

**The pure functions. Every one of them is unit-tested.**

![vitest](https://img.shields.io/badge/vitest-unit-6E9F18?style=flat-square&logo=vitest&logoColor=white)

</div>

---


## 📍 At a glance

|   |   |
|:--|:--|
| 🎯 **Rule** | No JSX here. If it renders, it is a component |
| 🧪 **Testing** | Each `X.ts` has an `X.test.ts` beside it |
| ⚠️ **`types.ts` is a mirror** | It must match [`schemas`](../../../api/schemas) or the UI drops fields silently |
| 📁 **Path** | `web/src/lib/` |
| 📦 **Holds** | `101` files · `12,694` lines |


---

## 🔄 How it fits together

```
   api.ts ──► every backend call, in one module
   types.ts ──► MIRRORS api/schemas ──► ⚠️ change one, change the other

   pure functions, each with an X.test.ts beside it:
     clock · dayRange · resample · rangebreaks · chartAxis
     followLive · deviationColors · volumeProfile · priceFormat
     sessionZone ──► ET/CT/MT/PT. Display only; storage stays Eastern

   ╳ no JSX here. If it renders, it is a component.
```


---

## 📂 Files

| File | ➜ What it does | Lines |
|:--|:--|--:|
| [`api.ts`](api.ts) | 🔌 Every call to the backend, in one module. | 309 |
| [`types.ts`](types.ts) | 📋 Mirrors [`schemas`](../../../api/schemas). Change one, change the other. | 479 |
| [`followLive.ts`](followLive.ts) | 📡 Keeps asking for bars that formed since the replay caught up. | 288 |
| [`deviationColors.ts`](deviationColors.ts) | 🎨 Colours a VWAP deviation column by the whole number it lands on. | 191 |
| [`volumeProfile.ts`](volumeProfile.ts) | 📊 Volume Profile, computed in the browser. | 221 |
| [`clock.ts`](clock.ts) | 🕐 Pure clock arithmetic for the time field. | 140 |
| [`resample.ts`](resample.ts) | ⏱ Display-only aggregation into wider candles. | 112 |
| [`dayRange.ts`](dayRange.ts) | 📅 Day counting over an inclusive date range. | 122 |
| [`sessionZone.ts`](sessionZone.ts) | 🕓 Which clock Session Hours are typed in — ET/CT/MT/PT. Converts for display and entry only; what is stored and sent stays Eastern. | 111 |
| [`rangebreaks.ts`](rangebreaks.ts) | ✂️ Hides non-trading hours so candles sit flush. | 73 |
| [`isoTime.ts`](isoTime.ts) | 🕰 ISO timestamp helpers. | 36 |
| [`priceFormat.ts`](priceFormat.ts) | 💲 Per-instrument decimal places. | 35 |
| [`insights.ts`](insights.ts) | 💡 Rule-based summary lines — no LLM. | 50 |
| [`savedConfigs.ts`](savedConfigs.ts) | 💾 Reads and writes saved configurations. | 84 |
| [`bandAgreement.ts`](bandAgreement.ts) | 📏 Do the bands agree across timeframes? | 67 |
| [`deviationColorSettings.ts`](deviationColorSettings.ts) | ⚙️ Persisted colour preferences. | 87 |
| [`volumeProfileShapes.ts`](volumeProfileShapes.ts) | 📊 Shapes the profile draws. | 90 |
| [`utils.ts`](utils.ts) | 🧰 Small shared helpers. | 6 |
| [`bandAgreement.test.ts`](bandAgreement.test.ts) | 🧪 Tests for [`bandAgreement.ts`](bandAgreement.ts). | 96 |
| [`chartAxis.test.ts`](chartAxis.test.ts) | 🧪 Tests for `chartAxis` — the helper it covers lives inside its caller, so there is no `chartAxis.ts` to link. | 145 |
| [`clock.test.ts`](clock.test.ts) | 🧪 Tests for [`clock.ts`](clock.ts). | 77 |
| [`dayRange.test.ts`](dayRange.test.ts) | 🧪 Tests for [`dayRange.ts`](dayRange.ts). | 252 |
| [`deviationColorSettings.test.ts`](deviationColorSettings.test.ts) | 🧪 Tests for [`deviationColorSettings.ts`](deviationColorSettings.ts). | 118 |
| [`deviationColors.test.ts`](deviationColors.test.ts) | 🧪 Tests for [`deviationColors.ts`](deviationColors.ts). | 468 |
| [`followLive.test.ts`](followLive.test.ts) | 🧪 Tests for [`followLive.ts`](followLive.ts). | 402 |
| [`isoTime.test.ts`](isoTime.test.ts) | 🧪 Tests for [`isoTime.ts`](isoTime.ts). | 94 |
| [`nowEastern.test.ts`](nowEastern.test.ts) | 🧪 Tests for `nowEastern` — the helper it covers lives inside its caller, so there is no `nowEastern.ts` to link. | 101 |
| [`priceFormat.test.ts`](priceFormat.test.ts) | 🧪 Tests for [`priceFormat.ts`](priceFormat.ts). | 56 |
| [`rangebreaks.test.ts`](rangebreaks.test.ts) | 🧪 Tests for [`rangebreaks.ts`](rangebreaks.ts). | 118 |
| [`resample.test.ts`](resample.test.ts) | 🧪 Tests for [`resample.ts`](resample.ts). | 234 |
| [`sessionZone.test.ts`](sessionZone.test.ts) | 🧪 Tests for [`sessionZone.ts`](sessionZone.ts). | 124 |
| [`volumeProfileShapes.test.ts`](volumeProfileShapes.test.ts) | 🧪 Tests for [`volumeProfileShapes.ts`](volumeProfileShapes.ts). | 151 |
| [`cvdDivergence.ts`](cvdDivergence.ts) | 📈 Order flow: Volume Delta, CVD, divergences on 10 / 3 / 1 Leg, and every line the chart and Data panel say about them, in plain words. | 445 |
| [`cvdDivergence.test.ts`](cvdDivergence.test.ts) | 🧪 Tests for [`cvdDivergence.ts`](cvdDivergence.ts). | 352 |
| [`emaCluster.ts`](emaCluster.ts) | 🗜 EMA Cluster: the 9/20/50 spread, the /ES zone table (ATR(14) or points), compression per bar, each cluster's range and breakout, ATR(14). | 196 |
| [`elliottWords.ts`](elliottWords.ts) | 🌊 The Elliott Wave hover in plain words — pattern, times, prices, why not fully checked, each Fibonacci ratio against its guide values. | 61 |
| [`accountSettings.ts`](accountSettings.ts) | ☁️ Settings and chart templates kept on the server. | 221 |
| [`alertEvents.ts`](alertEvents.ts) | 🔔 Alerts the server saw hit: which to announce, and how. | 48 |
| [`chartExportSettings.ts`](chartExportSettings.ts) | 🧾 The chart settings an exported report is drawn with. | 103 |
| [`chartReadout.ts`](chartReadout.ts) | 🔎 What every chart row reads at the bar under the cursor (the Data panel). | 198 |
| [`chartSetup.ts`](chartSetup.ts) | 🗓 How many days of history each timeframe loads. | 250 |
| [`chartStyle.ts`](chartStyle.ts) | 🎨 The Style menu: chart type, candle colours, background, extended-hours shading. | 164 |
| [`chartTheme.ts`](chartTheme.ts) | 🌗 The colours a Plotly chart is drawn in, for the current theme. | 72 |
| [`chartWindow.ts`](chartWindow.ts) | 🪟 How much of the price chart is on screen before any zoom or pan, and which 3 Leg numbers to draw: each one unless it would land on another number, so a crowded stretch never hides them all. | 136 |
| [`crashReporter.ts`](crashReporter.ts) | 🚨 Browser crash reports to GlitchTip, in Sentry's event format — off unless a DSN is configured. | 147 |
| [`drawingTools.ts`](drawingTools.ts) | ✏️ Drawing tools that start as a dragged line: measure, price channel, arrow. | 80 |
| [`econCalendar.ts`](econCalendar.ts) | 📆 Economic events on the chart, and the next high-impact one. | 64 |
| [`fibonacci.ts`](fibonacci.ts) | 🌀 The Fibonacci retracement drawing, one level per ratio, as thinkorswim draws it. | 73 |
| [`oscCalc.ts`](oscCalc.ts) | 📉 RSI(2), StochRSI, RSI(13) and MFI worked out in the browser — same formulas as the server. | 66 |
| [`oscillatorStudies.ts`](oscillatorStudies.ts) | 🎚 The oscillator rows as studies you switch on and off, with their levels. | 130 |
| [`plot.ts`](plot.ts) | 📦 The single, smaller Plotly build the app ships. | 30 |
| [`popPlacement.ts`](popPlacement.ts) | 💬 Whether an ⓘ panel opens above its dot: when a clipping card or the window cuts it off below. | 13 |
| [`pocColumns.ts`](pocColumns.ts) | 📊 The two POC columns of Market Grid's live-state table. | 218 |
| [`priceAlerts.ts`](priceAlerts.ts) | 🔔 Price alerts: a level on an instrument you want to be told about. | 72 |
| [`profileWindow.ts`](profileWindow.ts) | 🪟 Which bars a timeframe's Volume Profile is built from on Market Grid. | 45 |
| [`profitFactor.ts`](profitFactor.ts) | ➗ Profit factor, in one place. | 34 |
| [`research.ts`](research.ts) | 🔬 Shapes of the strategy research results, and what a walk-forward efficiency means. | 75 |
| [`riskReward.ts`](riskReward.ts) | ⚖️ Risk / reward of a planned trade from the contract's own tick. | 37 |
| [`structureZones.ts`](structureZones.ts) | 🧱 Sir's structure zones on Market Grid: the vs-average words and the Price Zone column. | 24 |
| [`studyDescriptions.ts`](studyDescriptions.ts) | 📝 What each study is, in plain sentences, for its settings page. | 27 |
| [`swingHeaders.ts`](swingHeaders.ts) | 🏷 Which row each swing title goes on above the chart. | 64 |
| [`swingPoints.ts`](swingPoints.ts) | 📍 The swing points on the hovered candle, and the lines that name them. | 94 |
| [`swingStatus.ts`](swingStatus.ts) | 📌 Where the current swing stands, and its protected level. | 62 |
| [`swingStrength.ts`](swingStrength.ts) | 💪 Who won a swing, by sir's running total. | 234 |
| [`usePanelFullscreen.ts`](usePanelFullscreen.ts) | ⛶ Whether a panel is in full screen, and how to toggle it. | 42 |
| [`volumeAverage.ts`](volumeAverage.ts) | 📶 VolumeAvg: volume bars, their average, and each candle's buyers / sellers split. | 218 |
| [`vpPlotStyles.ts`](vpPlotStyles.ts) | 🎛 Per-plot styling for the Volume Profile's POC, highs, lows and value area. | 224 |
| [`vwapLevels.ts`](vwapLevels.ts) | 〰️ Which VWAP bands the chart draws and its hover box lists. | 58 |
| [`elliottWords.test.ts`](elliottWords.test.ts) | 🧪 Tests for [`elliottWords.ts`](elliottWords.ts). | 35 |
| [`accountSettings.test.ts`](accountSettings.test.ts) | 🧪 Tests for [`accountSettings.ts`](accountSettings.ts). | 163 |
| [`alertEvents.test.ts`](alertEvents.test.ts) | 🧪 Tests for [`alertEvents.ts`](alertEvents.ts). | 41 |
| [`chartExportSettings.test.ts`](chartExportSettings.test.ts) | 🧪 Tests for [`chartExportSettings.ts`](chartExportSettings.ts). | 70 |
| [`chartReadout.test.ts`](chartReadout.test.ts) | 🧪 Tests for [`chartReadout.ts`](chartReadout.ts). | 185 |
| [`chartSetup.test.ts`](chartSetup.test.ts) | 🧪 Tests for [`chartSetup.ts`](chartSetup.ts). | 273 |
| [`chartStyle.test.ts`](chartStyle.test.ts) | 🧪 Tests for [`chartStyle.ts`](chartStyle.ts). | 100 |
| [`chartWindow.test.ts`](chartWindow.test.ts) | 🧪 Tests for [`chartWindow.ts`](chartWindow.ts). | 197 |
| [`crashReporter.test.ts`](crashReporter.test.ts) | 🧪 Tests for [`crashReporter.ts`](crashReporter.ts). | 31 |
| [`drawingTools.test.ts`](drawingTools.test.ts) | 🧪 Tests for [`drawingTools.ts`](drawingTools.ts). | 62 |
| [`econCalendar.test.ts`](econCalendar.test.ts) | 🧪 Tests for [`econCalendar.ts`](econCalendar.ts). | 43 |
| [`fibonacci.test.ts`](fibonacci.test.ts) | 🧪 Tests for [`fibonacci.ts`](fibonacci.ts). | 67 |
| [`innerTicks.test.ts`](innerTicks.test.ts) | 🧪 Tests for `innerTicks` — the helper it covers lives inside its caller, so there is no `innerTicks.ts` to link. | 12 |
| [`oscCalc.test.ts`](oscCalc.test.ts) | 🧪 Tests for [`oscCalc.ts`](oscCalc.ts). | 25 |
| [`oscillatorStudies.test.ts`](oscillatorStudies.test.ts) | 🧪 Tests for [`oscillatorStudies.ts`](oscillatorStudies.ts). | 106 |
| [`plot.test.ts`](plot.test.ts) | 🧪 Tests for [`plot.ts`](plot.ts). | 37 |
| [`popPlacement.test.ts`](popPlacement.test.ts) | 🧪 Tests for [`popPlacement.ts`](popPlacement.ts). | 17 |
| [`pocColumns.test.ts`](pocColumns.test.ts) | 🧪 Tests for [`pocColumns.ts`](pocColumns.ts). | 237 |
| [`profileWindow.test.ts`](profileWindow.test.ts) | 🧪 Tests for [`profileWindow.ts`](profileWindow.ts). | 59 |
| [`profitFactor.test.ts`](profitFactor.test.ts) | 🧪 Tests for [`profitFactor.ts`](profitFactor.ts). | 89 |
| [`research.test.ts`](research.test.ts) | 🧪 Tests for [`research.ts`](research.ts). | 11 |
| [`riskReward.test.ts`](riskReward.test.ts) | 🧪 Tests for [`riskReward.ts`](riskReward.ts). | 35 |
| [`structureZones.test.ts`](structureZones.test.ts) | 🧪 Tests for [`structureZones.ts`](structureZones.ts). | 22 |
| [`swingHeaders.test.ts`](swingHeaders.test.ts) | 🧪 Tests for [`swingHeaders.ts`](swingHeaders.ts). | 48 |
| [`swingPoints.test.ts`](swingPoints.test.ts) | 🧪 Tests for [`swingPoints.ts`](swingPoints.ts). | 84 |
| [`swingStatus.test.ts`](swingStatus.test.ts) | 🧪 Tests for [`swingStatus.ts`](swingStatus.ts). | 39 |
| [`swingStrength.test.ts`](swingStrength.test.ts) | 🧪 Tests for [`swingStrength.ts`](swingStrength.ts). | 232 |
| [`volumeAverage.test.ts`](volumeAverage.test.ts) | 🧪 Tests for [`volumeAverage.ts`](volumeAverage.ts). | 223 |
| [`volumeProfile.test.ts`](volumeProfile.test.ts) | 🧪 Tests for [`volumeProfile.ts`](volumeProfile.ts). | 54 |
| [`vpPlotStyles.test.ts`](vpPlotStyles.test.ts) | 🧪 Tests for [`vpPlotStyles.ts`](vpPlotStyles.ts). | 180 |
| [`vwapLevels.test.ts`](vwapLevels.test.ts) | 🧪 Tests for [`vwapLevels.ts`](vwapLevels.ts). | 61 |
| [`emaCluster.test.ts`](emaCluster.test.ts) | 🧪 Tests for [`emaCluster.ts`](emaCluster.ts). | 78 |


---

## 💡 Worth knowing

- ➜ **No JSX here.** If it renders, it is a component — that separation is what makes every file in this folder unit-testable without a DOM.
- ➜ **[`types.ts`](types.ts) mirrors [`schemas`](../../../api/schemas).** They are two halves of one contract, and nothing enforces it but attention.


---

<div align="center">

<sub>⬅ <a href="../../../README.md">Project README</a> · <a href="..">src</a></sub>

</div>
