/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { LEGACY_BILLING_CURRENCY_CODE } from '@mftb/contracts/money'
import { fetchStores, type StoreItem } from '@/api/store'
import { readCurrentStore, saveCurrentStore } from '@/pages/AppPreview/MerchantStorePicker'
import {
  MERCHANT_BUSINESS, defaultBusinessOfStore, merchantBusinessType, merchantOrderChannels,
  normalizeMerchantBusiness, storeBrands, storeSupportsBusiness, type MerchantBusiness,
} from '@/pages/_shared/ad-promotion/merchantPromotionContext'

interface MerchantSessionContextValue {
  stores: StoreItem[]
  loading: boolean
  error: string | null
  retry: () => void
  store: StoreItem | null
  storeCode: string
  storeId: number | null
  groupCode: string
  groupName: string
  brand: string
  brands: string[]
  business: MerchantBusiness
  businessType: 1 | 2
  orderChannels: string
  currencyCode: string
  ready: boolean
  needsStoreSelection: boolean
  setStore: (storeCode: string) => void
  setBrand: (brand: string) => void
  setBusiness: (business: MerchantBusiness) => void
}

const MerchantSessionContext = createContext<MerchantSessionContextValue | null>(null)

const PAGE_SIZE = 200
const MAX_PAGES = 100

export function MerchantSessionProvider({ children }: { children: ReactNode }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const [stores, setStores] = useState<StoreItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  const savedStore = useRef(readCurrentStore())

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(null)
    const load = async () => {
      const all = new Map<number, StoreItem>()
      for (let page = 1; page <= MAX_PAGES; page += 1) {
        const result = await fetchStores({ page, size: PAGE_SIZE })
        if (!active) return
        if (!result || !Array.isArray(result.records) || !Number.isInteger(result.total) || result.total < 0 || result.total > MAX_PAGES * PAGE_SIZE) {
          throw new Error('INVALID_STORE_PAGE')
        }
        result.records.forEach(store => {
          if (!Number.isInteger(store.id) || store.id <= 0 || !store.storeCode || all.has(store.id)) {
            throw new Error('INVALID_STORE_ROW')
          }
          all.set(store.id, store)
        })
        if (all.size >= result.total) {
          setStores([...all.values()])
          return
        }
        if (result.records.length === 0 || all.size > result.total) throw new Error('INCOMPLETE_STORE_PAGE')
      }
      throw new Error('INCOMPLETE_STORE_PAGE')
    }
    void load().catch(() => {
      if (active) {
        setStores([])
        setError('門店資料載入失敗，請重新載入。')
      }
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [revision])

  const store = useMemo(() => {
    const paramCode = searchParams.get('storeCode')
    const byParam = paramCode ? stores.find(item => item.storeCode === paramCode) : undefined
    if (byParam) return byParam
    const saved = savedStore.current
    const bySaved = saved ? stores.find(item => item.id === saved.id && item.storeCode === saved.storeCode) : undefined
    if (bySaved) return bySaved
    return stores.length === 1 ? stores[0] : null
  }, [searchParams, stores])

  const brands = useMemo(() => store ? storeBrands(store) : [], [store])
  const brand = useMemo(() => {
    const param = searchParams.get('brand')
    return param && brands.includes(param) ? param : brands[0] ?? ''
  }, [brands, searchParams])

  const business = useMemo<MerchantBusiness>(() => {
    const param = normalizeMerchantBusiness(searchParams.get('biz')) ?? normalizeMerchantBusiness(searchParams.get('tab'))
    if (store && param && storeSupportsBusiness(store, param)) return param
    return store ? defaultBusinessOfStore(store) : MERCHANT_BUSINESS.DELIVERY
  }, [searchParams, store])

  useEffect(() => {
    if (!store) return
    saveCurrentStore(store)
  }, [store])

  useEffect(() => {
    if (loading) return
    const next = new URLSearchParams(searchParams)
    let changed = false
    if (store && next.get('storeCode') !== store.storeCode) {
      next.set('storeCode', store.storeCode)
      changed = true
    }
    if (store && brand && next.get('brand') !== brand) {
      next.set('brand', brand)
      changed = true
    }
    if (store && next.get('biz') !== business) {
      next.set('biz', business)
      changed = true
    }
    if (!store) {
      // URLSearchParams.delete() 在 DOM lib 里返回 void，不能直接当 truthiness 判断；
      // 先 has 再看是否需要写回。不这么写会触发 TS1345（strict 下堆下失败）。不改变旧行为。
      if (next.has('storeCode')) { next.delete('storeCode'); changed = true }
      if (next.has('brand')) { next.delete('brand'); changed = true }
    }
    if (changed) setSearchParams(next, { replace: true })
  }, [brand, business, loading, searchParams, setSearchParams, store])

  const updateParams = useCallback((updates: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams)
    Object.entries(updates).forEach(([key, value]) => {
      if (value) next.set(key, value)
      else next.delete(key)
    })
    setSearchParams(next)
  }, [searchParams, setSearchParams])

  const setStore = useCallback((storeCode: string) => {
    const target = stores.find(item => item.storeCode === storeCode)
    if (!target) return
    const targetBrands = storeBrands(target)
    const nextBrand = targetBrands.includes(brand) ? brand : targetBrands[0] ?? null
    const paramBusiness = normalizeMerchantBusiness(searchParams.get('biz'))
    const nextBusiness = paramBusiness && storeSupportsBusiness(target, paramBusiness)
      ? paramBusiness
      : defaultBusinessOfStore(target)
    updateParams({ storeCode, brand: nextBrand, biz: nextBusiness })
  }, [brand, searchParams, stores, updateParams])

  const setBrand = useCallback((nextBrand: string) => {
    if (store && storeBrands(store).includes(nextBrand)) updateParams({ brand: nextBrand })
  }, [store, updateParams])

  const setBusiness = useCallback((nextBusiness: MerchantBusiness) => {
    if (store && storeSupportsBusiness(store, nextBusiness)) updateParams({ biz: nextBusiness })
  }, [store, updateParams])

  const retry = useCallback(() => setRevision(value => value + 1), [])
  const value = useMemo<MerchantSessionContextValue>(() => ({
    stores,
    loading,
    error,
    retry,
    store,
    storeCode: store?.storeCode ?? '',
    storeId: store?.id ?? null,
    groupCode: store?.groupCode ?? '',
    groupName: store?.groupName ?? '',
    brand,
    brands,
    business,
    businessType: merchantBusinessType(business),
    orderChannels: merchantOrderChannels(business),
    currencyCode: LEGACY_BILLING_CURRENCY_CODE,
    ready: !loading && !error && !!store && !!brand,
    needsStoreSelection: !loading && !error && stores.length > 1 && !store,
    setStore,
    setBrand,
    setBusiness,
  }), [brand, brands, business, error, loading, retry, setBrand, setBusiness, setStore, store, stores])

  return <MerchantSessionContext.Provider value={value}>{children}</MerchantSessionContext.Provider>
}

export function useMerchantSession(): MerchantSessionContextValue {
  const context = useContext(MerchantSessionContext)
  if (!context) throw new Error('useMerchantSession 必须在 MerchantSessionProvider 内使用')
  return context
}
