/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.dto.MerchantApplyRequest;

/**
 * 商家端 APP 免登入驻申请服务。
 * <p>把申请落成一条「申請中」的门店记录，运营在「商家入驻」菜单跟进。
 */
public interface MerchantApplyService {

    /**
     * 提交入驻申请。
     *
     * @param request 申请表单（防刷与安全验证由入口控制器负责）
     * @return 新建门店主键
     */
    Long apply(MerchantApplyRequest request);
}
