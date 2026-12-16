/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 商家授權中心 — 权限管理系统（商家侧）
 * <p>界面与平台侧「授權中心 · 授權配置工作台」保持同一套结构（目标条 → 左系统列表 → 菜单勾选树 →
 * 右列功能操作面板 → 底部保存/重置），避免同一功能出现两套风格。
 * <p>与「商家角色管理」分开是刻意的：旧版把角色基本信息与授权揉在同一个表单、同一个菜单锚点上，
 * 结果只能改名字的运营也顺手改掉了权限面。
 * <p>可授范围由后端白名单决定（当前仅店鋪經營），前端这份选项表与
 * {@code RoleScopes.MERCHANT_GRANTABLE_SYSTEMS} 同口径；越界菜单即使被提交，
 * 服务端也会 422 拒绝——前端列表只是可见性，不是安全边界。
 * <p>系统准入刻意不给开关：后端按「本次实际授到的菜单」反推准入（只补不删），
 * 放一个撤不掉的开关会让人以为能关掉准入。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Checkbox, Empty, Modal, Select, Spin, Tag, Tree, message } from 'antd'
import type { DataNode } from 'antd/es/tree'
import {
  ArrowLeftOutlined, InfoCircleOutlined, ReloadOutlined, SafetyCertificateOutlined, SaveOutlined,
} from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import HelpPopover from '@/components/HelpPopover'
import {
  AUTH_OPTION_GROUPS, MERCHANT_AUTH_SYSTEM_LABEL_KEY, MERCHANT_ROLE_STATUS,
  fetchMerchantRoleGrants, fetchMerchantRoleOptions, saveMerchantRoleGrants,
} from '@/api/merchantRole'
import type { MerchantRoleGrant, MerchantRoleItem } from '@/api/merchantRole'
// 与平台侧授权中心共用同一份工作台样式类（authz-*），保证两处观感一致
import '../Permission/AuthorizationCenter/index.css'

/** 动作键 → 界面文案键（与 sys_menu.actions 的取值一一对应，缺项时原样显示键名） */
const ACTION_LABEL_KEY: Record<string, string> = {
  view: 'actionView',
  create: 'actionCreate',
  edit: 'actionEdit',
  delete: 'actionDelete',
  export: 'actionExport',
  shelf: 'actionShelf',
  disable: 'actionDisable',
}

/** 授权快照归一化（键排序），用于 dirty 判定 */
function stableStringify(map: Record<string, string[]>): string {
  return JSON.stringify(Object.keys(map).sort().map(key => [key, [...map[key]].sort()]))
}

/** 深拷贝一份授权快照，避免初始值与编辑态共用同一个数组引用 */
function cloneActions(map: Record<string, string[]>): Record<string, string[]> {
  return Object.fromEntries(Object.entries(map).map(([key, actions]) => [key, [...actions]]))
}

