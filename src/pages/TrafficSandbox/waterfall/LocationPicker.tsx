/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useEffect, useState } from 'react'
import { Alert } from 'antd'
import { CircleMarker, MapContainer, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'

interface Point { latitude: number; longitude: number }
/** 弹窗打开后 Leaflet 容器尺寸才稳定，延迟一次 invalidateSize 避免出现灰块 / 瓦片错位。 */
function MapReady() {
  const map = useMap()
  useEffect(() => {
    const timer = window.setTimeout(() => map.invalidateSize(), 300)
    return () => window.clearTimeout(timer)
  }, [map])
  return null
}
function PositionEvents({ point, onPick }: { point: Point; onPick: (point: Point) => void }) {
  const map = useMap()
  useMapEvents({ click: event => onPick({ latitude: Number(event.latlng.lat.toFixed(6)), longitude: Number(event.latlng.lng.toFixed(6)) }) })
  useEffect(() => { map.panTo([point.latitude, point.longitude]) }, [map, point.latitude, point.longitude])
  return <CircleMarker center={[point.latitude, point.longitude]} radius={8} pathOptions={{ color: 'var(--brand)', fillOpacity: 0.6 }} />
}
/** 仅选取定位草稿；地图交互不执行排序、不覆盖展示快照。 */
export default function LocationPicker({ latitude, longitude, onPick }: Point & { onPick: (point: Point) => void }) {
  const [failed, setFailed] = useState(false)
  return <div>
    {failed && <Alert className="wf-insight__map-notice" type="warning" showIcon message="底圖暫時無法載入，仍可手動輸入經緯度" />}
    <div className="wf-insight__map" aria-label="WGS84 虛擬用戶定位地圖">
      <MapContainer center={[latitude, longitude]} zoom={13} scrollWheelZoom={false}>
        <MapReady />
        <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' eventHandlers={{ tileerror: () => setFailed(true) }} />
        <PositionEvents point={{ latitude, longitude }} onPick={onPick} />
      </MapContainer>
    </div>
    <p className="wf-insight__muted">點擊地圖選點；搜索與選點只更新彈窗草稿，點擊「確定」後才帶回查詢條件。座標系 WGS84。</p>
  </div>
}
