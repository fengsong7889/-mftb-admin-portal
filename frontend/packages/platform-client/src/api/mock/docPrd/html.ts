/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * PRD 正文 HTML 构造工具：种子文档与编辑保存共用同一套版式类名（.prd-doc 渲染）。
 * 截图放仓库级 public/prd/（四个应用构建共用 publicDir），URL 带 BASE_URL 前缀，
 * GitHub Pages 子路径与本地根路径都能命中。
 */

/** 截图静态资源 URL（public/prd/<name>） */
export const prdAsset = (name: string): string => `${import.meta.env.BASE_URL}prd/${name}`

/** 带图注的界面截图 */
export const fig = (name: string, caption: string): string =>
  `<figure class="prd-fig"><img src="${prdAsset(name)}" alt="${caption}" loading="lazy" /><figcaption>${caption}</figcaption></figure>`

/** 字段/规则说明表：首行为表头 */
export const tbl = (head: string[], rows: string[][]): string =>
  `<table class="prd-table"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead>` +
  `<tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`

export const h2 = (text: string): string => `<h2>${text}</h2>`
export const h3 = (text: string): string => `<h3>${text}</h3>`
export const p = (text: string): string => `<p>${text}</p>`
export const ol = (items: string[]): string => `<ol>${items.map(i => `<li>${i}</li>`).join('')}</ol>`
export const ul = (items: string[]): string => `<ul>${items.map(i => `<li>${i}</li>`).join('')}</ul>`
/** 规则提示块（对应 docx 的「业务规则 / 金额一致性要求」段） */
export const rule = (text: string): string => `<blockquote class="prd-rule">${text}</blockquote>`