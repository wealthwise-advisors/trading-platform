<div align="center">

# 📋 Tables

**Rows of results, with the same header treatment everywhere.**

</div>

---


## 📍 At a glance

|   |   |
|:--|:--|
| 📁 **Path** | `web/src/components/tables/` |
| 📦 **Holds** | `6` files · `861` lines |


---

## 🔄 How it fits together

```
   result data ──► one <thead> treatment ──► every table looks like the others

   TradeLogTable              every trade the run produced
   OptimizerPanel             ranked sweeps, best first
   CandlestickPatternsTable   detected candle patterns
   ChartPatternsTable         detected chart patterns
   DivergencesTable           every CVD divergence, every timeframe
```


---

## 📂 Files

| File | ➜ What it does | Lines |
|:--|:--|--:|
| [`TradeLogTable.tsx`](TradeLogTable.tsx) | 📒 Every trade a run produced. | 64 |
| [`OptimizerPanel.tsx`](OptimizerPanel.tsx) | 🎯 Ranked parameter sweeps — best first. | 118 |
| [`CandlestickPatternsTable.tsx`](CandlestickPatternsTable.tsx) | 🕯 Detected candlestick patterns. | 74 |
| [`ChartPatternsTable.tsx`](ChartPatternsTable.tsx) | 📐 Detected chart patterns. | 64 |
| [`DivergencesTable.tsx`](DivergencesTable.tsx) | 🔀 Every CVD divergence on every timeframe — summary tiles, timeframe and 10 / 3 / 1 Leg filters, one row each: points, inside, time, price, CVD, strength. | 107 |


---

## 💡 Worth knowing

- ➜ **One header treatment across all of them**, so a screen showing two of them reads as one interface rather than two.


---

<div align="center">

<sub>⬅ <a href="../../../../README.md">Project README</a> · <a href="..">components</a></sub>

</div>
