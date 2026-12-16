/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { useState } from 'react'
import { Input, Modal, Select, message } from 'antd'
import { LeftOutlined, CustomerServiceOutlined } from '@ant-design/icons'
import SliderCaptcha from '@/components/SliderCaptcha'
import { fetchCaptchaToken } from '@/api/auth'
import { submitMerchantApply } from '@/api/merchantApply'

/**
 * 商家入驻申请屏（登录页「我要开店」入口）。
 *
 * 提交落成一条「申請中」的门店记录，出现在后台「商家入驻」菜单等运营跟进
 * （2026-12-16 用户定版）。防刷由服务端裁决：IP 限流 + 一次性 captchaToken + 业务幂等；
 * 这里的滑块只是体验，脚本完全可以绕过它直接调接口。
 */

/** 业务频道选项：码值与门店主数据同一口径（1=美食外賣 2=超市百貨 3=團購到店） */
const CHANNEL_OPTIONS = [
  { label: '外賣到家', value: '1' },
  { label: '團購到店', value: '3' },
  { label: '超市百貨', value: '2' },
]

/** 号码本体：6~12 位数字（+853 由服务端拼）。只做 UX，服务端仍会重验 */
const PHONE_PATTERN = /^\d{6,12}$/

export default function MerchantApply({ onBack }: { onBack: () => void }) {
  const [contact, setContact] = useState('')
  const [phone, setPhone] = useState('')
  const [storeName, setStoreName] = useState('')
  const [address, setAddress] = useState('')
  const [channel, setChannel] = useState<string | undefined>(undefined)
  const [submitting, setSubmitting] = useState(false)
  const [captchaOpen, setCaptchaOpen] = useState(false)

  const trimmedPhone = phone.trim()
  const canSubmit = !!contact.trim() && PHONE_PATTERN.test(trimmedPhone)
    && !!storeName.trim() && !!address.trim() && !!channel

  const submit = async (captchaToken: string) => {
    if (!canSubmit || submitting) return
    setSubmitting(true)
    try {
      await submitMerchantApply({
        contact: contact.trim(),
        phone: trimmedPhone,
        storeName: storeName.trim(),
        address: address.trim(),
        bizChannel: channel as string,
        captchaToken,
      })
      message.success('已提交，平台會盡快聯繫您')
      onBack()
    } catch (err) {
      message.error(err instanceof Error ? err.message : '提交失敗，請稍後重試')
    } finally {
      setSubmitting(false)
    }
  }

  /** 滑块验证通过 → 取后端一次性 captchaToken 并提交 */
  const handleCaptchaSuccess = async () => {
    setCaptchaOpen(false)
    try {
      const { token } = await fetchCaptchaToken()
      await submit(token)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '提交失敗，請稍後重試')
    }
  }

  return (
    <div className="ap-screen ap-apply">
      <div className="ap-store-picker-head">
        <button type="button" className="ap-store-picker-back" onClick={onBack} aria-label="返回">
          <LeftOutlined />
        </button>
        <div className="ap-store-picker-title">商家入駐申請</div>
        <span className="ap-apply-service" aria-label="客服"><CustomerServiceOutlined /> 客服</span>
      </div>

      <div className="ap-apply-body">
        <label className="ap-apply-field">
          <span className="ap-apply-label">聯繫人</span>
          <Input placeholder="聯繫人姓名" maxLength={64} value={contact} onChange={e => setContact(e.target.value)} />
        </label>
        <label className="ap-apply-field">
          <span className="ap-apply-label">聯繫電話</span>
          <Input
            addonBefore="+853"
            placeholder="請輸入聯繫電話（6~12 位數字）"
            maxLength={12}
            inputMode="numeric"
            value={phone}
            onChange={e => setPhone(e.target.value.replace(/\D/g, ''))}
          />
        </label>
        <label className="ap-apply-field">
          <span className="ap-apply-label">門店名稱</span>
          <Input placeholder="請輸入門店名稱" maxLength={128} value={storeName} onChange={e => setStoreName(e.target.value)} />
        </label>
        <label className="ap-apply-field">
          <span className="ap-apply-label">門店地址</span>
          <Input placeholder="請輸入門店地址" maxLength={256} value={address} onChange={e => setAddress(e.target.value)} />
        </label>
        <label className="ap-apply-field">
          <span className="ap-apply-label">業務頻道</span>
          <Select
            placeholder="請選擇業務頻道"
            value={channel}
            onChange={setChannel}
            options={CHANNEL_OPTIONS}
          />
        </label>
      </div>

      <div className="ap-store-picker-foot">
        <button
          type="button"
          className="ap-store-picker-confirm"
          disabled={!canSubmit || submitting}
          onClick={() => { if (canSubmit && !submitting) setCaptchaOpen(true) }}
        >
          {submitting ? '提交中…' : '提交申請'}
        </button>
      </div>

      <Modal
        open={captchaOpen}
        centered
        closable={false}
        maskClosable={false}
        footer={null}
        width={360}
        className="slider-captcha-modal"
        destroyOnClose
      >
        <SliderCaptcha onSuccess={() => { void handleCaptchaSuccess() }} onClose={() => setCaptchaOpen(false)} />
      </Modal>
    </div>
  )
}
