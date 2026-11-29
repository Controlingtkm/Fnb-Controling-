import React from 'react';
import { formatCurrencyID, formatDateID, formatNumberID } from '../../lib/inventoryMath';

export function CategoryValueBarChart({
  data,
}: {
  data: Array<{ category: string; value: number }>;
}) {
  if (data.length === 0) {
    return <p className="text-xs text-slate-500 py-8 text-center">Belum ada nilai stok kategori.</p>;
  }
  const maxVal = Math.max(...data.map((d) => d.value), 1);
  return (
    <div className="space-y-2.5">
      {data.map((d) => {
        const pct = Math.max(4, Math.round((d.value / maxVal) * 100));
        return (
          <div key={d.category} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700">{d.category}</span>
              <span className="font-mono tabular-nums text-slate-900">{formatCurrencyID(d.value)}</span>
            </div>
            <div className="h-2 w-full rounded bg-slate-100 overflow-hidden">
              <div className="h-full rounded bg-slate-900 transition-all duration-300" style={{ width: `${pct}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function ReceivingVsTransferChart({
  data,
}: {
  data: Array<{ date: string; receiving_val: number; transfer_val: number }>;
}) {
  if (data.length === 0) {
    return <p className="text-xs text-slate-500 py-8 text-center">Belum ada transaksi penerimaan atau transfer.</p>;
  }
  const maxVal = Math.max(...data.flatMap((d) => [d.receiving_val, d.transfer_val]), 1);
  const w = 520;
  const h = 180;
  const padL = 12;
  const padB = 26;
  const chartH = h - padB - 14;
  const groupW = (w - padL * 2) / Math.max(data.length, 1);

  return (
    <div className="w-full overflow-x-auto">
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-48" role="img" aria-label="Grafik Penerimaan vs Transfer">
        <line x1={padL} y1={h - padB} x2={w - padL} y2={h - padB} stroke="#E2E8F0" strokeWidth="1" />
        {data.map((d, idx) => {
          const x = padL + idx * groupW + groupW * 0.18;
          const barW = Math.min(18, Math.max(6, groupW * 0.28));
          const rH = Math.max(2, (d.receiving_val / maxVal) * chartH);
          const tH = Math.max(2, (d.transfer_val / maxVal) * chartH);
          return (
            <g key={d.date}>
              <rect
                x={x}
                y={h - padB - rH}
                width={barW}
                height={rH}
                rx="2"
                fill="#2563EB"
              >
                <title>{`${formatDateID(d.date)} · Receiving: ${formatCurrencyID(d.receiving_val)}`}</title>
              </rect>
              <rect
                x={x + barW + 3}
                y={h - padB - tH}
                width={barW}
                height={tH}
                rx="2"
                fill="#0F172A"
              >
                <title>{`${formatDateID(d.date)} · Transfer: ${formatCurrencyID(d.transfer_val)}`}</title>
              </rect>
              <text
                x={x + barW}
                y={h - 8}
                textAnchor="middle"
                fontSize="9"
                fill="#64748B"
                className="font-mono"
              >
                {formatDateID(d.date).slice(0, 5)}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="mt-2 flex items-center gap-4 text-xs text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs bg-blue-600" /> Receiving
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs bg-slate-900" /> Transfer ke Kitchen
        </span>
      </div>
    </div>
  );
}

export function WasteAndMovementTrendChart({
  data,
  mode,
}: {
  data: Array<{ date: string; waste_val: number; total_in: number; total_out: number }>;
  mode: 'waste' | 'movement';
}) {
  if (data.length === 0) {
    return <p className="text-xs text-slate-500 py-8 text-center">Belum ada riwayat pergerakan stok.</p>;
  }
  const w = 520;
  const h = 170;
  const padX = 24;
  const padY = 18;
  const padB = 26;
  const plotW = w - padX * 2;
  const plotH = h - padY - padB;

  const vals =
    mode === 'waste'
      ? data.map((d) => d.waste_val)
      : data.flatMap((d) => [d.total_in, d.total_out]);
  const maxVal = Math.max(...vals, 1);

  const getX = (i: number) =>
    data.length === 1 ? padX + plotW / 2 : padX + (i / (data.length - 1)) * plotW;
  const getY = (v: number) => padY + plotH - (v / maxVal) * plotH;

  if (mode === 'waste') {
    const pts = data.map((d, i) => `${getX(i)},${getY(d.waste_val)}`).join(' ');
    return (
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-44" role="img" aria-label="Tren Waste Harian">
        <line x1={padX} y1={padY + plotH} x2={w - padX} y2={padY + plotH} stroke="#E2E8F0" />
        <polyline fill="none" stroke="#DC2626" strokeWidth="2.2" points={pts} />
        {data.map((d, i) => (
          <g key={d.date}>
            <circle cx={getX(i)} cy={getY(d.waste_val)} r="3.5" fill="#DC2626">
              <title>{`${formatDateID(d.date)} · Waste: ${formatCurrencyID(d.waste_val)}`}</title>
            </circle>
            <text x={getX(i)} y={h - 8} textAnchor="middle" fontSize="9" fill="#64748B" className="font-mono">
              {formatDateID(d.date).slice(0, 5)}
            </text>
          </g>
        ))}
      </svg>
    );
  }

  const ptsIn = data.map((d, i) => `${getX(i)},${getY(d.total_in)}`).join(' ');
  const ptsOut = data.map((d, i) => `${getX(i)},${getY(d.total_out)}`).join(' ');

  return (
    <div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-44" role="img" aria-label="Tren Pergerakan Stok">
        <line x1={padX} y1={padY + plotH} x2={w - padX} y2={padY + plotH} stroke="#E2E8F0" />
        <polyline fill="none" stroke="#16A34A" strokeWidth="2.2" points={ptsIn} />
        <polyline fill="none" stroke="#2563EB" strokeWidth="2.2" points={ptsOut} />
        {data.map((d, i) => (
          <g key={d.date}>
            <circle cx={getX(i)} cy={getY(d.total_in)} r="3" fill="#16A34A">
              <title>{`${formatDateID(d.date)} · Masuk: ${formatNumberID(d.total_in)}`}</title>
            </circle>
            <circle cx={getX(i)} cy={getY(d.total_out)} r="3" fill="#2563EB">
              <title>{`${formatDateID(d.date)} · Keluar: ${formatNumberID(d.total_out)}`}</title>
            </circle>
            <text x={getX(i)} y={h - 8} textAnchor="middle" fontSize="9" fill="#64748B" className="font-mono">
              {formatDateID(d.date).slice(0, 5)}
            </text>
          </g>
        ))}
      </svg>
      <div className="mt-2 flex items-center gap-4 text-xs text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs bg-emerald-600" /> Qty Masuk
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs bg-blue-600" /> Qty Keluar
        </span>
      </div>
    </div>
  );
}

export function TopVarianceChart({
  data,
}: {
  data: Array<{ sku: string; item_name: string; variance_qty: number; variance_value: number }>;
}) {
  if (data.length === 0) {
    return <p className="text-xs text-slate-500 py-8 text-center">Belum ada selisih stock opname yang disubmit.</p>;
  }
  const maxVal = Math.max(...data.map((d) => d.variance_value), 1);
  return (
    <div className="space-y-2.5">
      {data.map((d) => {
        const pct = Math.max(5, Math.round((d.variance_value / maxVal) * 100));
        return (
          <div key={d.sku} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate font-medium text-slate-700">
                {d.sku} · {d.item_name}
              </span>
              <span className="font-mono tabular-nums text-red-600 shrink-0">
                {d.variance_qty > 0 ? `+${formatNumberID(d.variance_qty)}` : formatNumberID(d.variance_qty)} ({formatCurrencyID(d.variance_value)})
              </span>
            </div>
            <div className="h-2 w-full rounded bg-slate-100 overflow-hidden">
              <div className="h-full rounded bg-red-600" style={{ width: `${pct}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function ChickenTrendChart({
  data,
}: {
  data: Array<{ date: string; shift: number; chicken_type: string; total_qty: number }>;
}) {
  if (data.length === 0) {
    return <p className="text-xs text-slate-500 py-8 text-center">Belum ada pencatatan chicken onhand.</p>;
  }
  const grouped = new Map<string, { kecilS1: number; kecilS2: number; besarS1: number; besarS2: number }>();
  for (const r of data) {
    const cur = grouped.get(r.date) ?? { kecilS1: 0, kecilS2: 0, besarS1: 0, besarS2: 0 };
    if (r.chicken_type === 'AYAM_KECIL' && r.shift === 1) cur.kecilS1 += r.total_qty;
    if (r.chicken_type === 'AYAM_KECIL' && r.shift === 2) cur.kecilS2 += r.total_qty;
    if (r.chicken_type === 'AYAM_BESAR' && r.shift === 1) cur.besarS1 += r.total_qty;
    if (r.chicken_type === 'AYAM_BESAR' && r.shift === 2) cur.besarS2 += r.total_qty;
    grouped.set(r.date, cur);
  }
  const entries = [...grouped.entries()];

  return (
    <div className="space-y-3">
      {entries.map(([date, val]) => (
        <div key={date} className="rounded-lg border border-slate-100 bg-slate-50/70 p-3 text-xs">
          <div className="font-mono font-medium text-slate-700 mb-2">{formatDateID(date)}</div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="text-slate-500">Ayam Kecil (Ekor)</div>
              <div className="mt-0.5 font-mono tabular-nums text-slate-900">
                S1: <strong>{formatNumberID(val.kecilS1)}</strong> · S2: <strong>{formatNumberID(val.kecilS2)}</strong>
              </div>
            </div>
            <div>
              <div className="text-slate-500">Ayam Besar (Ekor)</div>
              <div className="mt-0.5 font-mono tabular-nums text-slate-900">
                S1: <strong>{formatNumberID(val.besarS1)}</strong> · S2: <strong>{formatNumberID(val.besarS2)}</strong>
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
