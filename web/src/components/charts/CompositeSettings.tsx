// The Composite's window (user, 2026-12-21): a tab for each part with its controls. The standard formulas
// open from an ⓘ of their own, one a value, as fixed text and without worked examples (user, same day).
import { COMPOSITE_VALUE_AREA, OVERLAP_HIGH, OVERLAP_LOW, REGIMES, TIER_BALANCE, type TierName } from "@/lib/composite"
import { COMPOSITE_TFS, compositeOptions, DEFAULT_STUDY_SETTINGS, useStudySettings, type CompositeSet } from "@/store/studySettingsStore"
import { ChoiceField, ColorField, FieldGroup, FormulaRow, NumberField, ToggleField } from "./StudyFields"
import { StudyTabs } from "./StudyTabs"

const GROUPS = [["macro", "Macro"], ["meso", "Meso"], ["micro", "Micro"]] as const
const LEVELS = ["POC", "VAH", "VAL"] as const
const pct = (x: number) => `${Math.round(x * 100)}%`
/** What each value is; its ⓘ shows this over the formula. */
const ABOUT = {
  POC: "Point of Control: the price with the most volume.",
  VAH: `Value Area High: the top of the price area around the POC that holds ${pct(COMPOSITE_VALUE_AREA)} of the volume.`,
  VAL: `Value Area Low: the bottom of the price area around the POC that holds ${pct(COMPOSITE_VALUE_AREA)} of the volume.`,
}

