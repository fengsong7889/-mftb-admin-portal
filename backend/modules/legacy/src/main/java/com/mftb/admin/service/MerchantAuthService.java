/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.dto.MerchantChangePasswordRequest;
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
     * <p>令牌版本与库里当前值不一致也返回 null：自助改密后，改密前签发的令牌必须立刻失效，
     * 否则被盗令牌能一直用到自然过期，改密对已失陷的会话等于没做。
     *
     * @param tokenVersion 令牌里的 {@code tv} 声明；null 按 0 处理（兼容加列前签发的令牌）
     */
    MerchantPrincipal loadPrincipal(Long accountId, Integer tokenVersion);

    /**
     * 商家员工自助改密。
     * <p>accountId 只从认证主体取，不接受前端传参；旧口令必须命中，新口令走与平台
     * 同一套 {@code PasswordPolicy}；改密成功后递增 token_version 撤销旧令牌。
     */
    void changePassword(Long accountId, MerchantChangePasswordRequest request);
}
