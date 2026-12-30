/**
 * Tài liệu của hồ sơ đang được dựa vào khi tạo quy trình: xem tệp trình ký (bản đã ký nếu đã ký xong) và tải tài liệu
 * tham khảo, ngay cạnh biểu mẫu.
 */
import { useState } from 'react';
import { DangTai, LoiTai, ThongBao } from '@components/signing/ChungUI';
import XemPdf from '@components/signing/XemPdf';
import { signingApi } from '@lib/signing/api';
import { luuTep, moTaVanBan, soHoSo } from '@lib/signing/dinhDang';
import { useTai } from '@lib/signing/hooks';
import { useSigningT } from '@lib/signing/i18n';
import type { HoSoChiTiet } from '@lib/signing/types';

export default function TaiLieuNguon({ hoSo }: { hoSo: HoSoChiTiet }) {
  const { t, loi } = useSigningT();
  const [thongBao, setThongBao] = useState('');
  const tep = useTai(async () => {
    const blob = await (hoSo.trang_thai === 'HOAN_THANH' ? signingApi.tepDaKy(hoSo.id) : signingApi.tepGoc(hoSo.id));
    return blob.arrayBuffer();
  }, [hoSo.id]);
  const thamKhao = hoSo.tai_lieu_tham_khao ?? [];
  const tai = async (tepId: number, ten: string) => {
    setThongBao('');
    try {
      luuTep(await signingApi.taiThamKhao(hoSo.id, tepId), ten);
    } catch (err) {
      setThongBao(loi(err));
    }
  };

  return (
    <section className="min-w-0 space-y-2 lg:max-h-[68vh] lg:overflow-y-auto lg:pr-1" aria-label={t('taoTu.taiLieuNguon', { so: soHoSo(hoSo) })}>
      <h3 className="text-sm font-bold text-main">{t('taoTu.taiLieuNguon', { so: soHoSo(hoSo) })}</h3>
      <p className="text-sm text-main break-words">{moTaVanBan(hoSo.van_ban, t)}</p>
      {thamKhao.length > 0 && (
        <ul className="space-y-1 text-sm">
          {thamKhao.map((f) => (
            <li key={f.id}>
              <button type="button" className="inline-flex cursor-pointer items-center gap-1.5 break-all text-left text-primary hover:underline"
                onClick={() => tai(f.id, f.ten_tep)}>
                <i className="fa-solid fa-paperclip" aria-hidden="true" />{f.ten_tep}
              </button>
            </li>
          ))}
        </ul>
      )}
      {thongBao && <ThongBao>{thongBao}</ThongBao>}
      {tep.loi ? <LoiTai thongBao={loi(tep.loi)} onThuLai={tep.tai} />
        : tep.duLieu ? <XemPdf duLieu={tep.duLieu} /> : <DangTai />}
    </section>
  );
}
