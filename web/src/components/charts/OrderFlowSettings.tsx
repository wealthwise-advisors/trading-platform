// Settings for sir's order-flow studies (user, 2026-11-27: "these three settings I am not getting"), in
// TradingView's Inputs / Style / Visibility tabs since 2026-12-18: changes wait for Ok.
import { DEFAULT_STUDY_SETTINGS, useStudySettings, type StudySettings } from "@/store/studySettingsStore"
import type { CvdStyle } from "./StudiesPanel"
import { ChoiceField, ColorField, FieldGroup, NumberField, ToggleField } from "./StudyFields"
import { StudyTabs } from "./StudyTabs"

export function EmaClusterSettings({ noVisibility = false }: { noVisibility?: boolean }) {
  const value = useStudySettings((st) => st.s.ema)
  const update = useStudySettings((st) => st.update)
  return (
    <StudyTabs<StudySettings["ema"]> name="EMA Cluster" visKey="emacluster" noVisibility={noVisibility} value={value} defaults={DEFAULT_STUDY_SETTINGS.ema} onOk={(v) => update("ema", v)}
      inputs={(v, set) => (
        <>
          <FieldGroup title="Zones">
            <ChoiceField label="decided by" value={v.by} options={[["atr", "ATR(14)"], ["points", "Points"]]} onChange={(b) => set({ by: b })}
                         help="/ES and /MES on 1m to 1h: |EMA 9 − EMA 20| against the zone table, as a multiple of ATR(14) or in points. The table decides Compression there, and the green band. Default: ATR(14)." />
          </FieldGroup>
          <FieldGroup title="Threshold per timeframe">
            {([["d3m", "3m"], ["d2h", "2h"], ["d4h", "4h"], ["d1d", "Daily"], ["d1w", "Weekly"], ["delta", "Other timeframes"]] as const).map(([k, name]) => (
              <NumberField key={k} label={name} value={v[k]} min={0.0001} max={0.05} step={0.0001} aria={`EMA cluster threshold ${name}`}
                           onChange={(n) => set({ [k]: n })}
                           help="δ for the timeframes without zones. EMA spread = (highest of EMA 9 / 20 / 50 − lowest) ÷ EMA 50; at or under δ the three are a tight cluster and the price chart is shaded. Default: 0.0005." />
            ))}
          </FieldGroup>
        </>
      )}
      style={(v, set) => (
        <FieldGroup title="Colours">
          <ColorField label="cluster band" value={v.shade} onChange={(c) => set({ shade: c })} aria="EMA cluster band colour" />
        </FieldGroup>
      )} />
  )
}

export function DeltaSettings({ noVisibility = false }: { noVisibility?: boolean }) {
  const value = useStudySettings((st) => st.s.delta)
  const update = useStudySettings((st) => st.update)
  return (
    <StudyTabs<StudySettings["delta"]> name="Volume Delta" visKey="delta" noVisibility={noVisibility} value={value} defaults={DEFAULT_STUDY_SETTINGS.delta} onOk={(v) => update("delta", v)}
      inputs={(v, set) => (
        <FieldGroup title="Inputs">
          <NumberField label="strong past ±%" value={v.filter} min={1} max={100} aria="Delta filter percent"
                       onChange={(n) => set({ filter: n })}
                       help="Delta % is Delta / Volume x 100. A bar beyond this either way is one-sided, and is drawn in the strong colour. Default: 60." />
        </FieldGroup>
      )}
      style={(v, set) => (
        <>
          <FieldGroup title="Display">
            <ToggleField label="numbers on strong bars" checked={v.numbers} onChange={(on) => set({ numbers: on })}
                         help="The strongest blue / orange bars on screen say who took over the candle and their share of its contracts, e.g. Buyers 86%. Spaced apart so they never overlap; every bar's figures are in the Data panel." />
            <ToggleField label="average line and summary" checked={v.extras} onChange={(on) => set({ extras: on })}
                         help="A dotted line: the average Delta of the last 20 candles, above zero while buying pressure leads, below while selling does. Top right: buyers' and sellers' share of all contracts on screen, and their net." />
          </FieldGroup>
          <FieldGroup title="Colours">
            <ColorField label={`buyers under +${v.filter}%`} value={v.weakUp} onChange={(c) => set({ weakUp: c })} aria="buyers under filter colour" />
            <ColorField label={`sellers under -${v.filter}%`} value={v.weakDown} onChange={(c) => set({ weakDown: c })} aria="sellers under filter colour" />
            <ColorField label={`buyers past +${v.filter}%`} value={v.bigUp} onChange={(c) => set({ bigUp: c })} aria="strong buyers colour" />
            <ColorField label={`sellers past -${v.filter}%`} value={v.bigDown} onChange={(c) => set({ bigDown: c })} aria="strong sellers colour" />
          </FieldGroup>
        </>
      )} />
  )
}

