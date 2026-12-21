/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
import type { BillingMetadata, CurrencyMetadata, TerritoryMetadata } from '@mftb/contracts/money'
import { BillingMetadataUnavailableError } from '@mftb/contracts/money'

export interface BillingSnapshot {
  principalId: string | null
  metadata: BillingMetadata | null
  activeTerritory: TerritoryMetadata | null
  currencyMetadata: CurrencyMetadata | null
  contextVersion: string | null
  status: 'idle' | 'loading' | 'ready' | 'switching' | 'legacy' | 'error'
  epoch: number
}
export interface BillingRequestScope {
  territoryCode: string
  expectedCurrencyCode: string
  expectedContextVersion: string
  signal: AbortSignal
  isCurrent: () => boolean
  release: () => void
}
export interface BillingSwitchGuard {
  /** 提交中及超时后结果未知均须返回 true；后端仍必须重验权限、币种和幂等。 */
  isBusy: () => boolean
  isDirty: () => boolean
  /** 使用旧请求中捕获的身份/地区释放锁；失败抛出，不得清理草稿。 */
  cleanup: () => Promise<void>
  discard: () => void
}
interface SessionOptions {
  fetchMetadata: (signal: AbortSignal) => Promise<BillingMetadata>
  sessionStorage: Storage
  preferenceStorage: Storage
  confirmDiscard: () => Promise<boolean>
}
export const billingPreferenceKey = (principal: string) => `billing.territory.v2:${principal}`
const tabKey = (principal: string) => `billing.active.v2:${principal}`
const read = (store: Storage, key: string) => { try { return store.getItem(key) } catch { return null } }
const write = (store: Storage, key: string, value: string) => { try { store.setItem(key, value) } catch { /* 存储失败不改变本标签页内存上下文 */ } }

