/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 页面级规则说明 · 编辑页（薄壳）。
 *
 * 正文由 ./reader/PrdEdit 渲染（复制自文档中心并已解耦：本地保存、裁掉修订历史与版本演进）。
 * 本文件只负责路由落点；编辑器自己从 URL 读 pageKey 并自带 .content-area 容器。
 */
import PrdEdit from './reader/PrdEdit'

export default function RuleNoteEdit() {
  return <PrdEdit />
}