export function CvdSettings({ style, onStyle }: { style: CvdStyle; onStyle: (s: CvdStyle) => void }) {
  const cvd = useStudySettings((st) => st.s.cvd)
  const update = useStudySettings((st) => st.update)
  type V = StudySettings["cvd"] & { style: CvdStyle }
  return (
    <StudyTabs<V> name="CVD" visKey="cvd" value={{ ...cvd, style }} defaults={{ ...DEFAULT_STUDY_SETTINGS.cvd, style: "bars" }}
      onOk={({ style: s, ...v }) => { update("cvd", v); onStyle(s) }}
      inputs={() => (
        <FieldGroup title="Inputs">
          <div className="sf-row"><span className="sf-label">restarts</span>
            <span className="text-[12px]">6 PM · 12 AM · 8 AM ET</span></div>
        </FieldGroup>
      )}
      style={(v, set) => (
        <>
          <FieldGroup title="Display">
            <ChoiceField label="CVD shown as" value={v.style} options={[["bars", "Bars"], ["line", "Line"], ["two", "Gold / red"]]} onChange={(s) => set({ style: s })} />
            <ToggleField label="peak, low and take-overs" checked={v.marks} onChange={(on) => set({ marks: on })}
                         help="Peak: the highest CVD on screen, buying at its strongest. Low: the lowest, selling at its strongest. Buyers took over / Sellers took over: where CVD crossed zero and stayed there for 5 candles, so control changed hands." />
            <ToggleField label="a box per session" checked={v.boxes} onChange={(on) => set({ boxes: on })}
                         help="One box for each CVD session: green when buyers ended ahead, violet when sellers did, with the figure it ended on." />
            <ToggleField label="session lines and summary" checked={v.extras} onChange={(on) => set({ extras: on })}
                         help="A faint dotted line where CVD starts again (6 PM, 12 AM, 8 AM), so a drop to zero reads as a new session. Top right: CVD since the session began, and who is in control." />
          </FieldGroup>
          <FieldGroup title="Colours">
            {v.style === "bars" ? (
              <>
                <ColorField label="above 0" value={v.up} onChange={(c) => set({ up: c })} />
                <ColorField label="below 0" value={v.down} onChange={(c) => set({ down: c })} />
                <ColorField label="confluence" value={v.confluence} onChange={(c) => set({ confluence: c })} />
              </>
            ) : v.style === "two" ? null : <ColorField label="line" value={v.line} onChange={(c) => set({ line: c })} aria="CVD line colour" />}
          </FieldGroup>
        </>
      )} />
  )
}

export function DivergenceSettings({ noVisibility = false }: { noVisibility?: boolean }) {
  const value = useStudySettings((st) => st.s.div)
  const update = useStudySettings((st) => st.update)
  return (
    <StudyTabs<StudySettings["div"]> name="CVD Divergence" visKey="div" noVisibility={noVisibility} value={value} defaults={DEFAULT_STUDY_SETTINGS.div} onOk={(v) => update("div", v)}
      inputs={(v, set) => (
        <>
          <FieldGroup title="Inputs">
            <ChoiceField label="swings" value={v.swings} options={[["10", "10 Leg"], ["3", "3 Leg"], ["1", "1 Leg"]]} onChange={(s) => set({ swings: s })}
                         help="Which swing points are compared: the big 10 Leg swings (default), the smaller 3 Leg moves, or 1 Leg: every turn of all three counts -- each finer count finds more, smaller divergences. Hover any candle: the Data panel's CVD Divergence box names the swing points, times, price and CVD of the divergence it sits in." />
            <NumberField label="minimum strength" value={v.minStrength} min={0} max={20} step={0.1}
                         onChange={(n) => set({ minStrength: n })}
                         help="Strength = |CVD change| / VolumeAvg. Divergences weaker than this are not shown. Default: 1.5." />
            <NumberField label="strong above" value={v.strongAbove} min={0} max={50} step={0.1}
                         onChange={(n) => set({ strongAbove: n })}
                         help="Above this strength a divergence is marked strong and drawn with a thicker line. Default: 3." />
          </FieldGroup>
          <FieldGroup title="Kinds">
            <ToggleField label="Regular" checked={v.regular} onChange={(on) => set({ regular: on })} aria="Show Regular divergences"
                         help="Price makes a new extreme that CVD does not confirm: a possible reversal." />
            <ToggleField label="Hidden" checked={v.hidden} onChange={(on) => set({ hidden: on })} aria="Show Hidden divergences"
                         help="CVD makes a new extreme that price does not: the trend is likely to continue." />
          </FieldGroup>
        </>
      )}
      style={(v, set) => (
        <FieldGroup title="Colours">
          <ColorField label="bullish" value={v.bull} onChange={(c) => set({ bull: c })} />
          <ColorField label="bearish" value={v.bear} onChange={(c) => set({ bear: c })} />
        </FieldGroup>
      )} />
  )
}

