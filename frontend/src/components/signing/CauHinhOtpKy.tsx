import { useId, useState } from 'react';
import { signingApi } from '@lib/signing/api';
import { useTai } from '@lib/signing/hooks';
import { useSigningT } from '@lib/signing/i18n';
import { Button } from '@components/common';

export function CauHinhOtpKy({ nguoiDungId }: { nguoiDungId: number }) {
  const { t, loi } = useSigningT();
  const idMoTa = useId();
  const cauHinh = useTai(() => signingApi.cauHinhOtpKy(nguoiDungId), [nguoiDungId]);
  const [dangLuu, setDangLuu] = useState(false);
  const [loiLuu, setLoiLuu] = useState<unknown>(null);
  const [daLuu, setDaLuu] = useState(false);

  const capNhat = async (bat: boolean) => {
    setDangLuu(true);
    setLoiLuu(null);
    setDaLuu(false);
    try {
      cauHinh.setDuLieu(await signingApi.datCauHinhOtpKy(nguoiDungId, bat));
      setDaLuu(true);
    } catch (err) {
      setLoiLuu(err);
      cauHinh.tai();
    } finally {
      setDangLuu(false);
    }
  };

  const loiHienTai = loiLuu || cauHinh.loi;
  return (
    <div className="space-y-1 rounded-lg border border-border-subtle p-3">
      <label className="flex items-center gap-2 text-sm font-semibold text-main">
        <input
          type="checkbox"
          role="switch"
          checked={cauHinh.duLieu?.bat ?? false}
          disabled={dangLuu || cauHinh.dangTai || !cauHinh.duLieu}
          aria-describedby={idMoTa}
          onChange={(e) => void capNhat(e.target.checked)}
        />
        {t('quanTri.kyBangOtp')}
      </label>
      <p id={idMoTa} className="text-xs text-muted">{t('quanTri.kyBangOtpMoTa')}</p>
      {cauHinh.duLieu?.can_xac_nhan_sdt && (
        <Button type="button" size="sm" variant="secondary" disabled={dangLuu || cauHinh.dangTai}
          onClick={() => void capNhat(true)}>{t('quanTri.capNhatSoNhanOtpKy')}</Button>
      )}
      {loiHienTai ? <p className="text-xs text-danger" role="alert">{loi(loiHienTai)}</p> : null}
      {Boolean(cauHinh.loi) && (
        <Button type="button" size="sm" variant="secondary" onClick={cauHinh.tai}>{t('chung.thuLai')}</Button>
      )}
      {cauHinh.dangTai && <p role="status" className="text-xs text-muted">{t('chung.dangTai')}</p>}
      {daLuu && <p role="status" className="text-xs text-success">{t('quanTri.daLuuOtpKy')}</p>}
    </div>
  );
}
