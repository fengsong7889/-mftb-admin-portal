/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.security;

import java.util.List;

/**
 * 商家员工登录主体（批次6 第二步 S3b / S4 数据范围）。
 * <p>与平台员工 {@code SysUser} 完全分开：商家账号不落 sys_user，也不走平台会话守卫。
 * 过滤器把它放进 {@code Authentication.details}，权限切面据此分流到商家判定分支。
 * <p>门店编码、集团编码、品牌在登录与每请求复核时一并载入：数据范围校验要按这些维度比对，
 * 放到主体里就不必在每个业务查询里再查一次库。
 * <p>关联门店为空时三个列表都为空——范围校验按「无任何门店」拒绝，而不是退化成「全部可见」。
 */
public record MerchantPrincipal(
        Long accountId,
        String loginAccount,
        String name,
        Long groupId,
        String groupCode,
        Long roleId,
        List<Long> storeIds,
        List<String> storeCodes,
        List<String> brands
) {
}
