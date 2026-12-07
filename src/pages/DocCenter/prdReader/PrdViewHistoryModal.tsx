/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 需求文档库 · 版本浏览记录弹窗（只读明细）。
 *
 * 由阅读页标题旁的「N 次浏览」胶囊唤起：三列「姓名 / 工号 / 浏览时间」，
 * 按浏览时间倒序（最近在前），服务端分页。这是只读明细列表，不是提交类操作，
 * 故用声明式 <Modal> + <Table>，而非 Modal.confirm。
 *
 * <p>数据源由调用方注入 {@code loader}（阅读页传 api.fetchVersionViews）：后端为真源，
 * 断线/静态时 api 层退化为本浏览器流水。本组件不内置任何演示数据，空列表就是诚实的空态。</p>
 */
import { useEffect, useState } from 'react'
import { Empty, Modal, Table, Tag } from 'antd'
import { UserOutlined } from '@ant-design/icons'
import type { ColumnsType } from 'antd/es/table'

/** 单条浏览记录：姓名 / 工号 / 浏览时间（后端 yyyy-MM-dd HH:mm:ss，精确到秒）。 */
export interface PrdViewRecord {
  name: string
  empId: string
  viewedAt: string
}

export interface PrdViewPage {
  total: number
  records: PrdViewRecord[]
}

/** 分页取数器：第一阶段用内置演示数据，第二阶段替换为 api.fetchVersionViews。 */
export type PrdViewLoader = (page: number, pageSize: number) => Promise<PrdViewPage>

interface PrdViewHistoryModalProps {
  open: boolean
  /** 弹窗副标题，展示「产品线 · 版本号」便于确认看的是哪份文档 */
  versionLabel: string
  /** 累计浏览次数（标题旁胶囊同源，弹窗顶部一并回显） */
  total: number
  onClose: () => void
  /** 分页取数器（由阅读页注入 api.fetchVersionViews，闭包绑定当前版本 key） */
  loader: PrdViewLoader
}

export default function PrdViewHistoryModal({
  open, versionLabel, total, onClose, loader,
}: PrdViewHistoryModalProps) {
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [loading, setLoading] = useState(false)
  const [records, setRecords] = useState<PrdViewRecord[]>([])
  const [dataTotal, setDataTotal] = useState(total)

  // 重新打开回到第一页，避免停留在上次浏览的页码
  useEffect(() => { if (open) setPage(1) }, [open])

  useEffect(() => {
    if (!open) return
    let alive = true
    setLoading(true)
    Promise.resolve(loader(page, pageSize))
      .then(res => { if (alive) { setRecords(res.records); setDataTotal(res.total) } })
      .catch(() => { if (alive) { setRecords([]); setDataTotal(0) } })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [open, page, pageSize, loader])

  const columns: ColumnsType<PrdViewRecord> = [
    {
      title: '序號',
      key: 'rank',
      width: 64,
      align: 'center',
      render: (_v, _r, idx) => <span className="prdr-view-table__rank">{(page - 1) * pageSize + idx + 1}</span>,
    },
    {
      title: '姓名',
      dataIndex: 'name',
      key: 'name',
      render: (name: string) => (
        <span className="prdr-view-table__name">
          <UserOutlined className="prdr-view-table__avatar" />{name}
        </span>
      ),
    },
    {
      title: '工號',
      dataIndex: 'empId',
      key: 'empId',
      width: 140,
      render: (empId: string) => <Tag className="prdr-view-table__emp">{empId}</Tag>,
    },
    {
      title: '瀏覽時間',
      dataIndex: 'viewedAt',
      key: 'viewedAt',
      width: 200,
      render: (viewedAt: string) => <span className="prdr-view-table__time">{viewedAt}</span>,
    },
  ]

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      width={720}
      destroyOnClose
      title={<span className="prdr-view-modal__title">瀏覽記錄</span>}
      className="prdr-view-modal"
    >
      <div className="prdr-view-modal__head">
        <span className="prdr-view-modal__summary">
          {versionLabel} · 累計 <b>{total.toLocaleString('zh-Hant')}</b> 次瀏覽
        </span>
        <span className="prdr-view-modal__order">按瀏覽時間倒序</span>
      </div>
      <Table<PrdViewRecord>
        className="prdr-view-table"
        rowKey={(r, idx) => `${r.empId}-${r.viewedAt}-${idx}`}
        size="small"
        loading={loading}
        columns={columns}
        dataSource={records}
        scroll={{ y: 360 }}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暫無瀏覽記錄" /> }}
        pagination={{
          current: page,
          pageSize,
          total: dataTotal,
          showSizeChanger: true,
          showQuickJumper: true,
          pageSizeOptions: ['10', '20', '50', '100'],
          showTotal: (tt) => `共 ${tt} 條瀏覽記錄`,
          onChange: (next, nextSize) => {
            setPage(nextSize !== pageSize ? 1 : next)
            setPageSize(nextSize || 10)
          },
        }}
      />
    </Modal>
  )
}