export default function MerchantAuthCenter() {
  const { t } = useTranslation('merchantGroup')
  const navigate = useNavigate()
  const [roles, setRoles] = useState<MerchantRoleItem[]>([])
  const [roleId, setRoleId] = useState<number | null>(null)
  const [activeSystem, setActiveSystem] = useState<string | null>(AUTH_OPTION_GROUPS[0]?.system ?? null)
  /** menuKey → 已选动作；未勾选菜单不出现在这里 */
  const [actionsByMenu, setActionsByMenu] = useState<Record<string, string[]>>({})
  /** 服务端快照（dirty 判定基准） */
  const [initialActionsByMenu, setInitialActionsByMenu] = useState<Record<string, string[]>>({})
  const [selectedMenuKey, setSelectedMenuKey] = useState<string | null>(null)
  const [loadingRoles, setLoadingRoles] = useState(true)
  const [loadingGrants, setLoadingGrants] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let cancelled = false
    void fetchMerchantRoleOptions()
      .then(list => { if (!cancelled) setRoles(list) })
      .catch(() => { if (!cancelled) message.error(t('common:queryFailed')) })
      .finally(() => { if (!cancelled) setLoadingRoles(false) })
    return () => { cancelled = true }
  }, [t])

  /** 载入序号：快速切换角色时丢弃过期响应，避免把 A 的授权显示到 B 上 */
  const loadSeqRef = useRef(0)

  /**
   * 拉取某角色的现有授权。
   * <p>换角色必须重拉：不缓存上一个角色的勾选，否则容易把 A 的授权存到 B 上；
   * 保存后也重拉一次，让界面显示的是库里实际存下的结果而不是本地乐观状态。
   */
  const loadGrants = useCallback(async (id: number) => {
    const seq = ++loadSeqRef.current
    setLoadingGrants(true)
    try {
      const record = await fetchMerchantRoleGrants(id)
      if (seq !== loadSeqRef.current) return
      const next: Record<string, string[]> = {}
      record.authMenus?.forEach(menu => { next[menu.menuKey] = [...(menu.actions ?? ['view'])] })
      setActionsByMenu(next)
      setInitialActionsByMenu(cloneActions(next))
      setSelectedMenuKey(null)
    } catch {
      if (seq !== loadSeqRef.current) return
      message.error(t('common:queryFailed'))
    } finally {
      if (seq === loadSeqRef.current) setLoadingGrants(false)
    }
  }, [t])

  useEffect(() => {
    if (roleId == null) {
      setActionsByMenu({})
      setInitialActionsByMenu({})
      setSelectedMenuKey(null)
      return
    }
    void loadGrants(roleId)
  }, [roleId, loadGrants])

  /** 当前系统分组与可见菜单集合 */
  const activeGroup = useMemo(
    () => AUTH_OPTION_GROUPS.find(group => group.system === activeSystem) ?? null,
    [activeSystem],
  )
  const visibleKeys = useMemo(
    () => new Set(activeGroup?.options.map(option => option.value) ?? []),
    [activeGroup],
  )

  /** 各系统的已授数量与 dirty 标记（左侧列表用） */
  const systemStats = useMemo(() => AUTH_OPTION_GROUPS.map(group => {
    const keys = group.options.map(option => option.value)
    const pick = (source: Record<string, string[]>) =>
      Object.fromEntries(keys.filter(key => source[key]).map(key => [key, source[key]]))
    return {
      system: group.system,
      grantedCount: keys.filter(key => (actionsByMenu[key]?.length ?? 0) > 0).length,
      dirty: stableStringify(pick(actionsByMenu)) !== stableStringify(pick(initialActionsByMenu)),
    }
  }), [actionsByMenu, initialActionsByMenu])

  const dirtySystemCount = systemStats.filter(item => item.dirty).length
  const grantedTotal = useMemo(
    () => Object.values(actionsByMenu).filter(actions => actions.length > 0).length,
    [actionsByMenu],
  )

  /**
   * 勾选变更（checkStrictly）：新增节点默认授予 view（已有授权则保留动作配置）；
   * 取消勾选即撤销该菜单授权。不做父→子级联，避免「给分组授予入口」被放大成全子菜单越权。
   */
  const handleTreeCheck = (checked: string[]) => {
    const checkedSet = new Set(checked)
    setActionsByMenu(prev => {
      const next = { ...prev }
      for (const key of Object.keys(next)) {
        if (visibleKeys.has(key) && !checkedSet.has(key)) delete next[key]
      }
      for (const key of checked) {
        if (!(key in next)) next[key] = ['view']
      }
      return next
    })
  }

  /** 菜单动作 toggle；勾选动作隐含 view，取消 view 即撤销该菜单授权 */
  const toggleAction = (menuKey: string, action: string, checked: boolean) => {
    setActionsByMenu(prev => {
      const current = new Set(prev[menuKey] ?? [])
      if (checked) {
        current.add(action)
        current.add('view')
      } else {
        current.delete(action)
        if (action === 'view') current.clear()
      }
      const next = { ...prev }
      if (current.size === 0) delete next[menuKey]
      else next[menuKey] = Array.from(current)
      return next
    })
  }

  /** 一键勾选/取消当前菜单的全部功能动作 */
  const setAllActions = (menuKey: string, available: string[], checked: boolean) => {
    setActionsByMenu(prev => {
      const next = { ...prev }
      if (checked) next[menuKey] = Array.from(new Set(['view', ...available]))
      else delete next[menuKey]
      return next
    })
  }

  /** 快捷操作：勾选本系统全部菜单（新授予默认 view，已授权保留动作） */
  const applySelectAllMenus = () => {
    setActionsByMenu(prev => {
      const next = { ...prev }
      for (const key of visibleKeys) {
        if (!(key in next)) next[key] = ['view']
      }
      return next
    })
  }

  /** 快捷操作：为本系统全部可见菜单授予其可用功能 */
  const applyGrantAllActions = () => {
    setActionsByMenu(prev => {
      const next = { ...prev }
      activeGroup?.options.forEach(option => {
        next[option.value] = Array.from(new Set(['view', ...option.actions]))
      })
      return next
    })
  }

  /** 快捷操作：清空本系统全部菜单授权 */
  const applyClearSystem = () => {
    setActionsByMenu(prev => {
      const next = { ...prev }
      for (const key of visibleKeys) delete next[key]
      return next
    })
    setSelectedMenuKey(null)
  }

  /** 批量授权确认：两个入口作用范围相同、只差授予深度，确认框必须把深度写明 */
  const confirmBatch = (mode: 'view' | 'full') => {
    if (!activeGroup || visibleKeys.size === 0) return
    const isFull = mode === 'full'
    Modal.confirm({
      className: 'custom-confirm-modal',
      width: 520,
      icon: <span className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></span>,
      title: isFull
        ? t('authCenterGrantAllTitle')
        : t('authCenterViewOnlyTitle'),
      content: (
        <div className="confirm-info-card">
          <div className="confirm-info-row">
            <span className="authz-confirm-label">{t('authCenterConfirmMenus')}</span>
            <span className="authz-confirm-value">{visibleKeys.size}</span>
          </div>
          <div className="confirm-info-row">
            <span className="authz-confirm-label">{t('authCenterConfirmScope')}</span>
            <span className="authz-confirm-depth">
              <strong className={isFull ? 'authz-depth-full' : 'authz-depth-safe'}>
                {isFull
                  ? t('authCenterConfirmScopeFull')
                  : t('authCenterConfirmScopeView')}
              </strong>
              <span className="authz-depth-detail">
                {isFull
                  ? t('authCenterConfirmScopeFullDetail')
                  : t('authCenterConfirmScopeViewDetail')}
              </span>
            </span>
          </div>
        </div>
      ),
      okText: isFull ? t('authCenterConfirmGrant') : t('authCenterConfirmCheck'),
      cancelText: t('common:cancel'),
      onOk: () => {
        if (isFull) applyGrantAllActions()
        else applySelectAllMenus()
        message.info(isFull
          ? t('authCenterGrantAllDone')
          : t('authCenterViewOnlyDone'))
      },
    })
  }

  const persistGrants = async (grants: MerchantRoleGrant[]) => {
    if (roleId == null) return
    setSaving(true)
    try {
      await saveMerchantRoleGrants(roleId, grants)
      message.success(t('authCenterSaved'))
      await loadGrants(roleId)
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('common:operationFailed'))
    } finally {
      setSaving(false)
    }
  }

  const handleSave = () => {
    if (roleId == null) {
      message.warning(t('authCenterRoleRequired'))
      return
    }
    const grants: MerchantRoleGrant[] = Object.entries(actionsByMenu)
      .filter(([, actions]) => actions.length > 0)
      .map(([menuKey, actions]) => ({ menuKey, actions }))
    // 清空授权是合法但不可逆的（原有明细只留在审计日志里），走带图标的二次确认
    if (grants.length === 0) {
      Modal.confirm({
        className: 'custom-confirm-modal',
        icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
        title: t('authCenterClearTitle'),
        content: t('authCenterClearConfirm'),
        okText: t('common:confirm'),
        cancelText: t('common:cancel'),
        okButtonProps: { danger: true },
        onOk: () => persistGrants(grants),
      })
      return
    }
    void persistGrants(grants)
  }

  const treeData = useMemo((): DataNode[] => (activeGroup?.options ?? []).map(option => ({
    key: option.value,
    title: option.labelKey ? t(option.labelKey) : option.name,
  })), [activeGroup, t])

  const checkedKeys = useMemo(
    () => Object.keys(actionsByMenu).filter(key => visibleKeys.has(key)),
    [actionsByMenu, visibleKeys],
  )

  const selectedOption = activeGroup?.options.find(option => option.value === selectedMenuKey)
  const selectedActions = selectedMenuKey ? actionsByMenu[selectedMenuKey] ?? null : null
  const selectedAvailable = selectedOption?.actions ?? []
  const selectedActionKeys = new Set(selectedActions ?? [])
  const allActionsChecked = selectedAvailable.length > 0
    && selectedAvailable.every(action => selectedActionKeys.has(action))
  const someActionsChecked = selectedAvailable.some(action => selectedActionKeys.has(action))

  return (
    <div className="authz-center-page">
      {/* 页面头部：与平台侧授权中心同一结构（顶条 + 返回 + 标题 + 副标题） */}
      <div style={{
        position: 'relative', background: 'var(--surface-2)', marginBottom: 16,
        borderRadius: 12, boxShadow: 'var(--shadow-card-soft)', overflow: 'hidden',
        border: '1px solid var(--border-3)',
      }}
      >
        <div style={{
          height: 3,
          background: 'linear-gradient(90deg, var(--brand), var(--brand-soft), var(--brand))',
          backgroundSize: '200% 100%', animation: 'headerGradientShift 4s ease infinite',
        }}
        />
        <div style={{ padding: '16px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <Button
              type="primary"
              icon={<ArrowLeftOutlined />}
              onClick={() => navigate(-1)}
              style={{
                backgroundColor: 'var(--brand)', borderColor: 'var(--brand)',
                borderRadius: 8, height: 36, padding: '0 16px',
                display: 'flex', alignItems: 'center', gap: 6,
                boxShadow: 'var(--shadow-card-soft)',
                transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
              }}
            >
              {t('common:back')}
            </Button>
            <div style={{ width: 1, height: 20, background: 'var(--border-3)' }} />
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--text-1)' }}>
              {t('authCenterTitle')}
            </h2>
            <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{t('authCenterHint')}</span>
          </div>
        </div>
      </div>

      <div className="content-area">
        {/* 授权目标 */}
        <div className="authz-target-bar">
          <div className="authz-target-row">
            <span className="authz-field">
              <span className="authz-field-label">{t('authCenterPickRole')}</span>
              <Select
                style={{ minWidth: 280 }}
                loading={loadingRoles}
                value={roleId ?? undefined}
                onChange={value => setRoleId(value ?? null)}
                showSearch
                optionFilterProp="label"
                placeholder={t('authCenterRolePlaceholder')}
                options={roles.map(role => ({
                  value: role.id,
                  label: `${role.name}${role.status === MERCHANT_ROLE_STATUS.ENABLED ? '' : ` · ${t('statusDisabled')}`}`,
                }))}
              />
              <span className="authz-field-spacer" aria-hidden />
            </span>
            <Tag color="blue">{t('authCenterRoleTag')}</Tag>
            <Button
              icon={<ReloadOutlined />}
              disabled={roleId == null}
              onClick={() => roleId != null && void loadGrants(roleId)}
            >
              {t('common:reset')}
            </Button>
          </div>
          <div className="authz-target-hint">
            {t('authCenterTargetHint')}
            {dirtySystemCount > 0 ? (
              <Tag color="orange" style={{ marginLeft: 8 }}>
                {t('authCenterDirtyCount', { count: dirtySystemCount })}
              </Tag>
            ) : null}
          </div>
        </div>

        {/* 系统列表 + 授权工作台 */}
        {roleId == null ? (
          <Alert type="info" showIcon message={t('authCenterRoleRequired')} />
        ) : (
          <Spin spinning={loadingGrants}>
            <div className="authz-workbench">
              {/* 左：系统列表 */}
              <div className="authz-sys-panel">
                <div className="authz-sys-panel-title">{t('authCenterSystemsSection')}</div>
                <div className="authz-sys-list">
                  {AUTH_OPTION_GROUPS.map(group => {
                    const stat = systemStats.find(item => item.system === group.system)
                    const isActive = group.system === activeSystem
                    return (
                      <div
                        key={group.system}
                        className={`authz-sys-item${isActive ? ' authz-sys-item--active' : ''}`}
                        onClick={() => { setActiveSystem(group.system); setSelectedMenuKey(null) }}
                      >
                        <span
                          className={`authz-sys-access-dot${(stat?.grantedCount ?? 0) > 0 ? ' authz-sys-access-dot--on' : ''}`}
                          title={(stat?.grantedCount ?? 0) > 0
                            ? t('authCenterAccessOn')
                            : t('authCenterAccessOff')}
                        />
                        <span className="authz-sys-name">{t(MERCHANT_AUTH_SYSTEM_LABEL_KEY[group.system])}</span>
                        {(stat?.grantedCount ?? 0) > 0 ? (
                          <span className="authz-sys-count">{stat?.grantedCount}</span>
                        ) : null}
                        {stat?.dirty ? <span className="authz-sys-dirty-dot" /> : null}
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* 右：单系统授权工作台 */}
              <div className="authz-sys-detail">
                <div className="authz-detail-header">
                  <span className="authz-detail-title">
                    {activeSystem ? t(MERCHANT_AUTH_SYSTEM_LABEL_KEY[activeSystem as keyof typeof MERCHANT_AUTH_SYSTEM_LABEL_KEY]) : '-'}
                  </span>
                  <Tag color="green">{t('authCenterAccessAuto')}</Tag>
                  <span className="authz-quick-actions">
                    <span className="authz-batch-grant">
                      <span className="authz-batch-grant-label">
                        {t('authCenterBatchGrant')}
                        <HelpPopover
                          title={t('authCenterBatchGrantTipTitle')}
                          content={t('authCenterBatchGrantTip')}
                          ariaLabel={t('authCenterBatchGrantTipTitle')}
                          placement="bottomLeft"
                        >
                          <InfoCircleOutlined className="authz-batch-grant-info" />
                        </HelpPopover>
                      </span>
                      <Button size="small" onClick={() => confirmBatch('view')}>
                        {t('authCenterSelectAllView')}
                      </Button>
                      <Button
                        size="small"
                        type="primary"
                        icon={<SafetyCertificateOutlined />}
                        onClick={() => confirmBatch('full')}
                      >
                        {t('authCenterGrantAll')}
                      </Button>
                    </span>
                    <Button
                      size="small"
                      danger
                      disabled={checkedKeys.length === 0}
                      onClick={applyClearSystem}
                    >
                      {t('authCenterClearSystem')}
                    </Button>
                  </span>
                </div>

                <div className="authz-detail-body">
                  {/* 菜单勾选树 */}
                  <div className="authz-menu-tree">
                    {treeData.length === 0 ? (
                      <Empty
                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                        description={t('authCenterNoMenu')}
                      />
                    ) : (
                      <Tree
                        key={activeSystem ?? 'none'}
                        checkable
                        checkStrictly
                        selectable
                        defaultExpandAll
                        treeData={treeData}
                        checkedKeys={checkedKeys}
                        selectedKeys={selectedMenuKey ? [selectedMenuKey] : []}
                        onCheck={(keys) => {
                          const arr = Array.isArray(keys) ? keys : keys.checked
                          handleTreeCheck(arr as string[])
                        }}
                        onSelect={(keys) => setSelectedMenuKey(keys.length > 0 ? String(keys[0]) : null)}
                      />
                    )}
                  </div>

                  {/* 动作微调面板 */}
                  <div className="authz-action-panel">
                    <div className="authz-action-panel-title">{t('authCenterActionPanelTitle')}</div>
                    {!selectedOption ? (
                      <div className="authz-action-panel-tip">
                        {t('authCenterActionPanelHint')}
                      </div>
                    ) : selectedActions === null ? (
                      <>
                        <div className="authz-action-panel-menu">
                          {selectedOption.labelKey ? t(selectedOption.labelKey) : selectedOption.name}
                        </div>
                        <div className="authz-action-panel-tip">
                          {t('authCenterNotGranted')}
                        </div>
                        {selectedAvailable.length > 0 ? (
                          <Button
                            type="primary"
                            size="small"
                            onClick={() => setActionsByMenu(prev => ({
                              ...prev,
                              [selectedOption.value]: ['view'],
                            }))}
                          >
                            {t('authCenterGrantView')}
                          </Button>
                        ) : null}
                      </>
                    ) : (
                      <>
                        <div className="authz-action-panel-menu">
                          {selectedOption.labelKey ? t(selectedOption.labelKey) : selectedOption.name}
                        </div>
                        <div className="authz-action-list">
                          <Checkbox
                            className="authz-action-select-all"
                            checked={allActionsChecked}
                            indeterminate={someActionsChecked && !allActionsChecked}
                            disabled={selectedAvailable.length === 0}
                            onChange={event => setAllActions(selectedOption.value, selectedAvailable, event.target.checked)}
                          >
                            {t('authCenterSelectAllActions')}
                          </Checkbox>
                          <div className="authz-action-list-divider" />
                          {selectedAvailable.map(action => (
                            <Checkbox
                              key={action}
                              checked={selectedActions.includes(action)}
                              onChange={event => toggleAction(selectedOption.value, action, event.target.checked)}
                            >
                              {ACTION_LABEL_KEY[action] ? t(ACTION_LABEL_KEY[action]) : action}
                            </Checkbox>
                          ))}
                          <div className="authz-action-panel-tip" style={{ marginTop: 12 }}>
                            {t('authCenterViewRuleTip')}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </Spin>
        )}

        {/* 底部操作 */}
        {roleId != null ? (
          <div className="form-footer">
            <span style={{ fontSize: 12, color: 'var(--text-3)', marginRight: 'auto' }}>
              {t('authCenterGrantedCount', { count: grantedTotal })}
            </span>
            <Button onClick={() => roleId != null && void loadGrants(roleId)} disabled={saving}>
              {t('authCenterResetTarget')}
            </Button>
            <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={handleSave}>
              {t('common:save')}
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  )
}
