// The Composite's window (user, 2026-12-21): a tab for each group with its switch, timeframes, average and
// formula, the formula worked out on the session on screen and again on every change, before Ok.
import { computeComposite, REGIMES, shareOf, type CompositeResult, type TfLevels, type TierName } from "@/lib/composite"
import { COMPOSITE_TFS, compositeOptions, DEFAULT_STUDY_SETTINGS, useStudySettings, type CompositeSet } from "@/store/studySettingsStore"
import { ChoiceField, ColorField, FieldGroup, NumberField, ToggleField } from "./StudyFields"
import { StudyTabs } from "./StudyTabs"

const GROUPS = [["macro", "Macro"], ["meso", "Meso"], ["micro", "Micro"]] as const
const n = (x: number | null | undefined) => (x == null ? "—" : x.toFixed(2))

export interface CompositeNow { levels: Record<string, TfLevels>; atr15: number | null; day: string }

/** A formula: what it is, how it is worked out, the same with the session's numbers, and the answer. */
function Formula({ name, rule, sum, answer, color }: { name: string; rule: string; sum?: string; answer: string; color?: string }) {
  return (
    <div className="cf-row">
      <div className="cf-rule"><b style={{ color }}>{name}</b> = {rule}</div>
      {sum && <div className="cf-sum">= {sum}</div>}
      <div className="cf-answer">= {answer}</div>
    </div>
  )
}

