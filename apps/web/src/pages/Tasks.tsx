// SPDX-License-Identifier: GPL-3.0-or-later
// Lịch công việc: việc hôm nay, quá hạn, sắp tới (sinh tự động theo ngày tuổi của lứa hoặc thêm tay); đánh dấu xong / bỏ qua có lý do.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import type { BatchRowDto, TaskDto, UserDto } from '@farm/shared';
import { api, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fromLocalInput, toLocalInput } from '../lib/format.ts';
import { newKey } from '../lib/live.ts';
import { toast, useApp } from '../lib/store.ts';
import { Button, Field, Input, Loading, Modal, PageHeader, Select, Switch, Tabs } from '../components/ui.tsx';
import { TaskTable } from './BatchDetail.tsx';

type View = 'today' | 'overdue' | 'upcoming' | 'open' | 'done';

export default function Tasks() {
  const can = useApp((s) => s.can);
  const qc = useQueryClient();
  const [view, setView] = useState<View>('today');
  const [mine, setMine] = useState(false);
  const [add, setAdd] = useState(false);
  const qs = new URLSearchParams({ view, ...(mine ? { mine: 'true' } : {}) }).toString();
  const list = useQuery({ queryKey: ['tasks', qs], queryFn: () => api.get<TaskDto[]>(`/tasks?${qs}`) });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['tasks'] });
    void qc.invalidateQueries({ queryKey: ['batch'] });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
  };
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Lịch công việc')}
        subtitle={t('Việc sinh tự động theo ngày tuổi của lứa (tiêm phòng, bón phân, phun thuốc…) và việc thêm tay')}
        actions={
          can('task.manage') && (
            <Button onClick={() => setAdd(true)} data-tour="tasks-new">
              <Plus size={16} /> {t('Thêm việc')}
            </Button>
          )
        }
      />
      <div data-tour="tasks-tabs">
        <Tabs
          value={view}
          onChange={setView}
          items={[
            { id: 'today', label: t('Hôm nay') },
            { id: 'overdue', label: t('Quá hạn') },
            { id: 'upcoming', label: t('Sắp tới') },
            { id: 'open', label: t('Chưa làm') },
            { id: 'done', label: t('Đã xong') },
          ]}
        />
      </div>
      <div className="flex items-center gap-2 text-sm">
        <Switch checked={mine} onChange={setMine} label={t('Chỉ việc của tôi')} /> {t('Chỉ việc của tôi')}
      </div>
      {list.isLoading ? <Loading /> : <TaskTable rows={list.data ?? []} onDone={refresh} showBatch />}
      {add && <TaskModal onClose={() => setAdd(false)} onDone={refresh} />}
    </div>
  );
}

function TaskModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const can = useApp((s) => s.can);
  const [key] = useState(newKey);
  const batches = useQuery({ queryKey: ['batches', 'status=active'], queryFn: () => api.get<BatchRowDto[]>('/batches?status=active') });
  const users = useQuery({ queryKey: ['users'], queryFn: () => api.get<UserDto[]>('/users'), enabled: can('users.manage') });
  const [f, setF] = useState({ batchId: '', title: '', dueAt: toLocalInput(Date.now()), assigneeId: '', note: '' });
  const m = useMutation({
    mutationFn: () => api.post('/tasks', { clientKey: key, batchId: f.batchId || null, title: f.title, dueAt: fromLocalInput(f.dueAt), assigneeId: f.assigneeId || null, note: f.note }),
    onSuccess: () => {
      onDone();
      toast(t('Đã thêm việc'));
      onClose();
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Thêm việc')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button loading={m.isPending} disabled={!f.title.trim()} onClick={() => m.mutate()}>
            {t('Lưu')}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Việc')} className="sm:col-span-2">
          <Input autoFocus value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
        </Field>
        <Field label={t('Lứa')}>
          <Select value={f.batchId} onChange={(e) => setF({ ...f, batchId: e.target.value })}>
            <option value="">{t('Việc chung của trại')}</option>
            {(batches.data ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} · {b.breedName}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Hạn')}>
          <Input type="datetime-local" value={f.dueAt} onChange={(e) => setF({ ...f, dueAt: e.target.value })} />
        </Field>
        {users.data && (
          <Field label={t('Giao cho')}>
            <Select value={f.assigneeId} onChange={(e) => setF({ ...f, assigneeId: e.target.value })}>
              <option value="">{t('Chưa giao')}</option>
              {users.data
                .filter((u) => u.active)
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName}
                  </option>
                ))}
            </Select>
          </Field>
        )}
        <Field label={t('Ghi chú')} className="sm:col-span-2">
          <Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}
