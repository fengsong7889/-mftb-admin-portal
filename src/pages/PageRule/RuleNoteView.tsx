/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 页面级规则说明 · 查看页（薄壳）。
 *
 * 正文由 ./reader 里的阅读器渲染（复制自文档中心并已解耦：自有数据层、裁掉版本/修订/收藏），
 * 本文件只负责路由落点与容器高度——阅读器的分页预算来自自身容器高度，壳必须给定高。
 */
import PrdReader from './reader/PrdReader'
import './pageRule.css'

export default function RuleNoteView() {
  return (
    <div className="content-area page-rule">
      <div className="page-rule__reader">
        <PrdReader />
      </div>
    </div>
  )
}