export function CompositeSettings({ now }: { now?: CompositeNow | null }) {
  const v = useStudySettings((st) => st.s.composite)
  const update = useStudySettings((st) => st.update)
  type Set = (p: Partial<CompositeSet>) => void
  const result = (d: CompositeSet): CompositeResult | null => (now ? computeComposite(now.levels, now.atr15, compositeOptions(d)) : null)
  const title = now ? `Formula · ${now.day}` : "Formula"

  const group = (k: TierName, name: string) => (d: CompositeSet, set: Set) => {
    const tfs = compositeOptions(d).groups[k], r = result(d)?.tiers[k], color = d[`${k}Color`], byVolume = d[`${k}Avg`] === "volume"
    const have = tfs.filter((tf) => now?.levels[tf]?.poc != null)
    const mean = (label: "POC" | "VAH" | "VAL") => {
      const key = label.toLowerCase() as "poc" | "vah" | "val", weighted = byVolume && key === "poc"
      return <Formula key={label} name={`${name} ${label}`} color={color}
        rule={weighted ? `(${tfs.map((tf) => `POC ${tf} × V ${tf}`).join(" + ")}) ÷ total V` : `(${tfs.map((tf) => `${label} ${tf}`).join(" + ")}) ÷ ${tfs.length}`}
        sum={weighted || !have.length ? undefined : `(${have.map((tf) => n(now!.levels[tf][key])).join(" + ")}) ÷ ${have.length}`}
        answer={n(key === "poc" ? r?.used : r?.[key])} />
    }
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
          <ChoiceField label="Average of the POCs" value={d[`${k}Avg`]} options={[["equal", "Equal"], ["volume", "By volume"]]} onChange={(a) => set({ [`${k}Avg`]: a })}
                       help="By volume: a timeframe with more contracts at its POC counts for more." />
          {d.global === "tier" && <NumberField label="Share of Global %" aria={`${name} share of Global`} value={d[`${k}Share`]} min={0} max={100} onChange={(x) => set({ [`${k}Share`]: x })} />}
        </FieldGroup>
        <FieldGroup title={title}>{(["POC", "VAH", "VAL"] as const).map(mean)}</FieldGroup>
      </>
    )
  }

  const globalPage = (d: CompositeSet, set: Set) => {
    const r = result(d), s = shareOf(compositeOptions(d).shares), pct = (k: TierName) => `${Math.round(s[k] * 1000) / 10}%`
    const line = (label: "POC" | "VAH" | "VAL") => {
      const key = label.toLowerCase() as "poc" | "vah" | "val", at = (k: TierName) => (key === "poc" ? r?.tiers[k]?.used : r?.tiers[k]?.[key])
      const count = r?.global?.tfs.length ?? new Set(Object.values(compositeOptions(d).groups).flat()).size
      return d.global === "tier"
        ? <Formula key={label} name={`Global ${label}`} color={d.globalColor} rule={GROUPS.map(([k, name]) => `${pct(k)} × ${name} ${label}`).join(" + ")}
                   sum={r ? GROUPS.map(([k]) => `${pct(k)} × ${n(at(k))}`).join(" + ") : undefined} answer={n(r?.global?.[key])} />
        : <Formula key={label} name={`Global ${label}`} color={d.globalColor} rule={`(${label} of all ${count} timeframes) ÷ ${count}`} answer={n(r?.global?.[key])} />
    }
    return (
      <>
        <FieldGroup title="Global">
          <ToggleField label="Show Global" aria="Show Global profile" checked={d.globalOn} onChange={(on) => set({ globalOn: on })} />
          <ChoiceField label="Made from" value={d.global} options={[["tier", "Three groups"], ["equal", "All timeframes equal"]]} onChange={(g) => set({ global: g as "tier" | "equal" })} />
          {d.global === "tier" && GROUPS.map(([k, name]) => (
            <NumberField key={k} label={`${name} %`} aria={`Global share of ${name}`} value={d[`${k}Share`]} min={0} max={100} onChange={(x) => set({ [`${k}Share`]: x })} />))}
          <NumberField label="Value area %" aria="Composite value area percent" value={d.valueArea} min={10} max={99} onChange={(x) => set({ valueArea: Math.round(x) })}
                       help="Used for every timeframe. The formulas below follow it after Ok." />
          <NumberField label="Price rows" aria="Composite price rows" value={d.rows} min={12} max={200} onChange={(x) => set({ rows: Math.round(x) })}
                       help="How finely each timeframe's POC is found. The formulas below follow it after Ok." />
        </FieldGroup>
        <FieldGroup title={title}>{(["POC", "VAH", "VAL"] as const).map(line)}</FieldGroup>
      </>
    )
  }

  const zones = (d: CompositeSet, set: Set) => {
    const r = result(d), t = r?.tiers, yes = (b: boolean | null | undefined) => (b == null ? "—" : b ? "Yes" : "No")
    return (
      <>
        <FieldGroup title="Zones">
          <NumberField label="c" aria="Composite c" value={d.c} min={0.05} max={1} step={0.05} onChange={(c) => set({ c })} help="How close two prices must be to count as the same: 0.15 to 0.25 is usual." />
        </FieldGroup>
        <FieldGroup title={title}>
          <Formula name="ε" rule="c × ATR(14) of 15m" sum={r ? `${d.c} × ${n(r.atr15)}` : undefined} answer={n(r?.epsilon)} />
          <Formula name="Anchor zone" color="#60a5fa" rule="|Macro POC − Meso POC| ≤ ε" sum={r?.anchor ? `|${n(t?.macro?.used)} − ${n(t?.meso?.used)}| = ${n(r.anchor.deltaPoc)} ≤ ${n(r.epsilon)}` : undefined}
                   answer={r?.anchor ? `${yes(r.anchor.converged)}${r.anchor.converged ? `, ${n(r.anchor.low)} – ${n(r.anchor.high)}` : ""}` : "—"} />
          <Formula name="Spread" rule="highest POC − lowest POC" sum={r?.spread ? `${n(Math.max(t!.macro!.used, t!.meso!.used, t!.micro!.used))} − ${n(Math.min(t!.macro!.used, t!.meso!.used, t!.micro!.used))}` : undefined} answer={n(r?.spread?.deltaPocTiers)} />
          <Formula name="Value overlap" color="#c084fc" rule="lowest VAH and highest VAL of Macro, Meso, Global" answer={r?.overlap?.valid ? `${n(r.overlap.val)} – ${n(r.overlap.vah)}` : r ? "None" : "—"} />
          <Formula name="Skew" rule="(Micro POC − Macro POC) ÷ ATR" sum={r?.skew != null ? `(${n(t?.micro?.used)} − ${n(t?.macro?.used)}) ÷ ${n(r.atr15)}` : undefined} answer={n(r?.skew)} />
        </FieldGroup>
        <FieldGroup title={`Regime${r ? ` · ${REGIMES[r.regime].name}` : ""}`}>
          {([["anchor", "Spread ≤ ε, and overlap ≥ 65% of Global's value area"], ["bullish", "Micro > Meso > Macro, and Micro VAL > Global POC"],
             ["bearish", "Micro < Meso < Macro, and Micro VAH < Global POC"], ["choppy", "Spread > ε, and overlap < 30%"], ["transition", "None of the above"]] as const).map(([k, rule]) => (
            <div key={k} className="cf-row" data-now={r?.regime === k || undefined}>
              <div className="cf-rule"><b style={{ color: REGIMES[k].color }}>{REGIMES[k].name}</b></div><div className="cf-sum">{rule}</div>
            </div>))}
        </FieldGroup>
      </>
    )
  }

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
