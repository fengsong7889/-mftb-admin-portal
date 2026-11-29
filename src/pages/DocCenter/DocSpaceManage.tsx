/**
 * 空間管理（doc-space 菜單）：知識空間維護 + 騰訊文檔目錄同步與配額查看
 * + 需求文檔庫分類（書架頁簽）字典維護。
 *
 * 口徑：空間是文檔的知識域分組（需求/人事/行政/制度/培訓…）；
 * 刪除僅影響本系統索引，不觸碰騰訊文檔側正文。
 * 需求文檔庫分類與知識空間同屬「文檔中心基礎字典」，集中在此維護：
 * 書架頁簽、產品線歸類、封面標籤共用同一字典；刪除前校驗產品線占用。
 * （分類字典真源已落库：`doc_prd_category` 表，经 `/api/doc/v3/prd/categories` 读写；
 *   后端不可达时才回落前端 localStorage 覆盖层。）
 */
import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Button, Input, Modal, Space, Table, Tabs, message } from 'antd'
import type { TableColumnsType } from 'antd'
import { DeleteOutlined, EditOutlined, PlusOutlined, SyncOutlined, DashboardOutlined } from '@ant-design/icons'
import {
  fetchDocSpaces, deleteSpace, syncTencentDocs, fetchTencentQuota,
  type DocSpace,
} from '@/api/docCenter'
import {
  type PrdCategory,
} from './prdReader/data'
import { createCategory, deleteCategory, updateCategory } from './prdReader/api'
import { hydratePrdBook, usePrdBook } from './prdReader/book'
import { useAuth } from '@/contexts/AuthContext'
import '@/styles/components.css'

