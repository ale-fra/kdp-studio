'use client';
import type { CoverLayout } from '@/lib/cover-design';

export function CoverLayoutFields({ value, onChange, prefix }: { value: CoverLayout; onChange: (next: CoverLayout) => void; prefix: string }) {
  const numeric = [
    { key: 'titleArea', label: 'Title area (% of safe height)', factor: 100, min: 18, max: 42, step: 1 },
    { key: 'footerArea', label: 'Footer area (%)', factor: 100, min: 8, max: 20, step: 1 },
    { key: 'emphasisScale', label: 'Highlighted line scale', factor: 1, min: 1, max: 2, step: 0.1 },
    { key: 'outline', label: 'Outline (% of width)', factor: 100, min: 0, max: 1.2, step: 0.1 },
  ] as const;
  const colors = [ ['titleFill', 'Title fill'], ['emphasisFill', 'Highlighted line fill'], ['ink', 'Ink'], ['background', 'Paper'], ['washBlue', 'First wash'], ['washPeach', 'Second wash'], ['washMint', 'Third wash'] ] as const;
  return <div className="stack">
    <div className="cover-editor-grid">
      <div className="field"><label htmlFor={`${prefix}-font`}>Title font</label><select id={`${prefix}-font`} value={value.font} onChange={(e) => onChange({ ...value, font: e.target.value as CoverLayout['font'] })}><option value="lato-black">Lato Black</option><option value="lato-bold">Lato Bold</option></select><small>Bundled under the SIL Open Font License.</small></div>
      <div className="field"><label htmlFor={`${prefix}-emphasis`}>Highlighted title line</label><select id={`${prefix}-emphasis`} value={value.emphasisLine} onChange={(e) => onChange({ ...value, emphasisLine: Number(e.target.value) })}>{[0, 1, 2, 3, 4].map((n) => <option key={n} value={n}>Line {n + 1}</option>)}</select></div>
      {numeric.map((f) => <div className="field" key={f.key}><label htmlFor={`${prefix}-${f.key}`}>{f.label}</label><input id={`${prefix}-${f.key}`} type="number" min={f.min} max={f.max} step={f.step} value={Math.round(value[f.key] * f.factor * 100) / 100} onChange={(e) => onChange({ ...value, [f.key]: Number(e.target.value) / f.factor })} /></div>)}
    </div>
    <div className="cover-editor-grid">{colors.map(([key, label]) => <div className="field" key={key}><label htmlFor={`${prefix}-${key}`}>{label}</label><input id={`${prefix}-${key}`} type="color" value={value[key]} onChange={(e) => onChange({ ...value, [key]: e.target.value })} /></div>)}</div>
  </div>;
}
