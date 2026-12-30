/**
 * Khung trao đổi (chat) trong hồ sơ trình ký — đồng bộ giao diện với khu vực Ý kiến xử lý của phân hệ Công việc,
 * mở được ở cả trang Chi tiết hồ sơ và từ Danh sách hồ sơ trên cùng một nguồn dữ liệu (`/trinh-ky/<id>/binh-luan/`).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Card } from '@components/common';
import { DangTai, HopThoai, LoiTai, ThongBao } from '@components/signing/ChungUI';
import { signingApi } from '@lib/signing/api';
import { dinhDangDungLuong, dinhDangNgay, GIOI_HAN, LOP_O_NHAP, luuTep, moTaVanBan, TEP_TOI_DA_BYTE, soHoSo } from '@lib/signing/dinhDang';
import { useTai, useToi } from '@lib/signing/hooks';
import { useSigningT } from '@lib/signing/i18n';
import type { BinhLuanHoSo, HoSo, TepBinhLuan } from '@lib/signing/types';

function chuCaiDau(ten: string): string {
  const tu = ten.trim().split(/\s+/);
  return (tu[tu.length - 1] || '?').charAt(0).toUpperCase();
}

const CHU_KY_LAM_MOI_CHAT_MS = 15_000;
const SO_TEP_TOI_DA = 5;

export function HoSoChatNoiDung({
  hoSoId,
  onDaGui,
}: {
  hoSoId: number;
  onDaGui?: (tongMoi: number) => void;
}) {
  const { t, loi, lang } = useSigningT();
  const { toi } = useToi();
  const ds = useTai(
    () => (signingApi.binhLuan ? signingApi.binhLuan(hoSoId) : Promise.resolve([] as BinhLuanHoSo[])),
    [hoSoId],
  );
  const { setDuLieu } = ds;
  const [dangSoan, setDangSoan] = useState(true);
  const [noiDung, setNoiDung] = useState('');
  const [dsTep, setDsTep] = useState<File[]>([]);
  const [dangGui, setDangGui] = useState(false);
  const [dangLamMoi, setDangLamMoi] = useState(false);
  const [thongBaoLoi, setThongBaoLoi] = useState('');

  const hoSoIdRef = useRef(hoSoId);
  const dangGuiRef = useRef(dangGui);
  const dangTaiNgamRef = useRef(false);
  const conHienRef = useRef(true);

  useEffect(() => {
    hoSoIdRef.current = hoSoId;
  }, [hoSoId]);

  useEffect(() => {
    dangGuiRef.current = dangGui;
  }, [dangGui]);

  useEffect(() => {
    conHienRef.current = true;
    return () => {
      conHienRef.current = false;
    };
  }, []);

  const danhSach = ds.duLieu ?? [];

  const lamMoi = useCallback(
    async (thuCong: boolean) => {
      if (!signingApi.binhLuan || dangTaiNgamRef.current) return;
      if (!thuCong && dangGuiRef.current) return;
      const maHienTai = hoSoId;
      dangTaiNgamRef.current = true;
      if (thuCong) {
        setDangLamMoi(true);
        setThongBaoLoi('');
      }
      try {
        const moiNhat = await signingApi.binhLuan(maHienTai);
        if (conHienRef.current && hoSoIdRef.current === maHienTai) {
          setDuLieu(moiNhat);
        }
      } catch (err) {
        if (thuCong && conHienRef.current && hoSoIdRef.current === maHienTai) {
          setThongBaoLoi(loi(err));
        }
      } finally {
        dangTaiNgamRef.current = false;
        if (thuCong && conHienRef.current) {
          setDangLamMoi(false);
        }
      }
    },
    [hoSoId, loi, setDuLieu],
  );

  useEffect(() => {
    if (!signingApi.binhLuan) return undefined;
    const id = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      void lamMoi(false);
    }, CHU_KY_LAM_MOI_CHAT_MS);
    return () => window.clearInterval(id);
  }, [lamMoi]);

  const themTep = (files: FileList | null) => {
    const chon = Array.from(files ?? []);
    if (!chon.length) return;
    const rong = chon.find((f) => f.size === 0);
    const quaLon = chon.find((f) => f.size > TEP_TOI_DA_BYTE);
    if (rong) setThongBaoLoi(t('thamKhao.loiTepRong', { ten: rong.name }));
    else if (quaLon) setThongBaoLoi(t('thamKhao.loiTepQuaLon', { ten: quaLon.name }));
    else if (dsTep.length + chon.length > SO_TEP_TOI_DA) setThongBaoLoi(t('chatHoSo.loiQuaSoTep', { so: SO_TEP_TOI_DA }));
    else {
      setThongBaoLoi('');
      setDsTep([...dsTep, ...chon]);
    }
  };

  const taiTep = async (tep: TepBinhLuan) => {
    setThongBaoLoi('');
    try {
      luuTep(await signingApi.tepBinhLuan(hoSoId, tep.id), tep.ten_tep);
    } catch (err) {
      setThongBaoLoi(loi(err));
    }
  };

  const gui = async () => {
    const chuoi = noiDung.trim();
    if ((!chuoi && !dsTep.length) || dangGui || !signingApi.guiBinhLuan) return;
    setDangGui(true);
    setThongBaoLoi('');
    try {
      const moi = await signingApi.guiBinhLuan(hoSoId, chuoi, dsTep);
      const capNhat = danhSach.some((x) => x.id === moi.id) ? danhSach : [...danhSach, moi];
      setDuLieu(capNhat);
      setNoiDung('');
      setDsTep([]);
      onDaGui?.(capNhat.length);
    } catch (err) {
      setThongBaoLoi(loi(err));
    } finally {
      setDangGui(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-bold text-main flex items-center gap-2">
          <i className="fa-solid fa-comments text-primary" aria-hidden="true" />
          <span>{t('chatHoSo.tieuDe', { so: danhSach.length })}</span>
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            icon="fa-rotate-right"
            isLoading={dangLamMoi}
            disabled={dangLamMoi || dangGui}
            onClick={() => void lamMoi(true)}
          >
            {t('chatHoSo.lamMoi')}
          </Button>
          <Button
            size="sm"
            variant={dangSoan ? 'secondary' : 'primary'}
            icon={dangSoan ? 'fa-chevron-up' : 'fa-pen-to-square'}
            onClick={() => setDangSoan((v) => !v)}
          >
            {t('chatHoSo.themYKien')}
          </Button>
        </div>
      </div>

      {dangSoan && (
        <form
          className="space-y-2.5 rounded-xl border border-primary/30 bg-primary-subtle/50 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            gui();
          }}
        >
          <textarea
            aria-label={t('chatHoSo.nhanNoiDung')}
            placeholder={t('chatHoSo.nhapNoiDung')}
            className={LOP_O_NHAP}
            rows={3}
            maxLength={GIOI_HAN.tinNhan}
            disabled={dangGui}
            value={noiDung}
            onChange={(e) => {
              setNoiDung(e.target.value);
              setThongBaoLoi('');
            }}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                gui();
              }
            }}
          />
          {dsTep.length > 0 && (
            <ul className="flex flex-wrap gap-1.5">
              {dsTep.map((f, i) => (
                <li
                  key={`${f.name}-${i}`}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-2 py-1 text-xs text-main"
                >
                  <i className="fa-regular fa-file text-secondary" aria-hidden="true" />
                  <span className="truncate" title={f.name}>{f.name}</span>
                  <span className="shrink-0 text-muted">{dinhDangDungLuong(f.size)}</span>
                  <button
                    type="button"
                    disabled={dangGui}
                    aria-label={t('chatHoSo.boTep', { ten: f.name })}
                    className="shrink-0 cursor-pointer px-1 text-muted hover:text-danger"
                    onClick={() => setDsTep(dsTep.filter((_, j) => j !== i))}
                  >
                    <i className="fa-solid fa-xmark" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-2.5 py-1 text-xs font-semibold text-primary transition-colors focus-within:ring-2 focus-within:ring-primary-subtle hover:bg-surface-hover">
              <i className="fa-solid fa-paperclip" aria-hidden="true" />
              <span>{t('chatHoSo.dinhKem')}</span>
              <input
                type="file"
                multiple
                disabled={dangGui}
                className="sr-only"
                aria-label={t('chatHoSo.dinhKem')}
                onChange={(e) => {
                  themTep(e.target.files);
                  e.target.value = '';
                }}
              />
            </label>
            <span className="text-xs text-muted">{t('chatHoSo.ghiChuTep')}</span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-muted">
              {noiDung.length}/{GIOI_HAN.tinNhan} {t('chung.kyTu')}
            </span>
            <Button
              type="submit"
              size="sm"
              icon="fa-paper-plane"
              isLoading={dangGui}
              disabled={dangGui || (!noiDung.trim() && !dsTep.length)}
            >
              {t('chatHoSo.gui')}
            </Button>
          </div>
        </form>
      )}
      {thongBaoLoi && <ThongBao>{thongBaoLoi}</ThongBao>}

      {ds.dangTai && !ds.duLieu ? (
        <DangTai />
      ) : ds.loi ? (
        <LoiTai thongBao={loi(ds.loi)} onThuLai={ds.tai} />
      ) : danhSach.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted">{t('chatHoSo.rong')}</p>
      ) : (
        <ol className="max-h-80 space-y-2.5 overflow-y-auto pr-1">
          {danhSach.map((bl) => {
            const laToi = toi?.id === bl.nguoi_gui;
            return (
              <li
                key={bl.id}
                className="flex gap-3 rounded-xl border border-border-subtle bg-surface-hover/70 p-3"
              >
                <span
                  aria-hidden="true"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-subtle text-sm font-bold text-primary"
                >
                  {chuCaiDau(bl.ten_nguoi_gui)}
                </span>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-sm font-bold text-main">
                      {bl.ten_nguoi_gui}
                      {laToi && (
                        <span className="ml-1.5 rounded-full bg-primary-subtle px-2 py-0.5 text-2xs font-semibold text-primary">
                          {t('chatHoSo.ban')}
                        </span>
                      )}
                      {bl.chuc_vu_nguoi_gui && (
                        <span className="ml-1.5 text-xs font-normal text-secondary">· {bl.chuc_vu_nguoi_gui}</span>
                      )}
                    </span>
                    <span className="text-xs text-muted">{dinhDangNgay(bl.created_at, lang)}</span>
                  </div>
                  {bl.noi_dung && <div className="whitespace-pre-wrap break-words text-sm text-main">{bl.noi_dung}</div>}
                  {!!bl.tep_dinh_kem?.length && (
                    <ul className="flex flex-wrap gap-1.5 pt-1">
                      {bl.tep_dinh_kem.map((tep) => (
                        <li key={tep.id} className="max-w-full">
                          <button
                            type="button"
                            aria-label={t('chatHoSo.taiTep', { ten: tep.ten_tep })}
                            title={tep.ten_tep}
                            className="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-2 py-1 text-xs font-medium text-primary hover:border-primary"
                            onClick={() => void taiTep(tep)}
                          >
                            <i className="fa-solid fa-paperclip" aria-hidden="true" />
                            <span className="truncate">{tep.ten_tep}</span>
                            <span className="shrink-0 text-muted">{dinhDangDungLuong(tep.kich_thuoc)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

export default function HoSoChatPanel({ hoSoId }: { hoSoId: number }) {
  return (
    <Card className="p-4">
      <HoSoChatNoiDung hoSoId={hoSoId} />
    </Card>
  );
}

export function HoSoChatDialog({
  hoSo,
  onDong,
  onDaGui,
}: {
  hoSo: Pick<HoSo, 'id' | 'van_ban' | 'so_ho_so' | 'so_ban_chuyen'>;
  onDong: () => void;
  onDaGui?: () => void;
}) {
  const { t } = useSigningT();
  return (
    <HopThoai
      moTieuDe={t('chatHoSo.tieuDeHop', { so: soHoSo(hoSo) })}
      mo
      onDong={onDong}
      chieuRong="38rem"
      chanDuoi={<Button variant="secondary" onClick={onDong}>{t('chung.dong')}</Button>}
    >
      <div className="rounded-lg border border-border-subtle bg-surface-subtle px-3 py-2 text-xs text-secondary break-words">
        <span className="font-semibold text-main">{moTaVanBan(hoSo.van_ban, t)}</span>
        <div className="mt-0.5 text-muted">{t('chatHoSo.luuYVinhVien')}</div>
      </div>
      <HoSoChatNoiDung hoSoId={hoSo.id} onDaGui={() => onDaGui?.()} />
    </HopThoai>
  );
}