export default function DocSpaceManage() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const { hasPermission } = useAuth()
  const canEdit = hasPermission('doc-space:edit')
  const canEditPrd = hasPermission('doc-prd-library:edit')
  const [rows, setRows] = useState<DocSpace[]>([])
  const [loading, setLoading] = useState(false)
  const [syncing, setSyncing] = useState(false)

  /* ── 需求文档库分类字典（与书架同一后端字典）── */
  const book = usePrdBook()
  useEffect(() => { void hydratePrdBook() }, [])
  const cats = book.categories
  const [catModal, setCatModal] = useState<{ open: boolean; key: string | null; name: string }>({ open: false, key: null, name: '' })
  const products = book.products
  const countByCat = useCallback(
    (key: string) => products.filter(p => p.category === key).length,
    [products],
  )
  const reloadCats = () => hydratePrdBook(true)

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      setRows(await fetchDocSpaces())
    } catch (e: unknown) {
      message.error(e instanceof Error ? e.message : t('doc.queryFailed'))
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const handleDelete = (r: DocSpace) => {
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      title: t('doc.deleteSpaceTitle', { name: r.name }),
      content: t('doc.deleteSpaceContent'),
      okText: t('doc.del'),
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deleteSpace(r.id)
          message.success(t('doc.deleted'))
          void loadData()
        } catch (e: unknown) {
          message.error(e instanceof Error ? e.message : t('doc.deleteFailed'))
        }
      },
    })
  }

  /** 手動同步騰訊文檔目錄：個人開發者 2000 次/天配額，入口保持手動，定時化在 P1 */
  const handleSync = async () => {
    setSyncing(true)
    try {
      const r = await syncTencentDocs()
      message.success(t('doc.syncDone', { created: r.created, updated: r.updated, skipped: r.skipped }))
      void loadData()
    } catch (e: unknown) {
      message.error(e instanceof Error ? e.message : t('doc.syncFailed'))
    } finally {
      setSyncing(false)
    }
  }

  const handleQuota = async () => {
    try {
      const q = await fetchTencentQuota()
      Modal.info({
        title: t('doc.quotaTitle'),
        width: 560,
        content: <pre style={{ maxHeight: 320, overflow: 'auto', margin: 0 }}>{JSON.stringify(q, null, 2)}</pre>,
      })
    } catch (e: unknown) {
      message.error(e instanceof Error ? e.message : t('doc.quotaFailed'))
    }
  }

  /* ── 分类新增 / 改名 / 删除 ── */
  const openCatModal = (cat: PrdCategory | null) => {
    setCatModal({ open: true, key: cat?.key ?? null, name: cat?.name ?? '' })
  }
  const submitCatModal = async () => {
    const name = catModal.name.trim()
    if (!name) {
      message.warning('請填寫分類名稱')
      return
    }
    try {
      if (catModal.key) await updateCategory(catModal.key, name)
      else await createCategory(name)
    } catch (err) {
      // 409 重名由后端判定，直接把它的文案给用户，不要吞成「名称无效」
      message.error(err instanceof Error && err.message ? err.message : '分類保存失敗')
      return
    }
    setCatModal({ open: false, key: null, name: '' })
    await reloadCats()
    message.success(catModal.key ? '分類已更新' : `分類「${name}」已新增`)
  }
  const handleDeleteCat = (cat: PrdCategory) => {
    const used = countByCat(cat.key)
    if (used > 0) {
      message.warning(`「${cat.name}」下仍有 ${used} 條產品線，請先到書架改歸其他分類`)
      return
    }
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
      title: `確認刪除分類「${cat.name}」？`,
      content: '僅刪除書架頁簽本身；當前無產品線歸於該分類，刪除後不可恢復。',
      okText: '刪除',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deleteCategory(cat.key)
        } catch (err) {
          // 后端占用校验与本地计数可能因并发不一致，以服务端结果为准
          message.error(err instanceof Error && err.message ? err.message : '刪除失敗')
          return
        }
        await reloadCats()
        message.success(`分類「${cat.name}」已刪除`)
      },
    })
  }

  const columns: TableColumnsType<DocSpace> = [
    { title: t('doc.colIcon'), dataIndex: 'icon', key: 'icon', width: 70, align: 'center' },
    { title: t('doc.colName'), dataIndex: 'name', key: 'name', width: 200 },
    { title: t('doc.colSort'), dataIndex: 'sort', key: 'sort', width: 80, align: 'right' },
    { title: t('doc.colDesc'), dataIndex: 'description', key: 'description', ellipsis: true, render: (v?: string) => v || '-' },
    {
      title: t('doc.colAction'), key: 'action', width: 130,
      render: (_, r) => canEdit ? (
        <Space size={0}>
          <Button type="link" size="small" onClick={() => navigate(`/doc-space/form?id=${r.id}`)}>{t('doc.edit')}</Button>
          <Button type="link" size="small" danger onClick={() => handleDelete(r)}>{t('doc.del')}</Button>
        </Space>
      ) : '-',
    },
  ]

  const catColumns: TableColumnsType<PrdCategory> = [
    { title: '分類名稱（書架頁簽）', dataIndex: 'name', key: 'name', width: 240 },
    {
      title: '歸入產品線', key: 'count', width: 120, align: 'right',
      render: (_, r) => <span style={{ color: 'var(--text-2)' }}>{countByCat(r.key)} 條</span>,
    },
    {
      title: '鍵', dataIndex: 'key', key: 'key', width: 140,
      render: (v: string) => <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{v}</span>,
    },
    {
      title: t('doc.colAction'), key: 'action', width: 130,
      render: (_, r) => canEditPrd ? (
        <Space size={0}>
          <Button type="link" size="small" icon={<EditOutlined />} onClick={() => openCatModal(r)}>編輯</Button>
          <Button type="link" size="small" danger icon={<DeleteOutlined />} onClick={() => handleDeleteCat(r)}>刪除</Button>
        </Space>
      ) : '-',
    },
  ]

  return (
    <div className="content-area" style={{ padding: '20px 24px' }}>
      <Tabs
        defaultActiveKey="space"
        items={[
          {
            key: 'space',
            label: '知識空間',
            children: (
              <>
                <div className="action-section">
                  <div className="action-section-left">
                    <Space>
                      {canEdit && (
                        <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('/doc-space/form')}>{t('doc.newSpace')}</Button>
                      )}
                      {canEdit && (
                        <Button icon={<SyncOutlined spin={syncing} />} loading={syncing} onClick={handleSync}>{t('doc.syncTencent')}</Button>
                      )}
                      <Button icon={<DashboardOutlined />} onClick={handleQuota}>{t('doc.quotaBtn')}</Button>
                    </Space>
                  </div>
                  <div className="action-section-right">
                    <span style={{ fontSize: 12, color: 'var(--text-3)' }}>
                      {t('doc.syncHint')}
                    </span>
                  </div>
                </div>

                <Table<DocSpace>
                  rowKey="id"
                  columns={columns}
                  dataSource={rows}
                  loading={loading}
                  pagination={false}
                  size="middle"
                />
              </>
            ),
          },
          {
            key: 'prd-cat',
            label: '需求文檔庫分類',
            children: (
              <>
                <div className="action-section">
                  <div className="action-section-left">
                    {canEditPrd && (
                      <Button type="primary" icon={<PlusOutlined />} onClick={() => openCatModal(null)}>新增分類</Button>
                    )}
                  </div>
                  <div className="action-section-right">
                    <span style={{ fontSize: 12, color: 'var(--text-3)' }}>
                      書架頁簽與產品線歸類共用此字典；刪除前須先遷移占用的產品線
                    </span>
                  </div>
                </div>

                <Table<PrdCategory>
                  rowKey="key"
                  columns={catColumns}
                  dataSource={cats}
                  pagination={false}
                  size="middle"
                />
              </>
            ),
          },
        ]}
      />

      {/* 分类新增 / 改名共用弹窗 */}
      <Modal
        title={catModal.key ? '編輯分類' : '新增分類'}
        open={catModal.open}
        onCancel={() => setCatModal({ open: false, key: null, name: '' })}
        onOk={submitCatModal}
        okText="保存"
        cancelText="取消"
        width={420}
        destroyOnHidden
      >
        <div style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 8 }}>
          分類名稱（即需求文檔庫書架的頁簽名稱）
        </div>
        <Input
          autoFocus maxLength={12} placeholder="如：AI 需求"
          value={catModal.name}
          onChange={e => setCatModal(m => ({ ...m, name: e.target.value }))}
          onPressEnter={submitCatModal}
        />
      </Modal>
    </div>
  )
}
