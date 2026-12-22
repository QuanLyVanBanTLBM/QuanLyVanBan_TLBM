import { forwardRef, useImperativeHandle, useState } from 'react';
import { signingApi } from '@lib/signing/api';
import { useTai } from '@lib/signing/hooks';
import { useSigningT } from '@lib/signing/i18n';
import { Button } from '@components/common';

export interface CauHinhOtpKyHandle {
  kiemTraTruocKhiLuu: (sdtHienTai: string) => boolean;
  canLuu: (sdtDaDoi: boolean) => boolean;
  luu: () => Promise<boolean>;
}

export const CauHinhOtpKy = forwardRef<CauHinhOtpKyHandle, { nguoiDungId: number }>(
  function CauHinhOtpKy({ nguoiDungId }, ref) {
    const { t, loi } = useSigningT();
    const cauHinh = useTai(() => signingApi.cauHinhOtpKy(nguoiDungId), [nguoiDungId]);
    const [nhapBat, setNhapBat] = useState<boolean | null>(null);
    const [dangLuu, setDangLuu] = useState(false);
    const [loiLuu, setLoiLuu] = useState<unknown>(null);
    const [loiThieuSdt, setLoiThieuSdt] = useState(false);

    const batHienTai = nhapBat ?? cauHinh.duLieu?.bat ?? false;

    useImperativeHandle(
      ref,
      () => ({
        kiemTraTruocKhiLuu: (sdtHienTai: string) => {
          const thieu = Boolean(cauHinh.duLieu && batHienTai && !sdtHienTai.trim());
          setLoiThieuSdt(thieu);
          return !thieu;
        },
        canLuu: (sdtDaDoi: boolean) =>
          Boolean(
            cauHinh.duLieu &&
              (batHienTai !== cauHinh.duLieu.bat ||
                (batHienTai && (sdtDaDoi || cauHinh.duLieu.can_xac_nhan_sdt)))
          ),
        luu: async () => {
          setDangLuu(true);
          setLoiLuu(null);
          setLoiThieuSdt(false);
          try {
            cauHinh.setDuLieu(await signingApi.datCauHinhOtpKy(nguoiDungId, batHienTai));
            setNhapBat(null);
            return true;
          } catch (err) {
            setLoiLuu(err);
            cauHinh.tai();
            return false;
          } finally {
            setDangLuu(false);
          }
        },
      }),
      [batHienTai, cauHinh, nguoiDungId]
    );

    const loiHienTai = loiLuu || cauHinh.loi;
    return (
      <div className="space-y-1 rounded-lg border border-border-subtle p-3">
        <label className="flex items-center gap-2 text-sm font-semibold text-main">
          <input
            type="checkbox"
            role="switch"
            checked={batHienTai}
            disabled={dangLuu || cauHinh.dangTai || !cauHinh.duLieu}
            onChange={(e) => {
              setNhapBat(e.target.checked);
              setLoiLuu(null);
              setLoiThieuSdt(false);
            }}
          />
          {t('quanTri.kyBangOtp')}
        </label>
        {cauHinh.duLieu?.can_xac_nhan_sdt && batHienTai && (
          <p className="text-xs text-warning">{t('quanTri.capNhatSoNhanOtpKy')}</p>
        )}
        {loiThieuSdt && (
          <p className="text-xs text-danger" role="alert">
            {t('loi.ky_otp_chua_co_sdt')}
          </p>
        )}
        {loiHienTai ? <p className="text-xs text-danger" role="alert">{loi(loiHienTai)}</p> : null}
        {Boolean(cauHinh.loi) && (
          <Button type="button" size="sm" variant="secondary" onClick={cauHinh.tai}>{t('chung.thuLai')}</Button>
        )}
        {cauHinh.dangTai && <p role="status" className="text-xs text-muted">{t('chung.dangTai')}</p>}
      </div>
    );
  }
);
