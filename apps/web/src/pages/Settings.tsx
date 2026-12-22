// SPDX-License-Identifier: GPL-3.0-or-later
// Cài đặt: thông tin trang trại, đơn giá nước / công mặc định, tài khoản nhận chuyển khoản, chân phiếu in, dữ liệu mẫu, sao lưu,
// giao diện & ngôn ngữ, tài khoản & điều khoản.
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ShopDto } from '@farm/shared';
import { FileSpreadsheet, Download } from 'lucide-react';
import { api, download, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { toast, useApp } from '../lib/store.ts';
import { Appearance } from '../components/Appearance.tsx';
import { LegalSummary } from '../components/Terms.tsx';
import { Button, Card, Field, Input, Loading, PageHeader, Switch, Tabs } from '../components/ui.tsx';
import { OnboardingSettingsCard } from '../onboarding/index.ts';

type Tab = 'shop' | 'appearance' | 'account';

export default function Settings() {
  const can = useApp((s) => s.can);
  const [sp, setSp] = useSearchParams();
  const items: { id: Tab; label: string }[] = [
    ...(can('settings.manage') ? [{ id: 'shop' as Tab, label: t('Trang trại') }] : []),
    { id: 'appearance', label: t('Giao diện & ngôn ngữ') },
    { id: 'account', label: t('Tài khoản & điều khoản') },
  ];
  const want = sp.get('tab') ?? '';
  const tab: Tab = items.find((i) => i.id === want)?.id ?? items[0]!.id;
  const setTab = (v: Tab) => setSp({ tab: v }, { replace: true });
  return (
    <div>
      <PageHeader title={t('Cài đặt')} />
      <Tabs value={tab} onChange={setTab} items={items} />
      {tab === 'shop' && <Shop />}
      {tab === 'appearance' && (
        <div className="space-y-4">
          <div data-tour="settings-appearance">
            <Appearance />
          </div>
          <OnboardingSettingsCard />
        </div>
      )}
      {tab === 'account' && (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <Account />
          <Card title={t('Điều khoản sử dụng và miễn trừ trách nhiệm')}>
            <LegalSummary />
          </Card>
        </div>
      )}
    </div>
  );
}

function Shop() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['shop'], queryFn: () => api.get<ShopDto>('/shop') });
  const [f, setF] = useState<ShopDto | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (q.data) setF(q.data);
  }, [q.data]);
  if (!f) return <Loading />;
  const dirty = JSON.stringify(f) !== JSON.stringify(q.data);
  const save = async () => {
    setBusy(true);
    try {
      await api.put('/shop', f);
      await qc.invalidateQueries({ queryKey: ['shop'] });
      toast(t('Đã lưu'));
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-500">{t('Hiện trên giao diện, phiếu xuất bán và sổ lứa in ra.')}</p>
        <Button onClick={save} loading={busy} disabled={!dirty} data-tour="settings-save">
          {dirty ? t('Lưu thay đổi') : t('Đã lưu')}
        </Button>
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Card title={t('Thông tin trang trại')} tour="settings-shop">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('Tên trang trại')} className="sm:col-span-2">
              <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
            </Field>
            <Field label={t('Địa chỉ')}>
              <Input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} />
            </Field>
            <Field label={t('Số điện thoại')}>
              <Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
            </Field>
            <Field label={t('Mã số thuế')}>
              <Input value={f.taxCode} onChange={(e) => setF({ ...f, taxCode: e.target.value })} />
            </Field>
            <Field label={t('Múi giờ')} hint={t('Dùng để tính ngày của báo cáo. Để trống: theo giờ của máy chạy phần mềm.')}>
              <Input value={f.timezone} placeholder="Asia/Ho_Chi_Minh" onChange={(e) => setF({ ...f, timezone: e.target.value })} />
            </Field>
            <Field label={t('Đơn giá nước (đ / m³)')} hint={t('Mặc định khi ghi nhật ký nước')}>
              <Input type="number" min={0} value={f.waterRate || ''} onChange={(e) => setF({ ...f, waterRate: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
            </Field>
            <Field label={t('Đơn giá công (đ / giờ)')} hint={t('Mặc định khi ghi nhật ký công lao động')}>
              <Input type="number" min={0} value={f.laborRate || ''} onChange={(e) => setF({ ...f, laborRate: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
            </Field>
            <Field label={t('Dòng cuối phiếu in')} className="sm:col-span-2">
              <Input value={f.receiptFooter} onChange={(e) => setF({ ...f, receiptFooter: e.target.value })} />
            </Field>
          </div>
        </Card>
        <Card title={t('Tài khoản nhận chuyển khoản')} tour="settings-bank">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('Ngân hàng')}>
              <Input value={f.bankName} onChange={(e) => setF({ ...f, bankName: e.target.value })} />
            </Field>
            <Field label={t('Số tài khoản')}>
              <Input value={f.bankAccountNo} onChange={(e) => setF({ ...f, bankAccountNo: e.target.value.trim() })} />
            </Field>
            <Field label={t('Tên chủ tài khoản')} className="sm:col-span-2">
              <Input value={f.bankAccountName} onChange={(e) => setF({ ...f, bankAccountName: e.target.value.toUpperCase() })} />
            </Field>
          </div>
        </Card>
        <DataTools />
        <OrdersExcel />
      </div>
    </div>
  );
}

function Account() {
  const me = useApp((s) => s.me)!;
  const [f, setF] = useState({ current: '', next: '', next2: '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (f.next !== f.next2) return toast(t('Hai mật khẩu không khớp'), 'error');
    setBusy(true);
    try {
      await api.post('/auth/password', { current: f.current, next: f.next });
      setF({ current: '', next: '', next2: '' });
      toast(t('Đã đổi mật khẩu'));
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title={t('Đổi mật khẩu · {name}', { name: `${me.fullName} (@${me.username})` })}>
      <div className="space-y-3">
        <Field label={t('Mật khẩu hiện tại')}>
          <Input type="password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} autoComplete="current-password" />
        </Field>
        <Field label={t('Mật khẩu mới')}>
          <Input type="password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} autoComplete="new-password" />
        </Field>
        <Field label={t('Nhập lại mật khẩu mới')}>
          <Input type="password" value={f.next2} onChange={(e) => setF({ ...f, next2: e.target.value })} autoComplete="new-password" />
        </Field>
        <Button onClick={save} loading={busy} disabled={!f.current || f.next.length < 8}>
          {t('Đổi mật khẩu')}
        </Button>
      </div>
    </Card>
  );
}

/** Nạp danh mục mẫu (chỉ khi danh mục trống) và sao lưu ngay. */
function DataTools() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState('');
  const run = async (k: string, f: () => Promise<unknown>, ok: string) => {
    setBusy(k);
    try {
      await f();
      await qc.invalidateQueries();
      toast(ok);
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy('');
    }
  };
  return (
    <Card title={t('Dữ liệu')}>
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" loading={busy === 'seed'} onClick={() => void run('seed', () => api.post('/demo/seed'), t('Đã nạp dữ liệu mẫu'))}>
            {t('Nạp dữ liệu mẫu')}
          </Button>
          <span className="text-slate-500">{t('Chỉ dùng khi danh mục còn trống: trại mẫu nuôi heo và trồng rau với 4 khu, 2 giống có định mức và lịch công việc, vật tư có tồn đầu, 2 lứa đang nuôi trồng có nhật ký, thu hoạch và 1 đơn bán mẫu.')}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" loading={busy === 'backup'} onClick={() => void run('backup', () => api.post('/backups'), t('Đã sao lưu'))}>
            {t('Sao lưu ngay')}
          </Button>
          <span className="text-slate-500">{t('Bản sao lưu lưu trong thư mục dữ liệu của phần mềm.')}</span>
        </div>
      </div>
    </Card>
  );
}

const fileSize = (b: number) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.ceil(b / 1024)} KB`);

/** Excel đơn bán hằng ngày cạnh bản sao lưu: công tắc (mặc định bật), danh sách file, tải về. */
function OrdersExcel() {
  const qc = useQueryClient();
  const xl = useQuery({
    queryKey: ['orders-excel'],
    queryFn: () => api.get<{ enabled: boolean; keep: number; items: { name: string; size: number; createdAt: number }[] }>('/backups/orders-excel'),
  });
  const save = async (on: boolean) => {
    try {
      await api.put('/backups/orders-excel', { enabled: on });
      toast(on ? t('Đã bật xuất Excel đơn hàng hằng ngày') : t('Đã tắt xuất Excel đơn hàng hằng ngày'));
      void qc.invalidateQueries({ queryKey: ['orders-excel'] });
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  const items = xl.data?.items ?? [];
  return (
    <Card title={t('Excel đơn hàng hằng ngày')}>
      <div className="space-y-3 text-sm" data-tour="orders-excel">
        <div className="flex items-start gap-3">
          <Switch checked={xl.data?.enabled ?? true} disabled={!xl.data} onChange={(v) => void save(v)} label={t('Xuất Excel danh sách đơn hàng mỗi ngày')} />
          <div>
            <div className="font-medium">{t('Xuất Excel danh sách đơn hàng mỗi ngày')}</div>
            <div className="text-slate-500">
              {t('Sau mỗi ngày, tự lưu file Excel các đơn bán, dòng hàng và phiếu xuất theo lô của ngày đó cạnh bản sao lưu. Giữ {n} bản gần nhất. Mở được bằng Excel hoặc Google Sheets mà không cần phần mềm.', { n: xl.data?.keep ?? 5 })}
            </div>
          </div>
        </div>
        {items.length > 0 ? (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-700 dark:border-slate-700">
            {items.map((f) => (
              <li key={f.name} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <span className="flex items-center gap-2 font-mono text-xs">
                  <FileSpreadsheet size={14} className="text-emerald-600" /> {f.name}
                </span>
                <span className="flex items-center gap-3">
                  <span className="text-xs text-slate-500">{fileSize(f.size)}</span>
                  <Button size="sm" variant="outline" onClick={() => void download(`/backups/orders-excel/${encodeURIComponent(f.name)}/download`, f.name).catch((e) => toast(errMsg(e), 'error'))}>
                    <Download size={14} /> {t('Tải về')}
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="text-slate-500">{t('Chưa có file nào. File của một ngày được tạo sau khi ngày đó kết thúc (ngày không có đơn thì không tạo file).')}</div>
        )}
      </div>
    </Card>
  );
}
