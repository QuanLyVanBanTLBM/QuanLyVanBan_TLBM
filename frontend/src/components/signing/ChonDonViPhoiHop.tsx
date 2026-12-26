/** Chọn nhiều đơn vị phòng ban phối hợp (#901): ô lọc, danh sách đánh dấu và các thẻ đã chọn. */
import { useState } from 'react';
import { boDau, LOP_O_NHAP } from '@lib/signing/dinhDang';
import { useSigningT } from '@lib/signing/i18n';
import type { DonViLuaChon } from '@lib/signing/types';

export default function ChonDonViPhoiHop({ dsDonVi, donViChinh, chon, onDoi }: {
  dsDonVi: DonViLuaChon[];
  /** Đơn vị chính của hồ sơ: không đồng thời là đơn vị phối hợp */
  donViChinh: string;
  chon: number[];
  onDoi: (moi: number[]) => void;
}) {
  const { t } = useSigningT();
  const [mo, setMo] = useState(false);
  const [q, setQ] = useState('');
  const chonDuoc = dsDonVi.filter((d) => String(d.id) !== donViChinh);
  const daChon = chonDuoc.filter((d) => chon.includes(d.id));
  const tuKhoa = boDau(q.trim());
  const hien = chonDuoc.filter((d) => !tuKhoa || boDau(`${d.ten} ${d.ten_khoi ?? ''}`).includes(tuKhoa));
  const dao = (id: number) => onDoi(chon.includes(id) ? chon.filter((x) => x !== id) : [...chon, id]);

  return (
    <div role="group" aria-label={t('phoiHop.tieuDe')} className="space-y-2">
      <div className="text-sm font-semibold text-main">{t('phoiHop.tieuDe')}</div>
      {daChon.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {daChon.map((d) => (
            <li key={d.id} className="inline-flex items-center gap-1.5 rounded-full bg-primary-subtle px-2.5 py-1 text-xs font-semibold text-primary">
              {d.ten}
              <button type="button" className="cursor-pointer hover:text-danger" aria-label={t('phoiHop.bo', { ten: d.ten })}
                onClick={() => dao(d.id)}>
                <i className="fa-solid fa-xmark" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" aria-expanded={mo} onClick={() => setMo(!mo)}
        className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-border-subtle bg-surface px-3.5 py-2 text-sm font-semibold text-main hover:bg-surface-hover transition-colors">
        <i className={`fa-solid ${mo ? 'fa-chevron-up' : 'fa-plus'} text-primary`} aria-hidden="true" />
        {t(mo ? 'phoiHop.dong' : 'phoiHop.chon')}
      </button>
      {mo && <>
      <input className={LOP_O_NHAP} value={q} placeholder={t('phoiHop.tim')} aria-label={t('phoiHop.tim')}
        onChange={(e) => setQ(e.target.value)} />
      <div className="max-h-40 overflow-y-auto rounded-lg border border-border-subtle">
        {hien.length === 0 && <div className="p-3 text-sm text-muted">{t('phoiHop.khongCo')}</div>}
        {hien.map((d) => (
          <label key={d.id} className="flex cursor-pointer items-center gap-2 border-b border-border-subtle px-3 py-2 text-sm text-main last:border-0 hover:bg-surface-hover">
            <input type="checkbox" checked={chon.includes(d.id)} onChange={() => dao(d.id)} />
            <span className="min-w-0 break-words">{d.ten}{d.ten_khoi ? ` (${d.ten_khoi})` : ''}</span>
          </label>
        ))}
      </div>
      </>}
      <p className="text-xs text-muted">{t('phoiHop.ghiChu')}</p>
    </div>
  );
}
