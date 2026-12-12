/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { createContext, useContext } from 'react'
import { useTranslation } from 'react-i18next'

/**
 * 模块标题行插槽：面板/模块头部把一个 DOM 节点通过本 context 下发，
 * 试算触发按钮（TrialTrigger）据此把自己的按钮 portal 到标题行，实现
 * 「标题 → 问号说明 → 算法口径与试算」左对齐并排，不再单独占一行。
 *
 * 取值语义：
 * - undefined：不在任何提供插槽的容器内（独立使用）→ 按钮原地渲染；
 * - null：容器已提供但插槽节点尚未挂载 → 暂不渲染，避免先在正文闪现再跳到标题行；
 * - HTMLElement：插槽节点就绪 → 按钮 portal 进去。
 */
export const PanelSlotContext = createContext<HTMLElement | null | undefined>(undefined)

/** 读取当前标题行插槽；供 TrialTrigger 等触发按钮决定渲染位置。 */
export function usePanelSlot(): HTMLElement | null | undefined {
  return useContext(PanelSlotContext)
}

/** 合并入口统一按钮文案：公式口径与试算合并为单入口后，各试算触发按钮统一显示。 */
export function useDocTrialLabel(): string {
  const { t } = useTranslation()
  return t('recommend:docTrialButton', { defaultValue: '算法口徑與試算' })
}
