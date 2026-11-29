/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 需求文档库：广告推荐系统一广告一 PRD。
 * 列表口径与系统方案库对齐：说明横幅 → 搜索区 → 统计卡片（随筛选）→ 操作区 → 表格。
 * 更新机制为「检测规则变更 → 确认同步」，不静默覆盖手动编辑内容（详情页执行同步）。
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert, Button, DatePicker, Empty, Form, Input, Modal, Popover, Select, Switch, Table, Tag, message } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { ExportOutlined, FileTextOutlined, HistoryOutlined, ReloadOutlined, SearchOutlined, SyncOutlined, ThunderboltOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import dayjs, { type Dayjs } from 'dayjs'
import { ALGORITHM_TYPE_OPTIONS } from '@mftb/contracts/recommendConstants'
import { useAuth } from '@/contexts/AuthContext'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import StatCards from '@/components/StatCards'
import {
  detectPrdRuleChanges, fetchAdPrdDocs, generateAdPrdDocs, updateAdPrdStatus,
  type AdPrdDoc, type AdPrdQuery,
} from '@/api/docPrdLibrary'
import './prdDoc.css'

const { RangePicker } = DatePicker

const STATUS_ACTIVE = 1
const STATUS_ARCHIVED = 0

/** 广告类型 → antd 标签色（与算法库卡片色系同族） */
const AD_TAG_COLOR: Record<number, string> = {
  1: 'gold', 2: 'green', 3: 'magenta', 4: 'purple', 5: 'orange', 6: 'blue', 7: 'lime',
  11: 'geekblue', 12: 'cyan', 13: 'volcano', 14: 'red', 15: 'blue', 16: 'purple',
}

interface FilterForm {
  title?: string
  adType?: number
  syncStatus?: number
  status?: number
  updatedRange?: [Dayjs, Dayjs] | null
}

function toQuery(values: FilterForm, page: number, size: number): AdPrdQuery {
  return {
    title: values.title,
    adType: values.adType,
    syncStatus: values.syncStatus,
    status: values.status,
    updatedFrom: values.updatedRange?.[0]?.format('YYYY-MM-DD'),
    updatedTo: values.updatedRange?.[1]?.format('YYYY-MM-DD'),
    page,
    size,
  }
}

export default function DocPrdLibrary() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { user, hasPermission } = useAuth()
  const canEdit = hasPermission('doc-prd-library:edit')
  const [form] = Form.useForm<FilterForm>()
  const [rows, setRows] = useState<AdPrdDoc[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(20)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const [busy, setBusy] = useState<'generate' | 'detect' | null>(null)
  /** 统计口径快照：条件变更时重跑计数动画（§E.8） */
  const [stats, setStats] = useState({ total: 0, pending: 0, month: 0, archived: 0 })
  const [statsKey, setStatsKey] = useState('')

  const load = useCallback(async (targetPage = page, targetSize = size) => {
    setLoading(true)
    setFailed(null)
    try {
      const values = form.getFieldsValue()
      const query = toQuery(values, targetPage, targetSize)
      const result = await fetchAdPrdDocs(query)
      setRows(result.records)
      setTotal(result.total)
      setPage(result.page)
      setSize(result.size)
      // 统计与列表同口径：同一份筛选条件取全量（文档量级为广告类型数，百级以内）
      const all = await fetchAdPrdDocs({ ...query, page: 1, size: 500 })
      const monthStart = dayjs().startOf('month').format('YYYY-MM-DD')
      setStats({
        total: all.total,
        pending: all.records.filter(d => d.syncStatus === 1).length,
        month: all.records.filter(d => d.updatedAt.slice(0, 10) >= monthStart).length,
        archived: all.records.filter(d => d.status === STATUS_ARCHIVED).length,
      })
      setStatsKey(JSON.stringify(toQuery(values, 1, 1)))
    } catch (error) {
      setFailed(error instanceof Error ? error.message : '加載失敗')
    } finally {
      setLoading(false)
    }
  }, [form, page, size])

  useEffect(() => { void load(1) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const handleSearch = () => { void load(1) }
  const handleReset = () => {
    form.resetFields()
    void load(1)
  }

  /** 统计卡下钻：把对应口径写回筛选并重新查询 */
  const drill = (patch: Partial<FilterForm>) => {
    // antd setFieldsValue 的 RecursivePartial 类型不接受 RangePicker 的 null，这里按表单值类型收口
    form.setFieldsValue(patch as Parameters<typeof form.setFieldsValue>[0])
    void load(1)
  }

  const handleGenerate = async () => {
    setBusy('generate')
    try {
      const result = await generateAdPrdDocs()
      Modal.success({
        title: '一鍵生成完成',
        className: 'custom-confirm-modal',
        content: (
          <div className="confirm-info-card">
            <div className="confirm-info-row"><span>應建檔廣告：</span><b>{result.expected} 類</b></div>
            <div className="confirm-info-row"><span>已有文檔：</span><b>{result.existing} 份</b></div>
            <div className="confirm-info-row"><span>本次新建：</span><b>{result.inserted} 份</b></div>
            <p style={{ margin: '8px 0 0', color: 'var(--text-2)' }}>
              {result.inserted > 0 ? '已按模板為缺失廣告建檔，可進入詳情補充截圖與規則。' : '全部廣告均已建檔，無需生成。'}
            </p>
          </div>
        ),
      })
      await load(1)
    } catch {
      // request.ts 已统一弹错
    } finally {
      setBusy(null)
    }
  }

  const handleDetect = async () => {
    setBusy('detect')
    try {
      const found = await detectPrdRuleChanges()
      Modal.info({
        title: '規則變更檢測完成',
        className: 'custom-confirm-modal',
        width: 520,
        content: found.length ? (
          <div>
            <p style={{ color: 'var(--text-2)' }}>以下廣告的規則配置相對文檔基線有變更，已標記「待同步」。進入詳情可預覽變化並確認同步：</p>
            {found.map(item => (
              <div key={item.adType} className="confirm-info-row" style={{ display: 'block', marginBottom: 8 }}>
                <b>{item.adName}</b>
                <ul style={{ margin: '4px 0 0', paddingLeft: 20, color: 'var(--text-2)' }}>
                  {item.changes.map(c => <li key={c}>{c}</li>)}
                </ul>
              </div>
            ))}
          </div>
        ) : <p style={{ color: 'var(--text-2)' }}>全部文檔的規則基線與最新配置一致，無需同步。</p>,
      })
      await load()
    } catch {
      // request.ts 已统一弹错
    } finally {
      setBusy(null)
    }
  }

  /** 导出当前筛选口径的清单 CSV（BOM 头兼容 Excel） */
  const handleExport = async () => {
    try {
      const values = form.getFieldsValue()
      const all = await fetchAdPrdDocs({ ...toQuery(values, 1, 500) })
      const head = ['文檔編號', '文檔標題', '廣告類型', '業務頻道', '當前版本', '同步狀態', '狀態', '最後更新人', '更新時間']
      const lines = all.records.map(d => [
        d.docNo, d.title, d.adName, d.bizChannels.join('、'), d.currentVersion,
        d.syncStatus === 1 ? '待同步' : '已同步', d.status === 1 ? '生效' : '已歸檔', d.updatedBy, d.updatedAt,
      ].map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      const blob = new Blob([`\uFEFF${head.join(',')}\n${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `需求文檔庫清單_${dayjs().format('YYYYMMDD_HHmm')}.csv`
      a.click()
      URL.revokeObjectURL(url)
      message.success(`已導出 ${all.records.length} 份文檔清單`)
    } catch (error) {
      message.error(error instanceof Error ? error.message : '導出失敗')
    }
  }

  /** 归档/启用必须二次确认（规范 §B.8） */
  const handleToggleStatus = (row: AdPrdDoc) => {
    const nextStatus = row.status === STATUS_ACTIVE ? STATUS_ARCHIVED : STATUS_ACTIVE
    const archiving = nextStatus === STATUS_ARCHIVED
    Modal.confirm({
      title: archiving ? '確認歸檔該文檔？' : '確認啟用該文檔？',
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      content: (
        <div className="confirm-info-card">
          <div className="confirm-info-row"><span>文檔：</span><b>{row.title}</b></div>
          <div className="confirm-info-row"><span>當前版本：</span><b>{row.currentVersion}</b></div>
          <p style={{ margin: '8px 0 0', color: 'var(--text-2)' }}>
            {archiving ? '歸檔後退出默認列表，歷史版本與變更記錄保留可查。' : '啟用後恢復默認列表展示。'}
          </p>
        </div>
      ),
      okText: t('common.confirm'),
      cancelText: t('common.cancel'),
      onOk: async () => {
        await updateAdPrdStatus(row.id, nextStatus as 0 | 1, user?.username)
        message.success(archiving ? '已歸檔' : '已啟用')
        await load()
      },
    })
  }

  const columns: ColumnsType<AdPrdDoc> = useMemo(() => [
    {
      key: 'title', title: '文檔標題', dataIndex: 'title', ellipsis: true,
      render: (value: string, row) => (
        <a onClick={() => navigate(`/doc-prd-library/detail?id=${row.id}`)}>
          <FileTextOutlined style={{ marginRight: 6, color: 'var(--info)' }} />{value}
        </a>
      ),
    },
    {
      key: 'adType', title: '廣告類型', dataIndex: 'adName', width: 140,
      render: (value: string, row) => <Tag color={AD_TAG_COLOR[row.adType] ?? 'blue'}>{value}</Tag>,
    },
    {
      key: 'channels', title: '業務頻道', dataIndex: 'bizChannels', width: 180,
      render: (value: string[]) => <>{value.map(c => <Tag key={c}>{c}</Tag>)}</>,
    },
    { key: 'version', title: '當前版本', dataIndex: 'currentVersion', width: 100, render: (value: string) => <Tag color="blue">{value}</Tag> },
    {
      key: 'sync', title: '同步狀態', dataIndex: 'syncStatus', width: 120,
      render: (value: number, row) => value === 1 ? (
        <Popover content={<div style={{ maxWidth: 280 }}>{row.syncHint || '規則配置有變更，待同步'}</div>} title="規則變化">
          <Tag color="orange" style={{ cursor: 'help' }}>待同步</Tag>
        </Popover>
      ) : <Tag color="green">已同步</Tag>,
    },
    {
      key: 'status', title: '狀態', dataIndex: 'status', width: 110,
      render: (value: number, row) => (
        <Switch
          checked={value === STATUS_ACTIVE}
          checkedChildren="生效"
          unCheckedChildren="歸檔"
          disabled={!canEdit}
          onChange={() => handleToggleStatus(row)}
        />
      ),
    },
    { key: 'updatedBy', title: '最後更新人', dataIndex: 'updatedBy', width: 120 },
    { key: 'updatedAt', title: '更新時間', dataIndex: 'updatedAt', width: 170 },
    {
      key: 'action', title: t('common.action'), width: 130,
      render: (_, row) => (
        <>
          <Button type="link" size="small" onClick={() => navigate(`/doc-prd-library/detail?id=${row.id}`)}>{t('common.detail')}</Button>
          <Button type="link" size="small" disabled={!canEdit} onClick={() => navigate(`/doc-prd-library/edit?id=${row.id}`)}>{t('common.edit')}</Button>
        </>
      ),
    },
  ], [t, navigate, canEdit]) // eslint-disable-line react-hooks/exhaustive-deps

  const columnMeta = useMemo(() => [
    { key: 'title', title: '文檔標題' },
    { key: 'adType', title: '廣告類型' },
    { key: 'channels', title: '業務頻道' },
    { key: 'version', title: '當前版本' },
    { key: 'sync', title: '同步狀態' },
    { key: 'status', title: '狀態' },
    { key: 'updatedBy', title: '最後更新人' },
    { key: 'updatedAt', title: '更新時間' },
    { key: 'action', title: t('common.action') },
  ], [t])

  const { applyConfig, configComponent } = useColumnConfig('doc-prd-library', columnMeta, [
    { key: 'title', visible: true, locked: 'head' as const },
    { key: 'action', visible: true, locked: 'tail' as const },
  ])

  return (
    <div className="content-area">
      <Alert type="info" showIcon style={{ marginBottom: 16 }}
        message="需求文檔庫"
        description="廣告推薦系統一廣告一份 PRD：流程、邏輯、規則與字段說明，附界面截圖與菜單功能對照。規則配置變更後先檢測、再確認同步，手動編輯內容不會被靜默覆蓋；每次保存生成版本快照與變更記錄。" />
      {failed && (
        <Alert type="error" showIcon style={{ marginBottom: 16 }} message={failed}
          action={<Button size="small" onClick={() => void load()}>重新加載</Button>} />
      )}

      <div className="search-section">
        <Form form={form} layout="inline" initialValues={{ status: STATUS_ACTIVE }}>
          <Form.Item label="文檔標題" name="title">
            <Input allowClear style={{ width: '100%' }} placeholder="標題 / 廣告名稱 / 編號" onPressEnter={handleSearch} />
          </Form.Item>
          <Form.Item label="廣告類型" name="adType">
            <Select allowClear showSearch optionFilterProp="label" style={{ width: '100%' }} placeholder={t('common.all')}
              options={ALGORITHM_TYPE_OPTIONS.map(o => ({ value: o.value, label: t(o.labelKey) }))} />
          </Form.Item>
          <Form.Item label="同步狀態" name="syncStatus">
            <Select allowClear style={{ width: '100%' }} placeholder={t('common.all')}
              options={[{ value: 0, label: '已同步' }, { value: 1, label: '待同步' }]} />
          </Form.Item>
          <Form.Item label="狀態" name="status">
            <Select allowClear style={{ width: '100%' }} placeholder={t('common.all')}
              options={[{ value: STATUS_ACTIVE, label: '生效' }, { value: STATUS_ARCHIVED, label: '已歸檔' }]} />
          </Form.Item>
          <Form.Item label="更新時間" name="updatedRange">
            <RangePicker style={{ width: '100%' }} allowClear />
          </Form.Item>
          <Form.Item>
            <div className="search-actions">
              <Button type="primary" icon={<SearchOutlined />} onClick={handleSearch}>{t('common.search')}</Button>
              <Button icon={<ReloadOutlined />} onClick={handleReset}>{t('common.reset')}</Button>
            </div>
          </Form.Item>
        </Form>
      </div>

      {/* 统计卡片必须在搜索区下方、操作区上方（§E.8），口径随筛选 */}
      <div style={{ marginBottom: 16 }}>
        <StatCards
          animationKey={statsKey}
          columns={4}
          items={[
            { key: 'total', icon: <FileTextOutlined />, value: stats.total, label: '文檔總數', color: 'info', title: '查看當前篩選下全部文檔', onClick: () => drill({ status: undefined, syncStatus: undefined }) },
            { key: 'pending', icon: <SyncOutlined />, value: stats.pending, label: '待同步', color: 'brand', title: '只看規則有變更待同步的文檔', onClick: () => drill({ syncStatus: 1, status: undefined }) },
            { key: 'month', icon: <HistoryOutlined />, value: stats.month, label: '本月更新', color: 'success', title: '只看本月更新的文檔', onClick: () => drill({ updatedRange: [dayjs().startOf('month'), dayjs()], status: undefined }) },
            { key: 'archived', icon: <FileTextOutlined />, value: stats.archived, label: '已歸檔', color: 'system', title: '只看已歸檔文檔', onClick: () => drill({ status: STATUS_ARCHIVED }) },
          ]}
        />
      </div>

      <div className="action-section">
        <div className="action-section-left">
          <Button type="primary" icon={<ThunderboltOutlined />} loading={busy === 'generate'} disabled={!canEdit} onClick={handleGenerate}>
            一鍵生成
          </Button>
          <Button icon={<SyncOutlined />} loading={busy === 'detect'} disabled={!canEdit} onClick={handleDetect}>
            檢測規則變更
          </Button>
          <Button className="btn-export" icon={<ExportOutlined />} onClick={handleExport}>
            {t('common.export')}
          </Button>
        </div>
        <div className="action-section-right">{configComponent}</div>
      </div>

      <Table rowKey="id" size="middle" dataSource={rows} loading={loading} columns={applyConfig(columns)}
        scroll={{ x: 1400 }}
        pagination={{
          current: page, pageSize: size, total, showSizeChanger: true, showQuickJumper: true,
          pageSizeOptions: ['10', '20', '50', '100'],
          showTotal: count => t('common.total', { count }),
          onChange: (nextPage, nextSize) => {
            const targetPage = nextSize !== size ? 1 : nextPage
            setPage(targetPage)
            setSize(nextSize)
            void load(targetPage, nextSize)
          },
        }}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暫無符合條件的文檔" /> }} />
    </div>
  )
}