/** 单标签页交易状态机：无模块级活动币种；所有异步回写都必须绑定主体与 epoch。 */
export class BillingCurrencySession {
  private state: BillingSnapshot = { principalId: null, metadata: null, activeTerritory: null, currencyMetadata: null, contextVersion: null, status: 'idle', epoch: 0 }
  private listeners = new Set<() => void>()
  private guards = new Set<BillingSwitchGuard>()
  private requests = new Set<AbortController>()
  private revision = 0
  private metadataRequest: AbortController | null = null
  constructor(private readonly options: SessionOptions) {}
  getSnapshot = () => this.state
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  private update(patch: Partial<BillingSnapshot>) {
    this.state = { ...this.state, ...patch }
    this.listeners.forEach(listener => listener())
  }
  private invalidateReads() {
    this.requests.forEach(request => request.abort())
    this.requests.clear()
  }
  private find(metadata: BillingMetadata, code: string | null) {
    const territory = metadata.territories.find(t => t.territoryCode === code && t.enabled)
    const currency = metadata.currencies.find(c => c.currencyCode === territory?.currencyCode && c.enabled && c.minorUnit === 2)
    return territory && currency ? { territory, currency } : null
  }
  private persist() {
    if (!this.state.principalId || !this.state.activeTerritory) return
    write(this.options.sessionStorage, tabKey(this.state.principalId), this.state.activeTerritory.territoryCode)
    write(this.options.preferenceStorage, billingPreferenceKey(this.state.principalId), this.state.activeTerritory.territoryCode)
  }
  /** 不读取 selected_country/login_country；旧 china/usa 绝不能把历史 MOP 解释为新币种。 */
  async setPrincipal(principalId: string | null, groupDefault?: string) {
    if (principalId === this.state.principalId) return
    ++this.revision
    this.metadataRequest?.abort()
    this.invalidateReads()
    this.guards.clear()
    this.update({ principalId, metadata: null, activeTerritory: null, currencyMetadata: null, contextVersion: null,
      status: principalId ? 'loading' : 'idle', epoch: this.state.epoch + 1 })
    if (principalId) await this.load(groupDefault)
  }
  private async load(groupDefault?: string) {
    const principal = this.state.principalId
    if (!principal) return
    const ticket = ++this.revision
    this.metadataRequest?.abort()
    const controller = new AbortController()
    this.metadataRequest = controller
    try {
      const metadata = await this.options.fetchMetadata(controller.signal)
      if (ticket !== this.revision || principal !== this.state.principalId) return
      const selection = [this.state.activeTerritory?.territoryCode ?? null,
        read(this.options.sessionStorage, tabKey(principal)), read(this.options.preferenceStorage, billingPreferenceKey(principal)),
        groupDefault ?? null, metadata.defaultTerritoryCode].map(code => this.find(metadata, code)).find(Boolean)
      if (!selection) throw new Error('BILLING_METADATA_INVALID')
      this.update({ metadata, activeTerritory: selection.territory, currencyMetadata: selection.currency,
        contextVersion: metadata.contextVersion, status: 'ready' })
      this.persist()
    } catch (error) {
      if (ticket === this.revision && principal === this.state.principalId) this.update({
        // 旧后端没有 metadata 接口只恢复旧 MOP 页面；不伪造元数据、修订号或可提交的 v2 Context。
        status: error instanceof BillingMetadataUnavailableError ? 'legacy' : 'error', metadata: null,
        activeTerritory: null, currencyMetadata: null, contextVersion: null })
    }
  }
  /** 刷新会使旧报价失效；不能在提交/结果未知时重载配置或默默换到另一钱包。 */
  async refresh() {
    if (!this.state.principalId || this.state.status === 'switching' || [...this.guards].some(g => g.isBusy() || g.isDirty())) return false
    this.invalidateReads()
    this.update({ status: 'loading', epoch: this.state.epoch + 1 })
    await this.load()
    return this.state.status === 'ready' || this.state.status === 'legacy'
  }
  registerGuard = (guard: BillingSwitchGuard) => {
    this.guards.add(guard)
    return () => { this.guards.delete(guard) }
  }
  async switchTerritory(code: string) {
    if (this.state.status !== 'ready' || !this.state.metadata) return false
    if (this.state.activeTerritory?.territoryCode === code) return true
    const next = this.find(this.state.metadata, code)
    if (!next || [...this.guards].some(g => g.isBusy())) return false
    const principal = this.state.principalId
    const ticket = ++this.revision
    const guards = [...this.guards]
    // 先进入 switching，防止两次点击同时通过确认；此时仍保留旧地区和旧草稿。
    this.update({ status: 'switching' })
    try {
      if (guards.some(g => g.isDirty()) && !await this.options.confirmDiscard()) return false
      if (ticket !== this.revision || principal !== this.state.principalId || guards.some(g => g.isBusy())) return false
      this.invalidateReads()
      this.update({ epoch: this.state.epoch + 1 })
      for (const guard of guards) {
        await guard.cleanup()
        if (ticket !== this.revision || principal !== this.state.principalId || guards.some(g => g.isBusy())) return false
      }
      guards.forEach(guard => guard.discard())
      this.update({ activeTerritory: next.territory, currencyMetadata: next.currency })
      this.persist()
      return true
    } catch {
      // 解锁失败保留旧地区及草稿，调用方提示重试，绝不宣称切换成功。
      return false
    } finally {
      if (ticket === this.revision && principal === this.state.principalId) this.update({ status: 'ready' })
    }
  }
  captureRequest = (): BillingRequestScope => {
    const { principalId, activeTerritory, currencyMetadata, contextVersion, epoch, status } = this.state
    if (status !== 'ready' || !principalId || !activeTerritory || !currencyMetadata || !contextVersion) throw new Error('BILLING_CONTEXT_REQUIRED')
    const controller = new AbortController()
    this.requests.add(controller)
    return { territoryCode: activeTerritory.territoryCode, expectedCurrencyCode: currencyMetadata.currencyCode,
      expectedContextVersion: contextVersion, signal: controller.signal,
      isCurrent: () => !controller.signal.aborted && this.state.principalId === principalId && this.state.epoch === epoch && this.state.status === 'ready',
      release: () => { this.requests.delete(controller) } }
  }
  dispose() {
    ++this.revision
    this.metadataRequest?.abort()
    this.invalidateReads()
    this.guards.clear()
    this.update({ principalId: null, metadata: null, activeTerritory: null, currencyMetadata: null,
      contextVersion: null, status: 'idle', epoch: this.state.epoch + 1 })
  }
}
