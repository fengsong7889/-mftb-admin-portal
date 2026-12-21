import { useState, useMemo, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Tag, Button, Space, message, Empty, Modal, Select, Card, Form, Spin, DatePicker } from 'antd'
import {
  CalendarOutlined,
  SearchOutlined,
  ReloadOutlined,
  GiftOutlined,
  CheckCircleOutlined,
  ShoppingCartOutlined,
} from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import dayjs from 'dayjs'
import type { Dayjs } from 'dayjs'
import { fetchAdAlgorithms, fetchAdNewStoreInventory, placeAdNewStoreOrder } from '@/api/adPromotion'
import type { AdNewStoreInventoryVO } from '@/api/adPromotion'
import { fetchStores } from '@/api/store'
import { useNewStoreCalendar, AnimatedNumber } from '../_shared/ad-promotion/useNewStoreCalendar'
import { readWeekdayShort } from '../_shared/ad-promotion/weekdayLabels'

// algorithm/store/BD options from backend

export default function NewStoreDayPicker({ storeMode, viewOrdersUrl }: { storeMode?: boolean; viewOrdersUrl?: string }) {
  const { t } = useTranslation('adSales')
  const WEEKDAY_LABELS = readWeekdayShort(t)
  const navigate = useNavigate()

  // 查询条件状态
  const [searchAlgorithm, setSearchAlgorithm] = useState<number | null>(null)
  const [searchBrand, setSearchBrand] = useState<string | null>(null)
  const [searchStoreCode, setSearchStoreCode] = useState<string | null>(null)
  const [searchBD, setSearchBD] = useState<string | null>(null)
  const [hasSearched, setHasSearched] = useState(false)
  const [queriedStoreCode, setQueriedStoreCode] = useState<string | null>(null)
  const [queriedGroupCode, setQueriedGroupCode] = useState<string | null>(null)

  const [algorithmOptions, setAlgorithmOptions] = useState<{ label: string; value: number; brand?: string }[]>([])
  const [storeOptions, setStoreOptions] = useState<{ label: string; value: string }[]>([])
  const [fetchedStores, setFetchedStores] = useState<{ storeCode: string; storeName: string; groupCode?: string; id?: number; bdList?: { bdEmpId: string; bdName?: string }[] }[]>([])
  const [bdOptions, setBdOptions] = useState<{ label: string; value: string }[]>([])
  const [inventory, setInventory] = useState<AdNewStoreInventoryVO | null>(null)
  const [loading, setLoading] = useState(false)
  const [_submitting, setSubmitting] = useState(false)

  const [isConfirmModalVisible, setIsConfirmModalVisible] = useState(false)
  const [isSuccessModalVisible, setIsSuccessModalVisible] = useState(false)
  const [lastSubmitDays, setLastSubmitDays] = useState(0)

  // 品牌变更时重新加载算法列表
  useEffect(() => {
    if (!searchBrand) {
      setAlgorithmOptions([])
      return
    }
    fetchAdAlgorithms({ algoType: 2, brand: searchBrand, status: 1, size: 100 }).then(res => {
      const records = (res.records || []).filter(a => a.updatedBy !== '系統')
      setAlgorithmOptions(
        // 算法名稱後追加算法ID（如 WDxxxxxxxx）
        records.map(a => ({ label: a.algoCode ? `${a.algoName}(${a.algoCode})` : a.algoName, value: a.id!, brand: a.brand }))
      )
    }).catch(() => {})
  }, [searchBrand])

  const giftInfo = useMemo(() => {
    if (!inventory) return null
    return {
      totalDays: inventory.totalGiftDays,
      usedDays: inventory.usedGiftDays,
      remainingDays: inventory.remainingGiftDays,
      expireDate: inventory.expireDate || '',
    }
  }, [inventory])

  const queriedStoreName = inventory?.storeName || queriedStoreCode

  // 日历选择逻辑（共享 Hook）
  const calendar = useNewStoreCalendar(giftInfo?.expireDate)
  const { selectedDates, setSelectedDates, currentMonth, setCurrentMonth, months, calendarGrid, isDateSelectable, getCellStyle, datesByMonth } = calendar
  const [batchRange, setBatchRange] = useState<[Dayjs, Dayjs] | null>(null)
  const [restWeekdays, setRestWeekdays] = useState<number[]>([])

  // 品牌变更处理：清空已选算法、门店、BD
  const handleBrandChange = (value: string | null) => {
    setSearchBrand(value)
    setSearchAlgorithm(null)
    setSearchStoreCode(null)
    setSearchBD(null)
    setAlgorithmOptions([])
    setStoreOptions([])
    setBdOptions([])
    setFetchedStores([])
  }

  // 算法变更处理（品牌已由用户预先选择）
  const handleAlgorithmChange = (value: number | null) => {
    setSearchAlgorithm(value)
    // 切换算法时清空门店和BD
    setSearchStoreCode(null)
    setSearchBD(null)
    setStoreOptions([])
    setBdOptions([])
    setFetchedStores([])
    if (searchBrand) {
      fetchStores({ brand: searchBrand, size: 200 }).then(res => {
        const records = res.records || []
        setStoreOptions(
          records.map(s => ({ label: `${s.storeName}（${s.storeCode}）`, value: s.storeCode }))
        )
        setFetchedStores(
          records.map(s => ({ storeCode: s.storeCode, storeName: s.storeName, groupCode: s.groupCode, id: s.id, bdList: s.bdList || [] }))
        )
      }).catch(() => {})
    }
  }

  const handleStoreChange = (value: string | null) => {
    setSearchStoreCode(value)
    setSearchBD(null)
    setBdOptions([])
    if (value) {
      const store = fetchedStores.find(s => s.storeCode === value)
      setQueriedGroupCode(store?.groupCode || null)
      if (store?.bdList && store.bdList.length > 0) {
        const opts = store.bdList.map(bd => ({
          label: bd.bdName ? `${bd.bdName}（${bd.bdEmpId}）` : bd.bdEmpId,
          value: bd.bdEmpId,
        }))
        setBdOptions(opts)
        // 只有一个BD时自动选中
        if (opts.length === 1) {
          setSearchBD(opts[0].value)
        }
      }
    }
  }

  const handleSearch = async () => {
    if (!searchAlgorithm) { message.warning(t('selectAlgorithm')); return }
    if (!searchStoreCode) { message.warning(t('selectStore')); return }
    setQueriedStoreCode(searchStoreCode)
    calendar.setSelectedDates([])
    calendar.setCurrentMonth(dayjs())
    setBatchRange(null)
    setRestWeekdays([])
    setHasSearched(true)
    setLoading(true)
    try {
      const data = await fetchAdNewStoreInventory(searchAlgorithm, searchStoreCode)
      setInventory(data)
    } catch {
      setInventory(null)
    } finally {
      setLoading(false)
    }
  }

  const handleReset = () => {
    setSearchAlgorithm(null); setSearchBrand(null)
    setSearchStoreCode(null); setSearchBD(null)
    setQueriedStoreCode(null); setQueriedGroupCode(null)
    calendar.setSelectedDates([]); setInventory(null)
    setBatchRange(null); setRestWeekdays([])
    setHasSearched(false)
  }

  // 切换日期选择（选择数量不可超过剩余赠送天数）
  const handleDateClick = (date: import('dayjs').Dayjs | null) => {
    if (!date || !giftInfo) return
    if (!isDateSelectable(date)) { message.warning(t('dateNotInGiftPeriod')); return }
    const dateStr = date.format('YYYY-MM-DD')
    if (selectedDates.includes(dateStr)) {
      setSelectedDates(selectedDates.filter(d => d !== dateStr))
      return
    }
    if (selectedDates.length >= giftInfo.remainingDays) {
      message.warning(t('maxDaysSelectable', { max: giftInfo.remainingDays }))
      return
    }
    setSelectedDates([...selectedDates, dateStr].sort())
  }

  // 批量仅更新已选日期；额度、重复投放及资源归属仍由后端下单时重验。
  const handleBatchAdd = () => {
    if (!giftInfo || loading) return
    if (!batchRange) { message.warning(t('selectDateRangeFirst')); return }
    const added: string[] = []
    for (let date = batchRange[0].startOf('day'); !date.isAfter(batchRange[1], 'day'); date = date.add(1, 'day')) {
      const value = date.format('YYYY-MM-DD')
      if (isDateSelectable(date) && !restWeekdays.includes(date.day()) && !selectedDates.includes(value)) added.push(value)
    }
    if (!added.length) { message.info(t('noDatesInRange')); return }
    if (selectedDates.length + added.length > giftInfo.remainingDays) {
      message.warning(t('maxDaysSelectable', { max: giftInfo.remainingDays })); return
    }
    setSelectedDates(current => [...new Set([...current, ...added])].sort())
    message.success(t(restWeekdays.length ? 'batchAddSkipRest' : 'batchAddSuccess', { count: added.length }))
  }

  // 提交订单：打开确认弹窗
  const handleSubmitOrder = () => {
    if (selectedDates.length === 0) { message.warning(t('selectPromoDatesFirst')); return }
    setIsConfirmModalVisible(true)
  }

  const handleConfirmPayment = async () => {
    if (!queriedStoreCode || !searchAlgorithm || !inventory) return
    setSubmitting(true)
    try {
      await placeAdNewStoreOrder({
        algoId: searchAlgorithm,
        groupCode: queriedGroupCode || '',
        storeCode: queriedStoreCode,
        bdEmpId: searchBD || undefined,
        giftDays: selectedDates.length,
        cells: selectedDates.map(d => ({ bizDate: d })),
      })
      setLastSubmitDays(selectedDates.length)
      setSelectedDates([])
      setIsConfirmModalVisible(false)
      setIsSuccessModalVisible(true)
      const data = await fetchAdNewStoreInventory(searchAlgorithm, queriedStoreCode)
      setInventory(data)
    } catch {
      message.error(t('orderFailedRetry'))
    } finally {
      setSubmitting(false)
    }
  }

  const handleClearSelected = () => setSelectedDates([])

  const handleViewOrder = () => {
    setIsSuccessModalVisible(false)
    navigate(viewOrdersUrl || `/promotion-order-manage?type=${encodeURIComponent('新店廣告')}&from=ad-sales`)
  }
  const handleContinuePurchase = () => { setIsSuccessModalVisible(false); message.success(t('continueSelectDays')) }

  // 获取日历单元格样式已由共享 Hook 提供

  return (
    <div>
      {/* 查询区域 - 始终显示 */}
      <div className="search-section" style={{ marginBottom: 16 }}>
        <Form layout="inline" style={{ display: 'grid', gridTemplateColumns: storeMode ? 'repeat(2, 1fr)' : 'repeat(4, 1fr)', gap: '16px 12px' }}>
          <Form.Item label={t('brandLabel')}>
            <Select placeholder={t('brandAutoHint')} value={searchBrand} onChange={handleBrandChange} allowClear
              options={[{ label: t('flashBee'), value: 'flashBee' }, { label: 'mFood', value: 'mFood' }]} />
          </Form.Item>
          <Form.Item label={t('algoNameLabel')}>
            <Select placeholder={searchBrand ? t('dpAlgoPlaceholder') : t('selectBrandFirst')} value={searchAlgorithm} onChange={handleAlgorithmChange} allowClear showSearch optionFilterProp="label"
              options={algorithmOptions} disabled={!searchBrand} />
          </Form.Item>
          {!storeMode && (
            <Form.Item label={t('storeNameLabel')}>
              <Select placeholder={t('storeSearchHint')} value={searchStoreCode} onChange={handleStoreChange} allowClear showSearch optionFilterProp="label" options={storeOptions} />
            </Form.Item>
          )}
          {!storeMode && (
            <Form.Item label={t('bdLabel')}>
              <Select placeholder={t('bdAutoHint')} value={searchBD} onChange={(v) => setSearchBD(v)} allowClear showSearch
                filterOption={(input, option) => { const keyword = input.toLowerCase(); const label = (option?.label ?? '').toString().toLowerCase(); return label.includes(keyword) }}
                options={bdOptions} />
            </Form.Item>
          )}
          <Form.Item>
            <div className="search-actions">
              <Button type="primary" icon={<SearchOutlined />} onClick={handleSearch}>{t('searchQuery')}</Button>
              <Button icon={<ReloadOutlined />} onClick={handleReset}>{t('common:reset')}</Button>
            </div>
          </Form.Item>
        </Form>
      </div>

      <Spin spinning={loading}>
      {!hasSearched ? (
        <Card bodyStyle={{ padding: '48px 24px' }}>
          <Empty description={t('newStoreSearchHint')} image={Empty.PRESENTED_IMAGE_SIMPLE} />
        </Card>
      ) : !giftInfo ? (
        <Card bodyStyle={{ padding: '48px 24px' }}>
          <Empty
            description={
              <span style={{ color: '#8c8c8c' }}>
                {t('noNewStoreGift')}
              </span>
            }
            image={Empty.PRESENTED_IMAGE_SIMPLE}
          />
        </Card>
      ) : (
        <>
          {/* 赠送天数概览 */}
          <Card
            size="small"
            title={<Space><GiftOutlined style={{ color: '#E8720C' }} /><span>{t('newStorePromoDays')}</span><span style={{ fontSize: 12, fontWeight: 400, color: '#8c8c8c' }}>{t('daysSourceHint')}</span></Space>}
            style={{ marginBottom: 16 }}
          >
            <div key={queriedStoreCode} style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16 }}>
              {[
                { label: t('totalGiftDays'), value: <AnimatedNumber value={giftInfo.totalDays} suffix={t('dayUnitCount')} />, icon: <GiftOutlined />, color: '#1890ff', bg: '#E6F7FF' },
                { label: t('usedDays'), value: <AnimatedNumber value={giftInfo.usedDays} suffix={t('dayUnitCount')} />, icon: <CheckCircleOutlined />, color: '#E8720C', bg: '#FFF7E6' },
                { label: t('remainingDays'), value: <AnimatedNumber value={giftInfo.remainingDays} suffix={t('dayUnitCount')} />, icon: <CalendarOutlined />, color: '#52C41A', bg: '#F6FFED' },
              ].map((stat, i) => (
                <div key={i} style={{
                  padding: '16px', borderRadius: 12, background: stat.bg,
                  border: `1px solid ${stat.color}22`, textAlign: 'center',
                  transition: 'all 0.35s cubic-bezier(0.4, 0, 0.2, 1)', cursor: 'default',
                  position: 'relative', overflow: 'hidden',
                }}
                  onMouseEnter={e => {
                    e.currentTarget.style.transform = 'translateY(-4px)'
                    e.currentTarget.style.boxShadow = '0 8px 24px rgba(0, 0, 0, 0.1)'
                  }}
                  onMouseLeave={e => {
                    e.currentTarget.style.transform = 'translateY(0)'
                    e.currentTarget.style.boxShadow = 'none'
                  }}
                >
                  <div style={{ fontSize: 20, color: stat.color, marginBottom: 6 }}>{stat.icon}</div>
                  <div style={{ fontSize: 22, fontWeight: 700, color: stat.color }}>{stat.value}</div>
                  <div style={{ fontSize: 12, color: '#8C8C8C', marginTop: 2 }}>{stat.label}</div>
                </div>
              ))}
            </div>
          </Card>

          {giftInfo.remainingDays === 0 && selectedDates.length === 0 ? (
            <Card bodyStyle={{ padding: '48px 24px' }}>
              <Empty
                description={<span style={{ color: '#8c8c8c' }}>{t('daysUsedUp')}</span>}
                image={Empty.PRESENTED_IMAGE_SIMPLE}
              />
            </Card>
          ) : (
            <div style={{ display: 'flex', gap: 16 }}>
              {/* 左侧：月份选择 + 日历 */}
              <div style={{ flex: 1 }}>
                <Card title={<Space><CalendarOutlined /><span>{t('selectPromoDate')}</span><span style={{ fontSize: 12, fontWeight: 400, color: '#8c8c8c' }}>{t('dateRangeHint', { date: giftInfo.expireDate })}</span></Space>} style={{ marginBottom: 16 }} bodyStyle={{ padding: '12px 20px' }}>
                  <div style={{ display: 'flex', gap: 4 }}>
                    {months.map(month => {
                      const monthStr = month.format('YYYY-MM')
                      const isSelected = currentMonth.format('YYYY-MM') === monthStr
                      const hasSelectedDates = datesByMonth.some(g => g.month === monthStr)
                      return (
                        <div
                          key={monthStr}
                          onClick={() => setCurrentMonth(month)}
                          style={{
                            flex: 1, padding: '8px 4px', borderRadius: 6, position: 'relative',
                            border: isSelected ? '2px solid #fa8c16' : '1px solid #e8e8e8',
                            background: isSelected ? '#fff7e6' : '#fff',
                            cursor: 'pointer', textAlign: 'center', transition: 'all 0.2s',
                          }}
                        >
                          <span style={{ fontSize: 15, fontWeight: isSelected ? 700 : 500, color: isSelected ? '#fa8c16' : '#333' }}>
                            {month.format(t('monthFormat'))}
                          </span>
                          {hasSelectedDates && (
                            <div style={{
                              position: 'absolute', top: 3, right: 3,
                              width: 8, height: 8, borderRadius: '50%',
                              background: '#ff4d4f',
                            }} />
                          )}
                        </div>
                      )
                    })}
                  </div>
                </Card>

                <div style={{ background: 'var(--surface-3)', borderRadius: 8, padding: '10px 12px', marginBottom: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 13, color: 'var(--text-2)' }}>{t('batchAddLabel')}</span>
                    <DatePicker.RangePicker size="small" value={batchRange}
                      onChange={value => setBatchRange(value && value[0] && value[1] ? [value[0], value[1]] : null)}
                      disabledDate={date => !isDateSelectable(date)} />
                    <Button size="small" type="primary" disabled={loading} onClick={handleBatchAdd}>{t('addToCalendar')}</Button>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                    <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{t('weeklyRestDays')}</span>
                    {WEEKDAY_LABELS.map((label, index) => {
                      const excluded = restWeekdays.includes(index)
                      return <Button key={label} size="small" danger={excluded} aria-pressed={excluded}
                        style={{ fontSize: 12, textDecoration: excluded ? 'line-through' : 'none' }}
                        onClick={() => setRestWeekdays(current => current.includes(index) ? current.filter(day => day !== index) : [...current, index])}>
                        {t('weekdayPrefix')}{label}
                      </Button>
                    })}
                  </div>
                  <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-3)' }}>{t('merchantApp:newStoreBatchNote', { count: giftInfo.remainingDays })}</div>
                </div>

                {/* 日历网格 */}
                <div style={{ border: '1px solid #f0f0f0', borderRadius: 8, overflow: 'hidden' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', background: '#FAFAFA', borderBottom: '1px solid #f0f0f0' }}>
                    {WEEKDAY_LABELS.map((label, index) => (
                      <div key={label} style={{ padding: '8px 0', textAlign: 'center', fontWeight: 600, fontSize: 12, color: index === 0 || index === 6 ? '#FA8C16' : '#595959' }}>
                        {label}
                      </div>
                    ))}
                  </div>
                  {calendarGrid.map((week, weekIndex) => (
                    <div key={weekIndex} style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)' }}>
                      {week.map((date, dayIndex) => {
                        const cellStyle = getCellStyle(date)
                        const dateStr = date?.format('YYYY-MM-DD') || ''
                        const isSelected = date ? selectedDates.includes(dateStr) : false
                        const isToday = date?.isSame(dayjs(), 'day')
                        const selectable = date ? isDateSelectable(date) : false
                        return (
                          <div key={`${weekIndex}-${dayIndex}`} onClick={() => handleDateClick(date)}
                            style={{ minHeight: 56, margin: 2, borderRadius: 6, padding: '4px 2px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 1, ...cellStyle, transition: 'all 0.2s' }}>
                            {date ? (
                              <>
                                <span style={{ fontSize: 14, fontWeight: isSelected ? 700 : isToday ? 600 : 400, position: 'relative', lineHeight: 1.2 }}>
                                  {date.date()}
                                  {isToday && !isSelected && <span style={{ position: 'absolute', bottom: -3, left: '50%', transform: 'translateX(-50%)', width: 4, height: 4, borderRadius: '50%', background: '#1890ff' }} />}
                                </span>
                                {selectable && (
                                  isSelected
                                    ? <span style={{ fontSize: 9, lineHeight: 1, color: '#E8720C', fontWeight: 600 }}>{t('selectedTag')}</span>
                                    : <span style={{ fontSize: 9, lineHeight: 1, color: '#52c41a' }}>{t('canPromote')}</span>
                                )}
                              </>
                            ) : null}
                          </div>
                        )
                      })}
                    </div>
                  ))}
                </div>
              </div>

              {/* 右侧：已选天数 + 提交订单 */}
              <div style={{ width: 400, display: 'flex', flexDirection: 'column', gap: 16 }}>
                <Card size="small" title={<Space><CalendarOutlined /><span>{t('currentSelection')}</span></Space>}
                  extra={selectedDates.length > 0 && <Button type="link" size="small" danger onClick={handleClearSelected}>{t('clearAction')}</Button>}>
                  {selectedDates.length > 0 ? (
                    <div>
                      {/* 按日期展示已选日期（参考无敌星星样式） */}
                      {datesByMonth.map(({ month, days }) => (
                        <div key={month} style={{ marginBottom: 12, border: '1px solid #d9f7be', borderRadius: 8, overflow: 'hidden', background: '#fcfff5' }}>
                          <div style={{ 
                            padding: '8px 12px', background: '#f6ffed', borderBottom: '1px solid #d9f7be',
                          }}>
                            <span style={{ fontSize: 13, fontWeight: 600, color: '#389e0d' }}>📅 {month}</span>
                          </div>
                          <div style={{ padding: '8px 12px' }}>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                              {days.map(d => (
                                <Tag key={d} color="orange" style={{ fontSize: 11, margin: 0 }}>{d}日</Tag>
                              ))}
                            </div>
                          </div>
                        </div>
                      ))}
                      
                      {/* 天数合计横幅（新店广告无折扣） */}
                      <div style={{ 
                        padding: '10px 12px', borderRadius: 8, marginBottom: 12,
                        background: 'linear-gradient(135deg, #fff7e6, #fff1cc)',
                        border: '1px solid #ffe58f',
                        display: 'flex', justifyContent: 'center', alignItems: 'center',
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ fontSize: 13, color: '#595959' }}>{t('totalDaysSelected')}：</span>
                          <span style={{ fontSize: 14, fontWeight: 600, color: '#52c41a' }}>{t('dayCount', { count: selectedDates.length })}</span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <Empty description={t('selectPromoDateCalendar')} image={Empty.PRESENTED_IMAGE_SIMPLE} />
                  )}
                </Card>

                {/* 订单结算：赠送天数抵扣 */}
                <Card size="small" title={t('orderSettlement')}>
                  <div style={{ padding: '12px 16px', marginBottom: 12, background: 'linear-gradient(135deg, #E8720C 0%, #F39C12 100%)', borderRadius: 6, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: 13, color: '#fff', opacity: 0.9 }}>{t('remainingGiftDays')}</span>
                    <span style={{ fontSize: 22, fontWeight: 700, color: '#fff' }}>{giftInfo.remainingDays} {t('dayUnitCount')}</span>
                  </div>
                  <div style={{ background: '#fafafa', borderRadius: 6, padding: '12px 16px', marginBottom: 12, fontSize: 13 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                      <span style={{ color: '#595959' }}>{t('useGiftDays')}</span>
                      <span style={{ fontWeight: 600, color: '#E8720C' }}>{selectedDates.length} {t('dayUnitCount')}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                      <span style={{ color: '#595959' }}>{t('afterSubmitRemaining')}</span>
                      <span style={{ fontWeight: 600, color: '#52c41a' }}>{giftInfo.remainingDays - selectedDates.length} {t('dayUnitCount')}</span>
                    </div>

                  </div>
                  <Button type="primary" block size="large" icon={<ShoppingCartOutlined />} disabled={selectedDates.length === 0} onClick={handleSubmitOrder}
                    style={{ background: selectedDates.length > 0 ? '#ff4d4f' : '#d9d9d9', borderColor: selectedDates.length > 0 ? '#ff4d4f' : '#d9d9d9', height: 44, fontSize: 16, fontWeight: 600 }}>
                    {t('payOrder')}
                  </Button>
                </Card>
              </div>
            </div>
          )}
        </>
      )}
      </Spin>

      {/* 确认订单弹窗 */}
      <Modal title={t('confirmOrder')} open={isConfirmModalVisible} onOk={handleConfirmPayment} onCancel={() => setIsConfirmModalVisible(false)}
        okText={t('confirmPay')} cancelText={t('common:cancel')} okButtonProps={{ style: { background: '#ff4d4f', borderColor: '#ff4d4f' } }} width={560}>
        <div style={{ marginBottom: 16 }}>
          <h4 style={{ marginBottom: 12, fontSize: 14, color: '#595959' }}>{t('promoDetail')}</h4>
          <div style={{ background: '#fafafa', borderRadius: 6, padding: '12px 16px', marginBottom: 12, fontSize: 13 }}>
            <div style={{ display: 'flex', marginBottom: 8 }}>
              <span style={{ color: '#8c8c8c', whiteSpace: 'nowrap' }}>{t('promoStore')}</span>
              <span style={{ fontWeight: 600 }}>{queriedStoreCode ? `${queriedStoreName}（${queriedStoreCode}）` : '-'}</span>
            </div>
            <div style={{ display: 'flex', marginBottom: 8 }}>
              <span style={{ color: '#8c8c8c', whiteSpace: 'nowrap' }}>{t('promoType')}</span>
              <span style={{ fontWeight: 600 }}>{t('newStoreAd')}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'flex-start' }}>
              <span style={{ color: '#8c8c8c', whiteSpace: 'nowrap' }}>{t('promoDates')}</span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, maxHeight: 240, overflowY: 'auto' }}>
                {selectedDates.map(d => <Tag key={d} color="orange" style={{ margin: 0 }}>{d}</Tag>)}
              </div>
            </div>
          </div>
        </div>
        <div style={{ background: '#fafafa', padding: 16, borderRadius: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}><span style={{ color: '#595959' }}>{t('promoDaysTotal')}</span><span style={{ fontWeight: 600 }}>{selectedDates.length} {t('dayUnitCount')}</span></div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8, color: '#fa8c16' }}><span>{t('giftDaysDeduction')}</span><span style={{ fontWeight: 600 }}>-{selectedDates.length} {t('dayUnitCount')}</span></div>

        </div>
      </Modal>

      {/* 支付成功弹窗 */}
      <Modal title={t('purchaseSuccess')} open={isSuccessModalVisible} onCancel={() => setIsSuccessModalVisible(false)}
        footer={[<Button key="view" type="primary" onClick={handleViewOrder}>{t('viewOrder')}</Button>, <Button key="continue" onClick={handleContinuePurchase} style={{ background: '#fa8c16', borderColor: '#fa8c16', color: '#fff' }}>{t('continueBuy')}</Button>]} width={400}>
        <div style={{ textAlign: 'center', padding: '20px 0' }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>✅</div>
          <p style={{ fontSize: 16, color: '#595959', marginBottom: 24 }}>{t('successMessage')}</p>
          <div style={{ background: 'linear-gradient(135deg, #fff7e6 0%, #ffe58f 100%)', padding: '20px 16px', borderRadius: 8, marginBottom: 16 }}>
            <p style={{ fontSize: 14, color: '#8c8c8c', marginBottom: 8 }}>{t('usedGiftPromoDays')}</p>
            <p style={{ fontSize: 36, fontWeight: 700, color: '#fa541c', margin: 0, lineHeight: 1.2 }}>{lastSubmitDays} {t('dayUnitCount')}</p>
          </div>
        </div>
      </Modal>
    </div>
  )
}