export function CompositeSettings() {
  const v = useStudySettings((st) => st.s.composite)
  const update = useStudySettings((st) => st.update)
  type Set = (p: Partial<CompositeSet>) => void

  const group = (k: TierName, name: string) => (d: CompositeSet, set: Set) => {
    const tfs = compositeOptions(d).groups[k], byVolume = d[`${k}Avg`] === "volume"
    return (
      <>
        <FieldGroup title={name}>
          <ToggleField label={`Show ${name}`} aria={`Show ${name} profile`} checked={d[`${k}On`]} onChange={(on) => set({ [`${k}On`]: on })} />
          <div className="sf-row">
            <span className="sf-label">Timeframes</span>
            <span className="cf-chips" role="group" aria-label={`${name} timeframes`}>
              {COMPOSITE_TFS.map((tf) => {
                const on = tfs.includes(tf)
                return <button key={tf} type="button" aria-pressed={on} className={on ? "cf-chip-on" : undefined} disabled={on && tfs.length === 1}
                               onClick={() => set({ [`${k}Tfs`]: COMPOSITE_TFS.filter((x) => (x === tf ? !on : tfs.includes(x))).join(",") })}>{tf}</button>
              })}
            </span>
          </div>
          <ChoiceField label="POC averaged by" value={d[`${k}Avg`]} options={[["equal", "Equal"], ["volume", "Volume"]]} onChange={(a) => set({ [`${k}Avg`]: a })}
                       help="Volume: V is the number of contracts traded at that timeframe's POC." />
          {LEVELS.map((l) => (
            <FormulaRow key={l} label={`${name} ${l}`} about={ABOUT[l]}>
              {l === "POC" && byVolume ? `(${tfs.map((tf) => `V ${tf} × POC ${tf}`).join(" + ")}) ÷ (${tfs.map((tf) => `V ${tf}`).join(" + ")})`
                : `(${tfs.map((tf) => `${l} ${tf}`).join(" + ")}) ÷ ${tfs.length}`}
            </FormulaRow>))}
        </FieldGroup>
      </>
    )
  }

  const globalPage = (d: CompositeSet, set: Set) => {
    const o = compositeOptions(d), all = COMPOSITE_TFS.filter((tf) => Object.values(o.groups).some((g) => g.includes(tf)))
    return (
      <>
        <FieldGroup title="Global">
          <ToggleField label="Show Global" aria="Show Global profile" checked={d.globalOn} onChange={(on) => set({ globalOn: on })} />
          <ChoiceField label="Made from" value={d.global} options={[["tier", "Three groups"], ["equal", "All timeframes"]]} onChange={(g) => set({ global: g as "tier" | "equal" })} />
          {LEVELS.map((l) => (
            <FormulaRow key={l} label={`Global ${l}`} about={ABOUT[l]}>
              {d.global === "tier" ? GROUPS.map(([k, name]) => `${pct(TIER_BALANCE[k])} × ${name} ${l}`).join(" + ") : `(${all.map((tf) => `${l} ${tf}`).join(" + ")}) ÷ ${all.length}`}
            </FormulaRow>))}
        </FieldGroup>
      </>
    )
  }

  const zones = (d: CompositeSet, set: Set) => (
    <>
      <FieldGroup title="Zones">
        <ChoiceField label="c" value={String(d.c)} options={[["0.15", "0.15"], ["0.2", "0.20"], ["0.25", "0.25"]]} onChange={(c) => set({ c: Number(c) })} help="How close two prices must be to count as the same." />
        <FormulaRow label="ε">{d.c.toFixed(2)} × ATR(14) of 15m</FormulaRow>
        <FormulaRow label="Anchor zone">|Macro POC − Meso POC| ≤ ε</FormulaRow>
        <FormulaRow label="Spread">highest POC − lowest POC</FormulaRow>
        <FormulaRow label="Aligned">Spread ≤ ε, and average distance to Global POC ≤ 0.5 × ε</FormulaRow>
        <FormulaRow label="Overlap">lowest VAH − highest VAL of Macro, Meso and Global</FormulaRow>
        <FormulaRow label="Skew">(Micro POC − Macro POC) ÷ ATR</FormulaRow>
      </FieldGroup>
      <FieldGroup title="Regime">
        <FormulaRow label={REGIMES.anchor.name}>Spread ≤ ε, and Overlap ≥ {pct(OVERLAP_HIGH)} of Global VAH − VAL</FormulaRow>
        <FormulaRow label={REGIMES.bullish.name}>Micro POC &gt; Meso POC &gt; Macro POC, and Micro VAL &gt; Global POC</FormulaRow>
        <FormulaRow label={REGIMES.bearish.name}>Micro POC &lt; Meso POC &lt; Macro POC, and Micro VAH &lt; Global POC</FormulaRow>
        <FormulaRow label={REGIMES.choppy.name}>Spread &gt; ε, and Overlap &lt; {pct(OVERLAP_LOW)} of Global VAH − VAL</FormulaRow>
        <FormulaRow label={REGIMES.transition.name}>none of the above</FormulaRow>
      </FieldGroup>
    </>
  )

  return (
    <StudyTabs<CompositeSet> name="Composite" visKey="composite" value={v} defaults={DEFAULT_STUDY_SETTINGS.composite} onOk={(x) => update("composite", x)}
      pages={[...GROUPS.map(([k, name]) => ({ tab: name, body: group(k, name) })), { tab: "Global", body: globalPage }, { tab: "Zones", body: zones }]}
      style={(d, set) => (
        <>
          <FieldGroup title="Colours">
            {GROUPS.map(([k, name]) => <ColorField key={k} label={name} aria={`${name} colour`} value={d[`${k}Color`]} onChange={(c) => set({ [`${k}Color`]: c })} />)}
            <ColorField label="Global" aria="Global colour" value={d.globalColor} onChange={(c) => set({ globalColor: c })} />
            <ColorField label="Outside the value area" aria="Outside colour" value={d.outsideColor} onChange={(c) => set({ outsideColor: c })} />
          </FieldGroup>
          <FieldGroup title="Profiles">
            <NumberField label="Width (pixels)" aria="Composite profile width" value={d.width} min={30} max={160} onChange={(x) => set({ width: Math.round(x) })} />
            <NumberField label="Opacity %" aria="Composite opacity" value={d.opacity} min={10} max={100} onChange={(x) => set({ opacity: Math.round(x) })} />
            <ToggleField label="VAH, POC, VAL tags of Global" aria="Show Global tags" checked={d.tags} onChange={(on) => set({ tags: on })} />
          </FieldGroup>
        </>
      )} />
  )
}