/** Volume Footprint in TradingView's tabs (2026-12-20). */
export function FootprintSettings() {
  const value = useStudySettings((s) => s.s.fp)
  const update = useStudySettings((s) => s.update)
  type F = StudySettings["fp"]
  const sel = <T extends string>(label: string, v: T, opts: [T, string][], on: (x: T) => void) => (
    <div className="sf-row">
      <span className="sf-label">{label}</span>
      <select className="sf-input" style={{ width: "11rem" }} aria-label={`Footprint ${label.toLowerCase()}`} value={v} onChange={(e) => on(e.target.value as T)}>
        {opts.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
      </select>
    </div>
  )
  return (
    <StudyTabs<F> name="Footprint" visKey="footprint" value={value} defaults={DEFAULT_STUDY_SETTINGS.fp} onOk={(v) => update("fp", v)}
      inputs={(d, set) => (
        <>
          <FieldGroup title="Calculation">
            {sel<F["rowMode"]>("Row size", d.rowMode, [["auto", "Auto (0.2 × ATR 14)"], ["manual", "Ticks per row"]], (v) => set({ rowMode: v }))}
            {d.rowMode === "manual" && <NumberField label="Ticks per row" aria="Footprint ticks per row" value={d.rowTicks} min={1} max={400} onChange={(n) => set({ rowTicks: Math.round(n) })} />}
            {sel<F["type"]>("Type", d.type, [["bidask", "Buy and sell"], ["delta", "Delta"], ["total", "Total"]], (v) => set({ type: v }))}
          </FieldGroup>
          <FieldGroup title="Imbalance">
            <NumberField label="Imbalance %" aria="Footprint imbalance percent" value={d.imbalancePct} min={100} max={2000} step={50} onChange={(n) => set({ imbalancePct: n })} />
            <ToggleField label="Stacked levels" aria="Footprint stacked levels" checked={d.stacked} onChange={(on) => set({ stacked: on })} />
            <NumberField label="Stacked count" aria="Footprint stacked count" value={d.stackedLevels} min={2} max={10} onChange={(n) => set({ stackedLevels: Math.round(n) })} />
            <NumberField label="Minimal volume" aria="Footprint minimal volume" value={d.minVolume} min={0} max={100000} onChange={(n) => set({ minVolume: n })} />
            <ToggleField label="Ignore zeros" aria="Footprint ignore zeros" checked={d.ignoreZeros} onChange={(on) => set({ ignoreZeros: on })} />
          </FieldGroup>
          <FieldGroup title="Labels">
            <ToggleField label="Numbers in the cells" aria="Footprint numbers" checked={d.numbers} onChange={(on) => set({ numbers: on })} />
            <ToggleField label="POC per bar" aria="Footprint POC per bar" checked={d.poc} onChange={(on) => set({ poc: on })} />
            <ToggleField label="Unfinished auction" aria="Footprint unfinished auction" checked={d.unfinished} onChange={(on) => set({ unfinished: on })} />
          </FieldGroup>
        </>
      )}
      style={(d, set) => (
        <FieldGroup title="Colours">
          <ColorField label="Buy" aria="Footprint buy colour" value={d.buyColor} onChange={(c) => set({ buyColor: c })} />
          <ColorField label="Sell" aria="Footprint sell colour" value={d.sellColor} onChange={(c) => set({ sellColor: c })} />
          <ColorField label="POC" aria="Footprint POC colour" value={d.pocColor} onChange={(c) => set({ pocColor: c })} />
          <NumberField label="Opacity %" aria="Footprint opacity" value={d.opacity} min={5} max={100} onChange={(n) => set({ opacity: Math.round(n) })} />
        </FieldGroup>
      )} />
  )
}

export function SmcSettings() {
  const value = useStudySettings((s) => s.s.smc)
  const update = useStudySettings((s) => s.update)
  type S = StudySettings["smc"]
  return (
    <StudyTabs<S> name="Smart Money Concepts" visKey="smc" value={value} defaults={DEFAULT_STUDY_SETTINGS.smc} onOk={(v) => update("smc", v)}
      inputs={(d, set) => (
        <>
          <FieldGroup title="Structure">
            <ToggleField label="Swing BOS / CHoCH (10 Leg)" aria="Smart Money swing structure" checked={d.swing} onChange={(on) => set({ swing: on })} />
            <ToggleField label="Internal BOS / CHoCH (3 Leg)" aria="Smart Money internal structure" checked={d.internal} onChange={(on) => set({ internal: on })} />
            <ToggleField label="Equal highs / lows" aria="Smart Money equal highs and lows" checked={d.equal} onChange={(on) => set({ equal: on })} />
            <ToggleField label="CISD" aria="Smart Money change in state of delivery" checked={d.cisd} onChange={(on) => set({ cisd: on })}
              help="Change in State of Delivery: the open of the run of candles into a 10 Leg low (or high), and the first close back beyond it, before price passes the point." />
          </FieldGroup>
          <FieldGroup title="Liquidity">
            <ToggleField label="Buy-side / sell-side (BSL / SSL)" aria="Smart Money liquidity" checked={d.liquidity} onChange={(on) => set({ liquidity: on })}
              help="Above each 10 Leg high and equal high (BSL), below each low and equal low (SSL). Shown: the 3 nearest untaken each side, and every sweep, a wick through that closed back." />
          </FieldGroup>
          <FieldGroup title="Order blocks">
            <NumberField label="Swing, newest" aria="Smart Money swing order blocks" value={d.swingBlocks} min={0} max={20} onChange={(n) => set({ swingBlocks: Math.round(n) })} />
            <NumberField label="Internal, newest" aria="Smart Money internal order blocks" value={d.internalBlocks} min={0} max={20} onChange={(n) => set({ internalBlocks: Math.round(n) })} />
          </FieldGroup>
          <FieldGroup title="Fair value gaps">
            <ToggleField label="Show" aria="Smart Money fair value gaps" checked={d.gaps} onChange={(on) => set({ gaps: on })} />
            <ToggleField label="Auto threshold" aria="Smart Money gap auto threshold" checked={d.gapAuto} onChange={(on) => set({ gapAuto: on })} />
            <NumberField label="Extend, candles" aria="Smart Money gap extend" value={d.gapExtend} min={1} max={500} onChange={(n) => set({ gapExtend: Math.round(n) })} />
            <ToggleField label="Inverse FVG" aria="Smart Money inverse fair value gaps" checked={d.inverse} onChange={(on) => set({ inverse: on })}
              help="A gap a candle closed through flips sides: an up gap becomes a down zone, and the other way, until a close back through it." />
          </FieldGroup>
          <FieldGroup title="Zones">
            <ToggleField label="Premium / Discount" aria="Smart Money premium and discount zones" checked={d.zones} onChange={(on) => set({ zones: on })} />
            <ToggleField label="Points of interest (POI)" aria="Smart Money points of interest" checked={d.poi} onChange={(on) => set({ poi: on })}
              help="The open order block or gap nearest price on each side: below price in the lower half of the last 10 Leg range (buy), above it in the upper half (sell)." />
          </FieldGroup>
          <FieldGroup title="Sessions">
            <ToggleField label="Asia / London / New York" aria="Smart Money sessions" checked={d.sessions} onChange={(on) => set({ sessions: on })}
              help="High to low of each kill zone, New York time: Asia 8 PM - midnight, London 2 - 5 AM, New York 8:30 - 11 AM. On 1 hour and below." />
            <ToggleField label="Power of 3 (AMD)" aria="Smart Money power of three" checked={d.amd} onChange={(on) => set({ amd: on })}
              help="Accumulation: the Asia range. Manipulation: the first side of it taken, at that move's extreme. Distribution: the first close through the other side, before the next Asia session." />
          </FieldGroup>
        </>
      )}
      style={(d, set) => (
        <FieldGroup title="Colours">
          <ColorField label="Up" aria="Smart Money up colour" value={d.upColor} onChange={(c) => set({ upColor: c })} />
          <ColorField label="Down" aria="Smart Money down colour" value={d.downColor} onChange={(c) => set({ downColor: c })} />
          <NumberField label="Box opacity %" aria="Smart Money opacity" value={d.opacity} min={5} max={100} onChange={(n) => set({ opacity: Math.round(n) })} />
        </FieldGroup>
      )} />
  )
}
