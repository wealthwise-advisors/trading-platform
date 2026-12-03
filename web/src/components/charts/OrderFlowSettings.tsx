// Settings for sir's three order-flow studies, inside the Studies panel
// (user, 2026-11-27: "these three settings I am not getting").
import { useStudySettings } from "@/store/studySettingsStore"
import type { CvdStyle } from "./StudiesPanel"
import { ChoiceField, ColorField, FieldGroup, NumberField, ResetRow, ToggleField } from "./StudyFields"

export function EmaClusterSettings() {
  const v = useStudySettings((st) => st.s.ema)
  const update = useStudySettings((st) => st.update)
  const reset = useStudySettings((st) => st.reset)
  const set = (p: Partial<typeof v>) => update("ema", p)
  return (
    <div className="space-y-2">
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
      <FieldGroup title="Colours">
        <ColorField label="cluster band" value={v.shade} onChange={(c) => set({ shade: c })} aria="EMA cluster band colour" />
      </FieldGroup>
      <ResetRow onReset={() => reset("ema")} />
    </div>
  )
}

export function DeltaSettings() {
  const v = useStudySettings((st) => st.s.delta)
  const update = useStudySettings((st) => st.update)
  const reset = useStudySettings((st) => st.reset)
  const set = (p: Partial<typeof v>) => update("delta", p)
  return (
    <div className="space-y-2">
      <FieldGroup title="Inputs">
        <NumberField label="strong past ±%" value={v.filter} min={1} max={100} aria="Delta filter percent"
                     onChange={(n) => set({ filter: n })}
                     help="Delta % is Delta / Volume x 100. A bar beyond this either way is one-sided, and is drawn in the strong colour. Default: 60." />
      </FieldGroup>
      <FieldGroup title="Display">
        <ToggleField label="numbers on strong bars" checked={v.numbers} onChange={(on) => set({ numbers: on })}
                     help={`The strongest blue / orange bars on screen say who took over the candle and their share of its contracts, e.g. Buyers 86%. Spaced apart so they never overlap; every bar's figures are in the Data panel.`} />
        <ToggleField label="average line and summary" checked={v.extras} onChange={(on) => set({ extras: on })}
                     help="A dotted line: the average Delta of the last 20 candles, above zero while buying pressure leads, below while selling does. Top right: buyers' and sellers' share of all contracts on screen, and their net." />
      </FieldGroup>
      <FieldGroup title="Colours">
        <ColorField label={`buyers under +${v.filter}%`} value={v.weakUp} onChange={(c) => set({ weakUp: c })} aria="buyers under filter colour" />
        <ColorField label={`sellers under -${v.filter}%`} value={v.weakDown} onChange={(c) => set({ weakDown: c })} aria="sellers under filter colour" />
        <ColorField label={`buyers past +${v.filter}%`} value={v.bigUp} onChange={(c) => set({ bigUp: c })} aria="strong buyers colour" />
        <ColorField label={`sellers past -${v.filter}%`} value={v.bigDown} onChange={(c) => set({ bigDown: c })} aria="strong sellers colour" />
      </FieldGroup>
      <ResetRow onReset={() => reset("delta")} />
    </div>
  )
}

export function CvdSettings({ style, onStyle }: { style: CvdStyle; onStyle: (s: CvdStyle) => void }) {
  const v = useStudySettings((st) => st.s.cvd)
  const update = useStudySettings((st) => st.update)
  const reset = useStudySettings((st) => st.reset)
  const set = (p: Partial<typeof v>) => update("cvd", p)
  return (
    <div className="space-y-2">
      <FieldGroup title="Display">
        <ChoiceField label="CVD shown as" value={style} options={[["bars", "Bars"], ["line", "Line"]]} onChange={onStyle} />
        <div className="sf-row"><span className="sf-label">restarts</span>
          <span className="text-[12px]">6 PM · 12 AM · 8 AM ET</span></div>
        <ToggleField label="peak, low and take-overs" checked={v.marks} onChange={(on) => set({ marks: on })}
                     help="Peak: the highest CVD on screen, buying at its strongest. Low: the lowest, selling at its strongest. Buyers took over / Sellers took over: where CVD crossed zero and stayed there for 5 candles, so control changed hands." />
        <ToggleField label="session lines and summary" checked={v.extras} onChange={(on) => set({ extras: on })}
                     help="A faint dotted line where CVD starts again (6 PM, 12 AM, 8 AM), so a drop to zero reads as a new session. Top right: CVD since the session began, and who is in control." />
      </FieldGroup>
      <FieldGroup title="Colours">
        {style === "bars" ? (
          <>
            <ColorField label="above 0" value={v.up} onChange={(c) => set({ up: c })} />
            <ColorField label="below 0" value={v.down} onChange={(c) => set({ down: c })} />
            <ColorField label="confluence" value={v.confluence} onChange={(c) => set({ confluence: c })} />
          </>
        ) : <ColorField label="line" value={v.line} onChange={(c) => set({ line: c })} aria="CVD line colour" />}
      </FieldGroup>
      <ResetRow onReset={() => reset("cvd")} />
    </div>
  )
}

export function DivergenceSettings() {
  const v = useStudySettings((st) => st.s.div)
  const update = useStudySettings((st) => st.update)
  const reset = useStudySettings((st) => st.reset)
  const set = (p: Partial<typeof v>) => update("div", p)
  return (
    <div className="space-y-2">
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
      <FieldGroup title="Colours">
        <ColorField label="bullish" value={v.bull} onChange={(c) => set({ bull: c })} />
        <ColorField label="bearish" value={v.bear} onChange={(c) => set({ bear: c })} />
      </FieldGroup>
      <ResetRow onReset={() => reset("div")} note="Strength = |ΔCVD| ÷ VolumeAvg" />
    </div>
  )
}
