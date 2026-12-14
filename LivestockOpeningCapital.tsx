import { useEffect, useState } from "react";
import { Check, CircleDollarSign, Pencil } from "lucide-react";

type Props = {
  project: "sheep" | "poultry";
  value: number | null;
  saving: boolean;
  onSave: (value: number) => void;
};

const format = (value: number) => new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 3,
  maximumFractionDigits: 3,
}).format(value);

export default function LivestockOpeningCapital({ project, value, saving, onSave }: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value === null ? "" : String(value));
  const [error, setError] = useState("");
  const animal = project === "sheep" ? "الأغنام" : "الدواجن";

  useEffect(() => {
    setDraft(value === null ? "" : String(value));
  }, [value]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const amount = Number(draft);
    if (!draft.trim() || !Number.isFinite(amount) || amount < 0) {
      setError("أدخل رصيدًا صحيحًا يساوي صفرًا أو أكثر.");
      return;
    }
    onSave(amount);
    setEditing(false);
    setError("");
  };

  return <section className={`livestockOpeningCapital ${project}`} aria-label={`رصيد بداية دفعة ${animal}`}>
    <div className="livestockOpeningCapitalText">
      <span><CircleDollarSign size={18}/> رصيد بداية الدفعة النقدي</span>
      <strong>{value === null ? "غير محدد" : `${format(value)} ر.ع`}</strong>
      <small>{value === null ? "يُحتسب الرصيد الحالي من صفر حتى إدخال رصيد البداية" : "يمكن تعديل الرصيد إذا أضفت تمويلًا أو بدأت دفعة جديدة"}</small>
    </div>
    {!editing && <button type="button" onClick={() => { setDraft(value === null ? "" : String(value)); setEditing(true); setError(""); }}><Pencil size={15}/>{value === null ? "إدخال رصيد البداية" : "تعديل رصيد البداية"}</button>}
    {editing && <form onSubmit={submit}>
      <label>المبلغ (ر.ع)<input type="number" min="0" step="0.001" inputMode="decimal" required autoFocus value={draft} onChange={event => setDraft(event.target.value)}/></label>
      <button type="submit" disabled={saving}><Check size={15}/>{saving ? "جارٍ الحفظ…" : "حفظ الرصيد"}</button>
      {error && <small role="alert">{error}</small>}
    </form>}
  </section>;
}
