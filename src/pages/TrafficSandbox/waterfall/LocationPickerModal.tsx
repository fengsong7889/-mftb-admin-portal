/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useEffect, useRef, useState } from 'react'
import { Alert, Button, Empty, Input, InputNumber, Modal } from 'antd'
import { EnvironmentOutlined, SearchOutlined } from '@ant-design/icons'
import LocationPicker from './LocationPicker'
import './index.css'

interface Point { latitude: number; longitude: number }
interface PlaceResult { id: number; name: string; address: string; latitude: number; longitude: number }
interface NominatimRow { place_id?: unknown; lat?: unknown; lon?: unknown; display_name?: unknown; name?: unknown }
const NOMINATIM_ENDPOINT = 'https://nominatim.openstreetmap.org/search'

/**
 * 用户位置弹窗：地点搜索、结果选择、地图点选与经纬度微调都只改草稿，
 * 点击确定才回填查询条件；搜索失败不阻断地图与手输。
 */
export default function LocationPickerModal({ open, latitude, longitude, onCancel, onConfirm }: Point & {
  open: boolean; onCancel: () => void; onConfirm: (point: Point) => void
}) {
  const [draftLatitude, setDraftLatitude] = useState<number | null>(latitude)
  const [draftLongitude, setDraftLongitude] = useState<number | null>(longitude)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<PlaceResult[]>([])
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [loading, setLoading] = useState(false)
  const [searched, setSearched] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const controller = useRef<AbortController | null>(null)
  const lastRequestAt = useRef(0)

  useEffect(() => {
    if (!open) return
    controller.current?.abort()
    setDraftLatitude(latitude)
    setDraftLongitude(longitude)
    setQuery('')
    setResults([])
    setSelectedId(null)
    setLoading(false)
    setSearched(false)
    setError(null)
  }, [open, latitude, longitude])
  useEffect(() => () => controller.current?.abort(), [])

  const handleSearch = async (value: string) => {
    const keyword = value.trim()
    if (keyword.length < 2) { setError('請輸入至少 2 個字符的地點關鍵詞'); return }
    controller.current?.abort()
    const abort = new AbortController()
    controller.current = abort
    setLoading(true)
    setError(null)
    setSearched(true)
    try {
      // Nominatim 公开服务限制每秒最多 1 次请求；只在用户主动搜索时请求，并串行节流。
      const wait = Math.max(0, 1100 - (Date.now() - lastRequestAt.current))
      if (wait > 0) await new Promise<void>(resolve => { window.setTimeout(resolve, wait) })
      if (abort.signal.aborted) return
      lastRequestAt.current = Date.now()
      const params = new URLSearchParams({ format: 'jsonv2', q: keyword, limit: '6', 'accept-language': 'zh-CN,zh-TW,en' })
      const response = await fetch(`${NOMINATIM_ENDPOINT}?${params.toString()}`, { signal: abort.signal, headers: { Accept: 'application/json' } })
      if (!response.ok) throw new Error('PLACE_SEARCH_FAILED')
      const payload: unknown = await response.json()
      if (!Array.isArray(payload)) throw new Error('PLACE_SEARCH_FAILED')
      const places = (payload as NominatimRow[]).flatMap<PlaceResult>(row => {
        const lat = Number(row.lat)
        const lng = Number(row.lon)
        const address = typeof row.display_name === 'string' ? row.display_name : ''
        if (!Number.isInteger(row.place_id) || !address || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return []
        return [{ id: row.place_id as number, name: typeof row.name === 'string' && row.name ? row.name : address.split(',')[0], address, latitude: lat, longitude: lng }]
      })
      if (abort.signal.aborted) return
      setResults(places)
      setSelectedId(null)
    } catch {
      if (!abort.signal.aborted) { setResults([]); setError('地點搜索暫不可用，可直接點擊地圖或手動輸入經緯度') }
    } finally {
      if (!abort.signal.aborted) setLoading(false)
    }
  }

  const valid = draftLatitude != null && draftLongitude != null && Number.isFinite(draftLatitude) && Number.isFinite(draftLongitude)
    && Math.abs(draftLatitude) <= 90 && Math.abs(draftLongitude) <= 180
  return <Modal title="選擇用戶位置" open={open} onCancel={onCancel} onOk={() => { if (valid) onConfirm({ latitude: draftLatitude, longitude: draftLongitude }) }}
    okText="確定" cancelText="取消" width={880} destroyOnHidden okButtonProps={{ disabled: !valid }} className="wf-location-modal">
    <div className="wf-location__search">
      <Input.Search aria-label="搜索地點" placeholder="搜索地點、商圈或地址（如：澳門議事亭前地）" enterButton="搜索" allowClear value={query} loading={loading}
        onChange={event => setQuery(event.target.value)} onSearch={value => { void handleSearch(value) }} />
      {error && <Alert className="wf-insight__notice" type="warning" showIcon message={error} />}
      {results.length > 0 && <div className="wf-location__results" role="listbox" aria-label="地點搜索結果">
        {results.map(result => <button type="button" key={result.id} role="option" aria-selected={selectedId === result.id}
          className={`wf-location__result${selectedId === result.id ? ' is-selected' : ''}`}
          onClick={() => { setDraftLatitude(result.latitude); setDraftLongitude(result.longitude); setSelectedId(result.id) }}>
          <EnvironmentOutlined />
          <span><strong>{result.name}</strong><small>{result.address}</small></span>
        </button>)}
      </div>}
      {searched && !loading && !error && results.length === 0 && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="未找到地點，可更換關鍵詞或直接點擊地圖" />}
    </div>
    {valid && <LocationPicker latitude={draftLatitude} longitude={draftLongitude} onPick={point => { setDraftLatitude(point.latitude); setDraftLongitude(point.longitude); setSelectedId(null) }} />}
    <div className="wf-location__coordinates">
      <label className="wf-insight__field">經度<InputNumber aria-label="彈窗經度" min={-180} max={180} precision={6} value={draftLongitude} onChange={value => { setDraftLongitude(value ?? null); setSelectedId(null) }} /></label>
      <label className="wf-insight__field">緯度<InputNumber aria-label="彈窗緯度" min={-90} max={90} precision={6} value={draftLatitude} onChange={value => { setDraftLatitude(value ?? null); setSelectedId(null) }} /></label>
      <div className="wf-insight__field">座標系<div className="wf-insight__readonly">WGS84</div></div>
      <div className="wf-insight__field">操作<Button icon={<SearchOutlined />} onClick={() => { if (valid) onConfirm({ latitude: draftLatitude, longitude: draftLongitude }) }} disabled={!valid}>使用此位置</Button></div>
    </div>
  </Modal>
}
