/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 商家授權中心 — 权限管理系统（商家侧）
 * <p>只做一件事：给一个集團側角色配置「能进哪些系统、看哪些菜单、用到哪些动作」。
 * 与「商家角色管理」分开是刻意的：旧版把角色基本信息与授权揉在同一个表单、同一个菜单锚点上，
 * 结果只能改名字的运营也顺手改掉了权限面。
 * <p>可授范围由后端白名单决定（外賣到家 / 團購到店 / 超市百貨 / 店鋪經營），
 * 前端这份选项表与 {@code RoleScopes.MERCHANT_GRANTABLE_SYSTEMS} 同口径；越界菜单即使被提交，
 * 服务端也会 422 拒绝——前端列表只是可见性，不是安全边界。
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, Checkbox, Modal, Select, Space, Spin, Tag, Typography, message } from 'antd'
import { SaveOutlined, ReloadOutlined, SafetyOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import {
  AUTH_OPTION_GROUPS, MERCHANT_AUTH_SYSTEM_LABEL_KEY, MERCHANT_ROLE_STATUS,
  fetchMerchantRoleGrants, fetchMerchantRoleOptions, saveMerchantRoleGrants,
} from '@/api/merchantRole'
import type { MerchantRoleGrant, MerchantRoleItem } from '@/api/merchantRole'

const { Text } = Typography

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

export default function MerchantAuthCenter() {
  const { t } = useTranslation('merchantGroup')
  const [roles, setRoles] = useState<MerchantRoleItem[]>([])
  const [roleId, setRoleId] = useState<number | undefined>()
  const [menuKeys, setMenuKeys] = useState<Set<string>>(new Set())
  /** menuKey → 已勾动作；未勾菜单不出现在这里 */
  const [actionMap, setActionMap] = useState<Map<string, string[]>>(new Map())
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

  /**
   * 拉取某角色的现有授权。
   * <p>换角色必须重拉：不缓存上一个角色的勾选，否则容易把 A 的授权存到 B 上；
   * 保存后也重拉一次，让界面显示的是库里实际存下的结果而不是本地乐观状态。
   */
  const loadGrants = useCallback((id: number) => {
    let cancelled = false
    setLoadingGrants(true)
    void fetchMerchantRoleGrants(id)
      .then(record => {
        if (cancelled) return
        const keys = new Set(record.authMenus.map(menu => menu.menuKey))
        const map = new Map<string, string[]>()
        record.authMenus.forEach(menu => map.set(menu.menuKey, menu.actions ?? ['view']))
        setMenuKeys(keys)
        setActionMap(map)
      })
      .catch(() => { if (!cancelled) message.error(t('common:queryFailed')) })
      .finally(() => { if (!cancelled) setLoadingGrants(false) })
    return () => { cancelled = true }
  }, [t])

  useEffect(() => {
    if (roleId == null) return
    return loadGrants(roleId)
  }, [roleId, loadGrants])

  const toggleMenu = (menuKey: string, checked: boolean) => {
    const nextKeys = new Set(menuKeys)
    const nextActions = new Map(actionMap)
    if (checked) {
      nextKeys.add(menuKey)
      // 默认给 view：只勾菜单不勾动作时后端也按 view 落库，界面先显式呈现这个结果
      if (!nextActions.has(menuKey)) nextActions.set(menuKey, ['view'])
    } else {
      nextKeys.delete(menuKey)
      nextActions.delete(menuKey)
    }
    setMenuKeys(nextKeys)
    setActionMap(nextActions)
  }

  const toggleAction = (menuKey: string, action: string, checked: boolean) => {
    const current = actionMap.get(menuKey) ?? []
    const next = checked ? [...new Set([...current, action])] : current.filter(item => item !== action)
    const map = new Map(actionMap)
    map.set(menuKey, next)
    setActionMap(map)
  }

  const grantedCount = useMemo(() => menuKeys.size, [menuKeys])

  const persistGrants = async (grants: MerchantRoleGrant[]) => {
    if (roleId == null) return
    setSaving(true)
    try {
      await saveMerchantRoleGrants(roleId, grants)
      message.success(t('authCenterSaved'))
      void loadGrants(roleId)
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
    const grants: MerchantRoleGrant[] = [...menuKeys].map(menuKey => ({
      menuKey,
      actions: actionMap.get(menuKey)?.length ? actionMap.get(menuKey)! : ['view'],
    }))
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

  return (
    <div className="content-area">
      <div style={{
        position: 'relative', background: 'var(--surface-2)', marginBottom: 16,
        borderRadius: 12, boxShadow: 'var(--shadow-card-soft)', border: '1px solid var(--card-outline)',
        padding: '16px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16,
      }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <SafetyOutlined style={{ fontSize: 20, color: 'var(--brand)' }} />
          <div>
            <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--text-1)' }}>{t('authCenterTitle')}</div>
            <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>{t('authCenterHint')}</div>
          </div>
        </div>
        <Space size={12}>
          <Text style={{ fontSize: 13 }}>{t('authCenterPickRole')}</Text>
          <Select
            style={{ width: 240 }}
            loading={loadingRoles}
            value={roleId}
            onChange={setRoleId}
            placeholder={t('authCenterRolePlaceholder')}
            options={roles.map(role => ({
              value: role.id,
              label: `${role.name}${role.status === MERCHANT_ROLE_STATUS.ENABLED ? '' : ` · ${t('statusDisabled')}`}`,
            }))}
          />
          <Button
            icon={<ReloadOutlined />}
            disabled={roleId == null}
            onClick={() => roleId != null && void loadGrants(roleId)}
          >
            {t('common:reset')}
          </Button>
        </Space>
      </div>

      {roleId == null
        ? (
          <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-3)', fontSize: 13 }}>
            {t('authCenterRoleRequired')}
          </div>
        )
        : (
          <Spin spinning={loadingGrants}>
            {AUTH_OPTION_GROUPS.map(group => (
              <div
                key={group.system}
                style={{
                  border: '1px solid var(--border-3)', borderRadius: 8, background: 'var(--surface-2)',
                  padding: '16px 20px', marginBottom: 16, boxShadow: 'var(--shadow-card-soft)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                  <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-1)' }}>
                    {t(MERCHANT_AUTH_SYSTEM_LABEL_KEY[group.system])}
                  </span>
                  <div style={{ flex: 1, height: 1, background: 'var(--border-3)', marginLeft: 4 }} />
                  <Text style={{ fontSize: 12, color: 'var(--text-3)' }}>
                    {t('authCenterGroupCount', {
                      granted: group.options.filter(option => menuKeys.has(option.value)).length,
                      total: group.options.length,
                    })}
                  </Text>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {group.options.map(option => {
                    const checked = menuKeys.has(option.value)
                    const picked = actionMap.get(option.value) ?? []
                    return (
                      <div key={option.value} style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                        <Checkbox checked={checked} onChange={event => toggleMenu(option.value, event.target.checked)}>
                          {option.labelKey ? t(option.labelKey) : option.name}
                        </Checkbox>
                        {checked && (
                          <Space size={4} wrap>
                            {option.actions.map(action => (
                              <Checkbox
                                key={action}
                                checked={picked.includes(action)}
                                onChange={event => toggleAction(option.value, action, event.target.checked)}
                              >
                                {ACTION_LABEL_KEY[action] ? t(ACTION_LABEL_KEY[action]) : action}
                              </Checkbox>
                            ))}
                            {!picked.length && <Tag color="orange">{t('authCenterViewOnly')}</Tag>}
                          </Space>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}
          </Spin>
        )}

      <div className="form-footer">
        <Text style={{ fontSize: 12, color: 'var(--text-3)', marginRight: 'auto' }}>
          {t('authCenterGrantedCount', { count: grantedCount })}
        </Text>
        <Button onClick={() => roleId != null && void loadGrants(roleId)} disabled={roleId == null}>
          {t('common:cancel')}
        </Button>
        <Button type="primary" icon={<SaveOutlined />} loading={saving} disabled={roleId == null} onClick={handleSave}>
          {t('common:save')}
        </Button>
      </div>
    </div>
  )
}
