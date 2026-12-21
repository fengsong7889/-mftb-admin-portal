/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Modal } from 'antd'
import { useTranslation } from 'react-i18next'
import { fetchBillingMetadata } from '../api/billing'
import { BillingCurrencyContext } from './BillingCurrencyContext'
import { BillingCurrencySession } from './billingCurrencySession'
import { BILLING_METADATA_CHANGED_EVENT } from '@mftb/contracts/money'

/** 只装配一次；主体由已认证的平台/商家会话传入，不让门户登录状态误阻断 APP 会话。 */
export function BillingCurrencyProvider({ principalId, groupDefault, children }: {
  principalId: string | null
  groupDefault?: string
  children: ReactNode
}) {
  const { t } = useTranslation()
  const translator = useRef(t)
  translator.current = t
  const confirmation = useRef<(() => void) | null>(null)
  const [session] = useState(() => new BillingCurrencySession({
    fetchMetadata: fetchBillingMetadata, sessionStorage, preferenceStorage: localStorage,
    confirmDiscard: () => new Promise<boolean>(resolve => {
      let settled = false
      const finish = (answer: boolean) => { if (!settled) { settled = true; confirmation.current = null; resolve(answer) } }
      const modal = Modal.confirm({
        className: 'custom-confirm-modal',
        icon: <span className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></span>,
        title: translator.current('billing.switchTitle'), content: translator.current('billing.switchContent'),
        okText: translator.current('billing.switchConfirm'), cancelText: translator.current('billing.cancel'),
        onOk: () => finish(true), onCancel: () => finish(false),
      })
      confirmation.current = () => { modal.destroy(); finish(false) }
    }),
  }))
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot)
  useEffect(() => {
    confirmation.current?.()
    void session.setPrincipal(principalId, groupDefault)
  }, [session, principalId, groupDefault])
  useEffect(() => {
    const refresh = () => { void session.refresh() }
    window.addEventListener(BILLING_METADATA_CHANGED_EVENT, refresh)
    return () => { window.removeEventListener(BILLING_METADATA_CHANGED_EVENT, refresh); confirmation.current?.(); session.dispose() }
  }, [session])
  const value = useMemo(() => ({ ...snapshot, currencyCode: snapshot.currencyMetadata?.currencyCode ?? null,
    switchTerritory: (code: string) => session.switchTerritory(code), refresh: () => session.refresh(),
    registerGuard: session.registerGuard, captureRequest: session.captureRequest,
  }), [session, snapshot])
  // 认证切换的首个 render 就隐藏旧主体状态，不能等 effect 后才擦掉旧钱包。
  const current = snapshot.principalId === principalId ? value : { ...value, principalId, metadata: null,
    activeTerritory: null, currencyMetadata: null, currencyCode: null, contextVersion: null, status: 'loading' as const,
    captureRequest: () => { throw new Error('BILLING_CONTEXT_REQUIRED') } }
  return <BillingCurrencyContext.Provider value={current}>{children}</BillingCurrencyContext.Provider>
}
