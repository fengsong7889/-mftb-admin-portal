/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.dto.MerchantLoginVO;
import com.mftb.admin.security.MerchantPrincipal;

/**
 * 商家员工登录（批次6 第二步 S3b）。
 * <p>总开关 {@code merchant.auth.enabled} 默认关闭：数据授权（门店范围过滤）落地前，
 * 放开商家登录等于让商家看到其它商家的数据，所以机制先做、开关先关。
 */
public interface MerchantAuthService {

    /** 账号口令登录；账号不存在与口令错误返回同一条消息，避免探测账号是否存在 */
    MerchantLoginVO login(String loginAccount, String password);

    /**
     * 按账号 id 复核并重建登录主体（过滤器每请求调用）。
     * <p>账号被删除或被冻结时返回 null——冻结必须立即生效，不能等令牌过期。
     */
    MerchantPrincipal loadPrincipal(Long accountId);
}
